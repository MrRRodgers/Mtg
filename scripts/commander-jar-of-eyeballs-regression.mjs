import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,db,wantedArg="4",expected="warning"]=process.argv.slice(2);const wanted=Number(wantedArg);assert([0,2,4].includes(wanted));const e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const names=['Jar of Eyeballs','Goblin Sledder','Mogg Raider','Mogg Fanatic','Skirk Prospector','Goblin Bombardment','Goblin Arsonist','Goblin Guide','Opt','Lightning Bolt','Fanatical Firebrand'];
const deck={commander:['Niv-Mizzet, Parun'],main_deck:[...names,...Array(44).fill('Island'),...Array(44).fill('Mountain')],sideboard:[]};const opp={commander:['Saffi Eriksdotter'],main_deck:[...Array(50).fill('Forest'),...Array(49).fill('Plains')],sideboard:[]},o2={commander:['Isamaru, Hound of Konda'],main_deck:Array(99).fill('Plains'),sideboard:[]},o3={commander:['Hope of Ghirapur'],main_deck:Array(99).fill('Wastes'),sideboard:[]};
const v=e.evaluate_deck_compatibility_js({...deck,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(v.selected_format_compatible);assert.equal(v.coverage.unsupported_cards.some(x=>x.name==='Jar of Eyeballs'&&x.gaps.includes('Misparse:missing_effect')),expected==='warning');
const exact=()=>JSON.parse(e.export_game_state_json()).state;const state=()=>e.get_game_state().state;const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));};
e.initialize_game({player:deck,opponent:opp,ai_decks:[o2,o3],ai_difficulties:['Medium','Medium','Medium']},14,cfg,{match_type:'Bo1'},4,0);
const initial=exact(),jar=initial.players[0].hand.find(id=>initial.objects[id].name==='Jar of Eyeballs'),fan=initial.players[0].hand.find(id=>initial.objects[id].name==='Mogg Fanatic'),fire=initial.players[0].hand.find(id=>initial.objects[id].name==='Fanatical Firebrand');assert(jar&&fan&&fire);
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let ready=false,activated=false,initialLib,initialHand,sacrifices=0;
for(let n=0;n<2000;n++){
 let g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions,a;

 if(activated&&q.type==='DigChoice'){assert.equal(q.data.cards.length,wanted);assert.deepEqual(q.data.cards,initialLib.slice(0,wanted));break;}
 if(activated&&q.type==='Priority'&&g.stack.length===0){if(wanted===0){assert.deepEqual(exact().players[0].library,initialLib);assert.deepEqual(exact().players[0].hand,initialHand);assert.equal(g.objects[jar].tapped,true);assert.equal(g.objects[jar].counters.eyeball??0,0);console.log('JAR_ZERO_PASS');process.exit(0);}throw Error('paid eyeball counters but no dig');}
 if(q.type==='Priority'){
  if(!activated){
   let own=new Set(g.battlefield.filter(i=>g.objects[i].controller===p).map(i=>g.objects[i].name));a=legal.find(x=>x.type==='PlayLand'&&!own.has(g.objects[x.data.object_id].name))??legal.find(x=>x.type==='PlayLand');
   if(!a&&p===0){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===jar);if(!a&&g.objects[jar].zone==='Battlefield'){if(wanted>0)a=legal.find(x=>x.type==='CastSpell'&&(wanted===2?[fan]:[fan,fire]).includes(x.data.object_id));if(!a&&wanted>0){a=legal.find(x=>x.type==='ActivateAbility'&&(wanted===2?[fan]:[fan,fire]).includes(x.data.source_id));if(a)sacrifices++;}}}
   if(!a&&p===0&&g.stack.length===0&&g.objects[jar].zone==='Battlefield'&&(wanted===0?[]:wanted===2?[fan]:[fan,fire]).every(id=>g.objects[id].zone==='Graveyard')){assert.equal(sacrifices,wanted/2);assert.equal(g.objects[jar].counters.eyeball??0,wanted);a=legal.find(x=>x.type==='ActivateAbility'&&x.data.source_id===jar);if(a){activated=true;initialLib=[...exact().players[0].library];initialHand=[...exact().players[0].hand];}}
  }
  a??=legal.find(x=>x.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>![jar,fan,fire].includes(id)).slice(0,q.data.count)}};
 else if(q.type==='TargetSelection')a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Player===1);

 a??=legal.find(x=>x.type!=='CancelCast');assert(a,JSON.stringify({q,p}));submit(p,a);
}
assert(activated);assert.equal(state().waiting_for.type,'DigChoice');const q=state().waiting_for;const keep=q.data.cards[wanted===2?0:2],rest=q.data.cards.filter(id=>id!==keep);submit(0,{type:'SelectCards',data:{cards:[keep]}});
if(wanted===4){
 const order=state().waiting_for;assert.equal(order.type,'DigRestSplitChoice');assert.equal(order.data.player,0);assert.equal(order.data.library_owner,0);assert.deepEqual(order.data.cards,rest);assert.equal(order.data.top_count,0);assert.equal(order.data.bottom_count,3);
 const saved=e.export_game_state_json();
 for(const [p,cards] of [[1,rest],[0,[rest[0],rest[0],rest[2]]]]){const before=exact();let result;try{result=e.submit_action(p,{type:'SelectCards',data:{cards}});}catch{result={status:'rejected'};}assert.notEqual(result.status,'applied');assert.deepEqual(exact().waiting_for,before.waiting_for);assert.deepEqual(exact().players[0].library,before.players[0].library);}
 e.restore_game_state(saved);e.resume_restored_game_state();assert.equal(state().waiting_for.type,'DigRestSplitChoice');assert.deepEqual(state().waiting_for.data.cards,rest);submit(0,{type:'SelectCards',data:{cards:[...rest].reverse()}});
}
else assert.equal(state().waiting_for.type,'Priority');
const end=exact();assert.deepEqual(end.players[0].library,[...initialLib.slice(wanted),...rest.reverse()]);assert.deepEqual(end.players[0].hand,[...initialHand,keep]);assert.equal(end.objects[jar].counters.eyeball??0,0);assert.equal(end.objects[jar].tapped,true);console.log('JAR_ACTUAL_PASS',wanted);
