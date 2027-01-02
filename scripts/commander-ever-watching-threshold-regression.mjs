/** Ever-Watching Threshold: one draw per opposing attack declaration,
 * only if at least one declared destination is you or a walker you control.
 * Nine actual legal attack patterns from genuine restored checkpoints.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,wasm,dataPath]=process.argv.slice(2);
assert(js&&wasm&&dataPath);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(dataPath))>36000);
const deck=(commander,main_deck)=>({commander:Array.isArray(commander)?commander:[commander],main_deck,sideboard:[]});
const d=[deck('Teferi, Temporal Archmage',['Ever-Watching Threshold','Ornithopter','Memnite','Spectral Sailor','Faerie Seer','Siren Stormtamer',...Array(93).fill('Island')]),deck(['Rograkh, Son of Rohgahh','Keleth, Sunmane Familiar'],Array(98).fill('Plains')),deck('Ob Nixilis of the Black Oath',Array(99).fill('Swamp')),deck('Baral, Chief of Compliance',Array(99).fill('Island'))];
const compatibility=e.evaluate_deck_compatibility_js({...d[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(compatibility.selected_format_compatible);
assert(!compatibility.coverage.unsupported_cards.some(c=>c.name==='Ever-Watching Threshold'),JSON.stringify(compatibility.coverage));
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const s=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state;
function submit(p,a){let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));}
const seed=199;
e.initialize_game({player:d[0],opponent:d[1],ai_decks:d.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
const init=exact(),id=n=>Object.values(init.objects).find(o=>o.name===n)?.id;
const threshold=id('Ever-Watching Threshold'),walker=id('Teferi, Temporal Archmage'),a1=id('Rograkh, Son of Rohgahh'),a2=id('Keleth, Sunmane Familiar'),otherWalker=id('Ob Nixilis of the Black Oath'),ownIds=['Ornithopter','Memnite','Spectral Sailor','Faerie Seer','Siren Stormtamer'].map(id);
assert(init.players[0].hand.includes(threshold));
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let snapshot=null,ownSnapshot=null,ownAttacker=null;
for(let i=0;i<1500;i++){
 const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;
 const on=id=>g.objects[id]?.zone==='Battlefield';
 if(q.type==='DeclareAttackers'&&p===0&&on(threshold)&&!ownSnapshot){
  ownAttacker=ownIds.find(i=>q.data.valid_attacker_ids.includes(i));
  if(ownAttacker)ownSnapshot=e.export_game_state_json();
 }
 if(q.type==='DeclareAttackers'&&p===1&&ownSnapshot&&[threshold,walker,a1,a2,otherWalker].every(on)&&[a1,a2].every(id=>q.data.valid_attacker_ids.includes(id))){
  snapshot=e.export_game_state_json();console.log('ready',i, g.turn_number, q.data.valid_attacker_ids);break;
 }
 let a;
 if(q.type==='Priority'){
  if(g.active_player===p){
   a=legal.find(a=>a.type==='PlayLand');
   if(!a&&p===0)a=legal.find(a=>a.type==='CastSpell'&&[threshold,walker,...ownIds].includes(a.data.object_id));
   if(!a&&p===1)a=legal.find(a=>a.type==='CastSpell'&&[a1,a2].includes(a.data.object_id));
   if(!a&&p===2)a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===otherWalker);
  }
  a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else a=legal.find(a=>['ChooseManaColor','ChooseTarget','OrderTriggers','SelectCards','ChooseOption'].includes(a.type))??legal[0];
 assert(a,JSON.stringify(q));submit(p,a);
}
assert(snapshot,'fixture reached attack declaration');
for(const [branch,attacks,expected] of [
 ['two-you',[[a1,{type:'Player',data:0}],[a2,{type:'Player',data:0}]],1],
 ['two-walker',[[a1,{type:'Planeswalker',data:walker}],[a2,{type:'Planeswalker',data:walker}]],1],
 ['you-walker',[[a1,{type:'Player',data:0}],[a2,{type:'Planeswalker',data:walker}]],1],
 ['you-other',[[a1,{type:'Player',data:0}],[a2,{type:'Player',data:2}]],1],
 ['other',[[a1,{type:'Player',data:2}],[a2,{type:'Player',data:3}]],0],
 ['other-walker',[[a1,{type:'Planeswalker',data:otherWalker}],[a2,{type:'Planeswalker',data:otherWalker}]],0],
 ['mixed-other-walker',[[a1,{type:'Player',data:0}],[a2,{type:'Planeswalker',data:otherWalker}]],1],
 ['none',[],0],
 ['own',[[ownAttacker,{type:'Player',data:1}]],0],
]){
 e.restore_game_state(branch==='own'?ownSnapshot:snapshot);e.resume_restored_game_state();const before=exact().players[0].hand.length;
 const top=exact().players[0].library[0];submit(branch==='own'?0:1,{type:'DeclareAttackers',data:{attacks}});
 let completed=false, seenSources=0;
 for(let i=0;i<70;i++){
  const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;
  if(q.type==='Priority'&&g.stack.length===0){const st=exact();assert.equal(st.players[0].hand.length,before+expected,branch);assert.equal(st.objects[top].zone,expected?'Hand':'Library',branch);console.log(JSON.stringify({branch,actions:i,draws:st.players[0].hand.length-before}));completed=true;break;}
  if(q.type==='DeclareBlockers'||q.type==='DeclareAttackers')throw Error('Unexpected phase '+branch);
  const legal=e.get_legal_actions_for_viewer_js(p).actions;
  let a=q.type==='Priority'?legal.find(a=>a.type==='PassPriority'):legal[0];assert(a,JSON.stringify(q));submit(p,a);
 }
 assert(completed,branch);
}
