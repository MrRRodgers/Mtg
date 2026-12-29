/** Real four-player legal actions: Fumiko's two Bushido trigger modes,
 * count all attacking creatures over all defenders; expiry and attack requirement. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const [js,wasm,data,mode]=process.argv.slice(2);assert(js&&wasm&&data);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(data))>36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck=(commander,main_deck)=>({commander:[commander],main_deck,sideboard:[]});
const s=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state;
const id=(g,n,o)=>Object.values(g.objects).find(x=>x.owner===o&&x.name===n)?.id;
const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status,r}));};
for(const defending of [false,true]){
 e.clear_game_state();
 const decks=[
   deck('Fumiko the Lowblood',['Raging Goblin',...Array(98).fill('Mountain')]),
   deck('Isamaru, Hound of Konda',['Elite Vanguard',...Array(98).fill('Plains')]),
   deck('Fynn, the Fangbearer',Array(99).fill('Forest')),
   deck('Baral, Chief of Compliance',Array(99).fill('Island'))
 ];
 const v=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
 assert(v.selected_format_compatible);assert.equal(v.coverage.unsupported_cards.some(c=>c.name==='Fumiko the Lowblood'),mode==='--baseline');
 const seed=199;
 e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
 let g=exact(),fu=id(g,'Fumiko the Lowblood',0),ally=id(g,'Raging Goblin',0),foe=id(g,'Isamaru, Hound of Konda',1),foeAlly=id(g,'Elite Vanguard',1);
 assert(fu&&ally&&foe&&foeAlly);for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
 let attackTurn=null,blocked=false,pumped=false,on=(g,id)=>g.objects[id]?.zone==='Battlefield';
 let done=false,forced=false;let actions=0;
 for(;actions<3000;actions++){
   let g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;
   let legal=e.get_legal_actions_for_viewer_js(p).actions,a;
   if(attackTurn===null&&on(g,fu)){assert.equal(g.objects[fu].power,3);assert.equal(g.objects[fu].toughness,2);}
   if(blocked&&!pumped&&q.type==='Priority'&&g.stack.length===0&&g.phase==='DeclareBlockers'){
     assert.equal(g.objects[fu].power,mode==='--baseline'?4:5,'Bushido uses all current attackers including the one attacking a different defender');assert.equal(g.objects[fu].toughness,mode==='--baseline'?3:4);
     assert.equal(g.objects[ally].power,1,'only Bushido source pumped');
     pumped=true;
   }
   if(pumped&&g.turn_number!==attackTurn&&q.type==='Priority'){
     assert(on(g,fu));assert.equal(g.objects[fu].power,3);assert.equal(g.objects[fu].toughness,2);assert.equal(g.objects[fu].damage_marked,0);done=true;break;
   }
   if(q.type==='Priority'){
     if(g.active_player===p&&attackTurn===null){
       a=legal.find(a=>a.type==='PlayLand');
       if(!a&&p===0)a=legal.find(a=>a.type==='CastSpell'&&[fu,ally].includes(a.data.object_id));
       if(!a&&p===1&&on(g,fu))a=legal.find(a=>a.type==='CastSpell'&&(a.data.object_id===foe||defending&&a.data.object_id===foeAlly));
     }a??=legal.find(a=>a.type==='PassPriority');
   }else if(q.type==='DeclareAttackers'){
     let go=!defending&&p===0&&attackTurn===null&&on(g,fu)&&on(g,ally)&&on(g,foe)&&q.data.valid_attacker_ids.includes(fu)&&q.data.valid_attacker_ids.includes(ally)&&!g.objects[foe].tapped;
     let guard=p===1&&defending&&attackTurn===null&&on(g,fu)&&on(g,ally)&&on(g,foe)&&on(g,foeAlly)&&q.data.valid_attacker_ids.includes(foe)&&q.data.valid_attacker_ids.includes(foeAlly)&&!g.objects[fu].tapped;
     // All able opposing creatures must attack. When not targeting Fumiko's defending seat, send to P2.
     let attacks=p===1&&on(g,fu)?q.data.valid_attacker_ids.map(id=>[id,{type:'Player',data:2}]):[];
     if(go){attacks=[[fu,{type:'Player',data:1}],[ally,{type:'Player',data:2}]];attackTurn=g.turn_number;}
     if(guard){
       // Empty declaration is illegal while both opponent creatures can attack; test keeps game untouched on rejection.
       const bad=e.submit_action(p,{type:'DeclareAttackers',data:{attacks:[]}});
       assert.notEqual(bad.status,'applied','opponents must attack if able');
       forced=true;attacks=[[foe,{type:'Player',data:0}],[foeAlly,{type:'Player',data:2}]];
       attackTurn=g.turn_number;
     }
     a={type:'DeclareAttackers',data:{attacks}};
   }else if(q.type==='DeclareBlockers'){
     let go=!defending&&p===1&&attackTurn===g.turn_number&&q.data.valid_blocker_ids.includes(foe);
     let guard=defending&&p===0&&attackTurn===g.turn_number&&q.data.valid_blocker_ids.includes(fu);
     if(go||guard)blocked=true;
     a={type:'DeclareBlockers',data:{assignments:go?[[foe,fu]]:guard?[[fu,foe]]:[]}};
   }else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice'){
     let state=exact();a={type:'SelectCards',data:{cards:q.data.cards.filter(x=>/Mountain|Plains|Forest|Island/.test(state.objects[x]?.name)).slice(0,q.data.count??state.players[p].hand.length-7)}};
   }else a=legal[0];
   assert(a,JSON.stringify({q,p,actions}));submit(p,a);
 }
 assert(done&&pumped&&(!defending||forced),JSON.stringify({defending,actions,done,attackTurn,blocked,pumped,forced}));
 console.log(JSON.stringify({seed,defending,actions,attackTurn,blocked,pumped,forced,expired:true}));
}
e.clear_game_state();
