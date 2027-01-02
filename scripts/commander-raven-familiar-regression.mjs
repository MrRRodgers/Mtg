import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const [js,wasm,db,expected='supported']=process.argv.slice(2);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const decks=[
 {commander:['Niv-Mizzet, Parun'],main_deck:['Raven Familiar','Opt','Lightning Bolt','Goblin Guide','Counterspell',...Array(47).fill('Island'),...Array(47).fill('Mountain')],sideboard:[]},
 {commander:['Saffi Eriksdotter'],main_deck:[...Array(50).fill('Forest'),...Array(49).fill('Plains')],sideboard:[]},
 {commander:['Isamaru, Hound of Konda'],main_deck:Array(99).fill('Plains'),sideboard:[]},
 {commander:['Hope of Ghirapur'],main_deck:Array(99).fill('Wastes'),sideboard:[]}
];
for(const d of decks){
 const v=e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
 assert(v.selected_format_compatible,JSON.stringify(v));
 if(d===decks[0])assert.equal(v.coverage.unsupported_cards.some(x=>x.name==='Raven Familiar'),expected==='warning');
}
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const state=()=>e.get_game_state().state;
const submit=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));};
const reject=(p,a)=>{const before=exact();let result;try{result=e.submit_action(p,a);}catch{result={status:'rejected'};}assert.notEqual(result?.status,'applied',JSON.stringify(a));const after=exact();assert.deepEqual(after.waiting_for,before.waiting_for);assert.deepEqual(after.players[0].library,before.players[0].library);};
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},2,cfg,{match_type:'Bo1'},4,0);
const first=exact(),raven=Object.values(first.objects).find(o=>o.name==='Raven Familiar').id;
assert(first.players[0].hand.includes(raven));
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let initialLib,initialHand,announced=false,kept,unkept;
for(let n=0;n<1800;n++){
 const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
 if(q.type==='DigChoice'&&announced){
  assert.equal(p,0);assert.equal(g.players[1].life,40);assert.equal(exact().objects[raven].zone,'Battlefield');
  assert.deepEqual(q.data.cards,initialLib.slice(0,3));assert.equal(q.data.keep_count,1);assert.equal(q.data.up_to,false);
  kept=q.data.cards[1];unkept=q.data.cards.filter(id=>id!==kept);
  reject(1,{type:'SelectCards',data:{cards:[kept]}});
  reject(0,{type:'SelectCards',data:{cards:[]}});
  submit(0,{type:'SelectCards',data:{cards:[kept]}});
  break;
 }
 if(q.type==='Priority'){
  if(!announced){
   let own=new Set(g.battlefield.filter(i=>g.objects[i].controller===p).map(i=>g.objects[i].name));
   a=legal.find(a=>a.type==='PlayLand'&&!own.has(g.objects[a.data.object_id].name))??legal.find(a=>a.type==='PlayLand');
   if(!a&&p===0){a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===raven);if(a){announced=true;initialLib=[...exact().players[0].library];initialHand=[...exact().players[0].hand];}}
  }
  a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>id!==raven).slice(0,q.data.count)}};

 a??=legal[0];assert(a,JSON.stringify({q,p}));submit(p,a);
}
assert(announced&&kept&&unkept);
const orderPrompt=state().waiting_for;
assert.equal(orderPrompt.type,'DigRestSplitChoice','the remainder must be ordered by its owner, not silently placed');
assert.equal(orderPrompt.data.player,0);assert.equal(orderPrompt.data.library_owner,0);
assert.equal(orderPrompt.data.top_count,0);assert.equal(orderPrompt.data.bottom_count,2);
assert.deepEqual(orderPrompt.data.cards,unkept);
for(const id of unkept)assert.equal(exact().objects[id].zone,'Library');
const saved=e.export_game_state_json();
reject(1,{type:'SelectCards',data:{cards:unkept}});reject(0,{type:'SelectCards',data:{cards:[unkept[0],unkept[0]]}});
e.restore_game_state(saved);e.resume_restored_game_state();assert.equal(state().waiting_for.type,'DigRestSplitChoice');assert.deepEqual(state().waiting_for.data.cards,unkept);
submit(0,{type:'SelectCards',data:{cards:[...unkept].reverse()}});
const after=exact();assert.equal(after.objects[raven].zone,'Battlefield');assert.deepEqual(after.players[0].library,[...initialLib.slice(3),...unkept.slice().reverse()]);assert.deepEqual(after.players[0].hand,[...initialHand.filter(id=>id!==raven),kept]);
assert(after.objects[raven].keywords.includes('Flying'));assert.equal(after.objects[raven].power,1);assert.equal(after.objects[raven].toughness,2);
for(let n=0;n<1000;n++){let g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions,a;
 if(q.type!=='Priority'&&q.type!=='DeclareAttackers'&&q.type!=='DeclareBlockers'&&q.type!=='DiscardToHandSize'){assert.equal(q.type,'UnlessPayment');assert.equal(p,0);assert.equal(q.data.pending_effect.source_id,raven);assert.deepEqual(q.data.cost,{type:'Mana',cost:{type:'Cost',generic:2,shards:['Blue']}});break;}
 if(q.type==='Priority')a=legal.find(x=>x.type==='PassPriority');else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};else if(q.type==='DiscardToHandSize')a={type:'SelectCards',data:{cards:q.data.cards.slice(0,q.data.count)}};
 assert(a);submit(p,a);
}

const echo=state().waiting_for;assert.equal(echo.type,'UnlessPayment');const echoSaved=e.export_game_state_json();
for(const pay of [false,true]){
 e.restore_game_state(echoSaved);e.resume_restored_game_state();const pre=exact();
 submit(0,{type:'PayUnlessCost',data:{pay}});
 for(let n=0;n<40;n++){const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;
  if(q.type==='Priority')break;const legal=e.get_legal_actions_for_viewer_js(p).actions;console.log('pay prompt',q.type,JSON.stringify(legal).slice(0,800));let a=legal.find(x=>x.type==='PayMana')??legal.find(x=>x.type==='AutoPayMana')??legal.find(x=>!['CancelCast','CancelPayment','Undo'].includes(x.type));assert(a);submit(p,a);
 }
 const end=exact();assert.equal(end.waiting_for.type,'Priority');assert.equal(end.objects[raven].zone,pay?'Battlefield':'Graveyard');assert.equal(end.players[0].library.length,pre.players[0].library.length);
 const lands=end.battlefield.filter(id=>end.objects[id].controller===0&&end.objects[id].card_types.core_types.includes('Land'));assert.equal(lands.length,3);assert.equal(lands.filter(id=>end.objects[id].tapped).length,pay?3:0);
 console.log('RAVEN_ORDER_AND_ECHO_PASS',pay);
}
