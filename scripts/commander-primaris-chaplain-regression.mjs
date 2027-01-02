/** Four-seat exact packaged Commander, real casts/combat through turn change.
 * Primaris Chaplain: both attack triggers, Battle Cry's other-attacker-only
 * population, immunity to deathtouch that combat, and expiration at cleanup.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,wasmPath,dataPath,mode]=process.argv.slice(2);
assert(js&&wasmPath&&dataPath);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasmPath))});
assert(e.load_card_database(await readFile(dataPath))>36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck=(commander,main_deck)=>({commander:[commander],main_deck,sideboard:[]});
const decks=[
 deck('Tymna the Weaver',['Primaris Chaplain','Elite Vanguard',...Array(48).fill('Plains'),...Array(49).fill('Swamp')]),
 deck('Fynn, the Fangbearer',Array(99).fill('Forest')),
 deck('Rograkh, Son of Rohgahh',Array(99).fill('Mountain')),
 deck('Baral, Chief of Compliance',Array(99).fill('Island')),
];
for(const [i,d] of decks.entries()){
 const v=e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
 assert(v.selected_format_compatible,JSON.stringify(v));
 if(i===0) assert.equal(v.coverage.unsupported_cards.some(c=>c.name==='Primaris Chaplain'),mode==='--baseline');
}
const s=()=>e.get_game_state().state;
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const id=(g,name,owner)=>Object.values(g.objects).find(o=>o.name===name&&o.owner===owner)?.id;
let seed=Number(process.env.CHAPLAIN_SEED||199);
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
const initial=exact();
const chaplain=id(initial,'Primaris Chaplain',0),ally=id(initial,'Elite Vanguard',0),bench=id(initial,"Tymna the Weaver",0),foe=id(initial,'Fynn, the Fangbearer',1);
assert(chaplain&&ally&&bench&&foe);
const submit=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status,r}));};
assert(initial.players[0].hand.includes(chaplain)&&initial.players[0].hand.includes(ally),'seeded fixture cards must be available immediately');
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
const on=(g,id)=>g.objects[id]?.zone==='Battlefield',ind=(g,id)=>g.objects[id]?.keywords?.includes('Indestructible');
let attackTurn=null,settled=false,blocked=false,afterCombat=false,done=false;
for(let actions=0;actions<2500;actions++){
 const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;
 const legal=e.get_legal_actions_for_viewer_js(p).actions;
 if(attackTurn!==null&&!settled&&g.stack.length===0&&q.type==='Priority'){
    assert.equal(g.turn_number,attackTurn);
    assert(ind(g,chaplain),'Rosarius grants indestructible during attack');
    assert.equal(g.objects[chaplain].power,3,'battle cry does not pump its source');
    assert.equal(g.objects[ally].power,3,'other attacking ally receives exactly +1/+0');
    assert.equal(g.objects[ally].toughness,1);
    assert.equal(g.objects[bench].power,2,'nonattacking ally unaffected');
    assert.equal(g.objects[foe].power,1,'opponent creature unaffected');
    settled=true;
 }
 if(blocked&&!afterCombat&&q.type==='Priority'&&g.stack.length===0&&g.objects[foe].zone==='Graveyard'){
   assert(on(g,chaplain),'indestructible chaplain survives lethal deathtouch combat damage');
   assert(ind(g,chaplain));
   assert.equal(g.objects[chaplain].damage_marked,1);
   afterCombat=true;
 }
 if(afterCombat&&g.turn_number!==attackTurn&&q.type==='Priority'){
   assert(on(g,chaplain)&&on(g,ally)&&on(g,bench));
   assert(!ind(g,chaplain),'indestructible expires at cleanup, not next combat');
   assert.equal(g.objects[chaplain].damage_marked,0);
   assert.equal(g.objects[ally].power,2,'Battle Cry pump also expires at cleanup');
   console.log(JSON.stringify({seed,actions,attackTurn,sourceNotPumped:true,otherAttackerPump:true,nonattackerUnaffected:true,opponentUnaffected:true,deathtouchSurvived:true,indestructibleExpired:true,pumpExpired:true}));
   done=true;break;
 }
 let a;
 if(q.type==='Priority'){
   if(g.active_player===p&&attackTurn===null){
     // First ensure both basic colors; cast the three creatures as drawn.
     if(p===0){
       const lands=Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===0).map(o=>o.name);
       const desired=!lands.includes('Plains')?'Plains':!lands.includes('Swamp')?'Swamp':null;
       a=desired?legal.find(a=>a.type==='PlayLand'&&g.objects[a.data.object_id]?.name===desired):null;
       a??=legal.find(a=>a.type==='PlayLand');
       a??=legal.find(a=>a.type==='CastSpell'&&[ally,bench,chaplain].includes(a.data.object_id));
     }else{
       a=legal.find(a=>a.type==='PlayLand');
       if(!a&&p===1&&!on(g,foe))a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===foe);
     }
   }
   a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='DeclareAttackers'){
   const go=p===0&&attackTurn===null&&on(g,chaplain)&&on(g,ally)&&on(g,bench)&&on(g,foe)&&q.data.valid_attacker_ids.includes(chaplain)&&q.data.valid_attacker_ids.includes(ally);
   if(go){
     assert(!ind(g,chaplain),'not indestructible before attack');
     attackTurn=g.turn_number;
   }
   a={type:'DeclareAttackers',data:{attacks:go?[[chaplain,{type:'Player',data:1}],[ally,{type:'Player',data:2}]]:[]}};
 }else if(q.type==='DeclareBlockers'){
   const go=p===1&&settled&&!blocked&&q.data.valid_blocker_ids.includes(foe);
   if(go)blocked=true;
   a={type:'DeclareBlockers',data:{assignments:go?[[foe,chaplain]]:[]}};
 }else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice'){
   const state=exact();
   a={type:'SelectCards',data:{cards:q.data.cards.filter(x=>/Plains|Swamp|Forest|Mountain|Island/.test(state.objects[x]?.name)).slice(0,q.data.count??(state.players[p].hand.length-7))}};
 }else a=legal[0];
 assert(a,JSON.stringify({q,p,actions,attackTurn,settled,blocked,afterCombat}));submit(p,a);
}
assert(done,JSON.stringify({attackTurn,settled,blocked,afterCombat}));
e.clear_game_state();
