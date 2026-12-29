/** Tectonic Giant, exact packaged engine and legal four-player Commander.
 * The two events share the two modal effects, but only an opponent's spell
 * targeting it triggers. Every exile choice is bounded to that event's two
 * top cards, not previously exiled cards; only the selected card is playable.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js, wasmPath, dataPath]=process.argv.slice(2);
assert(js&&wasmPath&&dataPath);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasmPath))});
assert(e.load_card_database(await readFile(dataPath))>36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck=(commander,main_deck)=>({commander:[commander],main_deck,sideboard:[]});
const decks=[
 deck('Zurgo Bellstriker',['Tectonic Giant','Infuriate',...Array(97).fill('Mountain')]),
 deck('Rograkh, Son of Rohgahh',[...Array(48).fill('Mountain'),'Shock',...Array(50).fill('Snow-Covered Mountain')]),
 deck('Isamaru, Hound of Konda',Array(99).fill('Plains')),
 deck('Baral, Chief of Compliance',Array(99).fill('Island')),
];
for(const d of decks){
 const v=e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
 assert(v.selected_format_compatible,JSON.stringify(v));
 if(d===decks[0])assert(!v.coverage.unsupported_cards.some(c=>c.name==='Tectonic Giant'),JSON.stringify(v.coverage));
}
const seed=199;
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
const s=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state;
const initial=exact(),id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
const giant=id('Tectonic Giant'),ownSpell=id('Infuriate'),oppSpell=id('Shock');
assert(initial.players[0].hand.includes(giant)&&initial.players[0].hand.includes(ownSpell)&&initial.players[1].hand.includes(oppSpell),'deterministic fixture cards in opening hands');
const submit=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));};
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let castGiant=false,ownCast=false,ownResolved=false,oppCast=false,oppResolved=false,
 attacks=0,modeCount=0,expected=null,chosen=null,checkedChoices=0,
 pendingDamage=null,done=false;
let older=[];
const hasUse=(g,id)=>!!g.objects[id]?.casting_permissions?.length;
for(let actions=0;actions<1800;actions++){
 const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,on=id=>g.objects[id]?.zone==='Battlefield';
 if(ownCast&&!ownResolved&&g.objects[ownSpell]?.zone==='Graveyard'&&g.stack.length===0&&q.type==='Priority')ownResolved=true;
 if(oppCast&&!oppResolved&&g.objects[oppSpell]?.zone==='Graveyard'&&g.stack.length===0&&q.type==='Priority')oppResolved=true;
 if(chosen!==null&&q.type==='Priority'){
   const state=exact();
   assert.equal(state.objects[chosen].zone,'Exile');
   assert(hasUse(state,chosen),'chosen card alone gains play permission');
   const unchosen=expected.find(id=>id!==chosen);
   assert.equal(state.objects[unchosen].zone,'Exile');
   assert(!hasUse(state,unchosen),'unchosen card is not playable');
   assert(!older.includes(chosen)&&!older.includes(unchosen),'new set disjoint from prior exile');
   older.push(...expected);checkedChoices++;
   chosen=null;expected=null;
 }
 if(pendingDamage&&q.type==='Priority'&&g.stack.length===0){
   assert.deepEqual(g.players.map(p=>p.life),pendingDamage.map((life,seat)=>life-(seat===0?0:3)),'damage mode hits every opponent exactly once');
   assert(ownResolved&&oppResolved&&checkedChoices===2&&attacks===2&&modeCount===3);
   console.log(JSON.stringify({seed,actions,selfSpellDidNotTrigger:true,opponentSpellTriggered:true,attacks,modeCount,restrictedChoices:checkedChoices,damageToAllOpponents:3}));
   done=true;break;
 }
 const legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
 if(q.type==='Priority'){
   if(g.active_player===p){
     a=legal.find(a=>a.type==='PlayLand'&&g.objects[a.data.object_id]?.zone==='Hand');
     if(!a&&p===0&&!castGiant){a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===giant);if(a)castGiant=true;}
     if(!a&&p===0&&on(giant)&&!g.objects[giant].summoning_sick&&!ownCast){
       a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===ownSpell);if(a)ownCast=true;
     }
   }
   // Trigger the Giant with a genuine opposing spell after the first attack
   // has produced an older pair of exiled cards.
   if(!a&&p===1&&!oppCast&&checkedChoices===1&&on(giant)){
     a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===oppSpell);
     if(a)oppCast=true;
   }
   a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='TargetSelection'&&(ownCast&&!ownResolved||oppCast&&!oppResolved)){
   a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===giant);
 }else if(q.type==='AbilityModeChoice'||q.type==='ModeChoice'){
   assert.equal(p,0);
   assert(ownResolved,'a spell you control must not cause a trigger');
   modeCount++;
   if(attacks===2&&checkedChoices===2){
     pendingDamage=g.players.map(p=>p.life);
     a={type:'SelectModes',data:{indices:[0]}};
   }else{
     assert(expected===null&&chosen===null);
     expected=exact().players[0].library.slice(0,2);
     assert.equal(expected.length,2);
     a={type:'SelectModes',data:{indices:[1]}};
   }
 }else if(q.type==='ChooseFromZoneChoice'||q.type==='EffectZoneChoice'){
   assert.equal(p,0);
   assert(expected&&expected.length===2);
   assert.deepEqual([...q.data.cards].sort((a,b)=>a-b),[...expected].sort((a,b)=>a-b),'choose exactly the two just exiled, not older exile');
   chosen=expected[0];a={type:'SelectCards',data:{cards:[chosen]}};
 }else if(q.type==='DeclareAttackers'){
   if(p===0&&ownResolved&&on(giant)&&q.data.valid_attacker_ids.includes(giant)&&
        (attacks===0||attacks===1&&oppResolved&&checkedChoices===2)){
     attacks++;a={type:'DeclareAttackers',data:{attacks:[[giant,{type:'Player',data:1}]]}};
   }else a={type:'DeclareAttackers',data:{attacks:[]}};
 }else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice'){
   const state=exact();a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>/Mountain|Plains|Island/.test(state.objects[id]?.name)).slice(0,q.data.count??(state.players[p].hand.length-7))}};
 }else a=legal[0];
 assert(a,JSON.stringify({q,p,legal,actions,ownCast,ownResolved,oppCast,attacks,modeCount,checkedChoices}));submit(p,a);
}
assert(done,'Tectonic Giant actual game must exercise both trigger events and both modes');
e.clear_game_state();
