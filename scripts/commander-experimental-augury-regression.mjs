import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,db,expected='warning']=process.argv.slice(2);const e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck={commander:['Niv-Mizzet, Parun'],main_deck:['Experimental Augury','Iron Apprentice','Arcbound Worker','Arcbound Stinger','Arcbound Slith','Walking Ballista','Hangarback Walker','Patchwork Automaton','Phyrexian Revoker','Opt','Lightning Bolt',...Array(44).fill('Island'),...Array(44).fill('Mountain')],sideboard:[]};
const opp={commander:['Saffi Eriksdotter'],main_deck:[...Array(50).fill('Forest'),...Array(49).fill('Plains')],sideboard:[]},o2={commander:['Isamaru, Hound of Konda'],main_deck:Array(99).fill('Plains'),sideboard:[]},o3={commander:['Hope of Ghirapur'],main_deck:Array(99).fill('Wastes'),sideboard:[]};
const v=e.evaluate_deck_compatibility_js({...deck,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(v.selected_format_compatible);assert.equal(v.coverage.unsupported_cards.some(x=>x.name==='Experimental Augury'),expected==='warning');
const exact=()=>JSON.parse(e.export_game_state_json()).state;const state=()=>e.get_game_state().state;const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));};
e.initialize_game({player:deck,opponent:opp,ai_decks:[o2,o3],ai_difficulties:['Medium','Medium','Medium']},14,cfg,{match_type:'Bo1'},4,0);
let first=exact();const aug=first.players[0].hand.find(id=>first.objects[id].name==='Experimental Augury'),stinger=first.players[0].hand.find(id=>first.objects[id].name==='Arcbound Stinger');assert(aug&&stinger);
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let stingerAnnounced=false,augAnnounced=false,initialLib,initialHand,kept,rest;
for(let n=0;n<2000;n++){
 let s=state(),q=s.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions,a;
 if(q.type==='DigChoice'&&augAnnounced){
  assert.equal(p,0);assert.deepEqual(q.data.cards,initialLib.slice(0,3));assert.equal(q.data.keep_count,1);assert.equal(q.data.up_to,false);
  kept=q.data.cards[1];rest=q.data.cards.filter(id=>id!==kept);assert.equal(exact().objects[stinger].counters.P1P1,1);
  submit(0,{type:'SelectCards',data:{cards:[kept]}});break;
 }
 if(q.type==='Priority'){
  if(!augAnnounced){
   let own=new Set(s.battlefield.filter(i=>s.objects[i].controller===p).map(i=>s.objects[i].name));a=legal.find(x=>x.type==='PlayLand'&&!own.has(s.objects[x.data.object_id].name))??legal.find(x=>x.type==='PlayLand');
   if(!a&&p===0&&!stingerAnnounced){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===stinger);if(a)stingerAnnounced=true;}
   if(!a&&p===0&&s.objects[stinger]?.zone==='Battlefield'){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===aug);if(a){augAnnounced=true;initialLib=[...exact().players[0].library];initialHand=[...exact().players[0].hand];}}
  }
  a??=legal.find(x=>x.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>id!==aug&&id!==stinger).slice(0,q.data.count)}};
 a??=legal.find(x=>x.type!=='CancelCast');assert(a,JSON.stringify({q,p}));submit(p,a);
}
assert(kept&&rest);
let q=state().waiting_for;assert.equal(q.type,'DigRestSplitChoice');assert.equal(q.data.player,0);assert.equal(q.data.library_owner,0);assert.equal(q.data.top_count,0);assert.equal(q.data.bottom_count,2);assert.deepEqual(q.data.cards,rest);assert.equal(exact().objects[stinger].counters.P1P1,1);
const saved=e.export_game_state_json();
const reject=(p,a)=>{const before=exact();let result;try{result=e.submit_action(p,a);}catch{result={status:'rejected'};}assert.notEqual(result?.status,'applied',JSON.stringify(a));const after=exact();assert.deepEqual(after.waiting_for,before.waiting_for);assert.deepEqual(after.players[0].library,before.players[0].library);assert.equal(after.objects[stinger].counters.P1P1,1);};
reject(1,{type:'SelectCards',data:{cards:rest}});reject(0,{type:'SelectCards',data:{cards:[rest[0],rest[0]]}});
for(const choose of [true,false]){
 e.restore_game_state(saved);e.resume_restored_game_state();assert.equal(state().waiting_for.type,'DigRestSplitChoice');
 const order=choose?[...rest].reverse():rest;
 submit(0,{type:'SelectCards',data:{cards:order}});
 const mid=exact();assert.equal(mid.waiting_for.type,'ProliferateChoice');assert.equal(mid.waiting_for.data.player,0);assert.equal(mid.objects[stinger].counters.P1P1,1);assert.deepEqual(mid.players[0].library,[...initialLib.slice(3),...order]);assert.deepEqual(mid.players[0].hand,[...initialHand.filter(id=>id!==aug),kept]);
 assert.deepEqual(mid.waiting_for.data.eligible,[{Object:stinger}]);
 const target=e.get_legal_actions_for_viewer_js(0).actions.find(a=>a.type==='SelectTargets'&&a.data.targets.length===1&&a.data.targets[0]?.Object===stinger);
 assert(target);
 submit(0,choose?target:{type:'SelectTargets',data:{targets:[]}});
 const done=exact();assert.equal(done.waiting_for.type,'Priority');assert.equal(done.stack.length,0);assert.equal(done.objects[aug].zone,'Graveyard');assert.equal(done.objects[stinger].counters.P1P1,choose?2:1);assert.equal(done.objects[stinger].power,choose?2:1);assert.deepEqual(done.players[0].library,[...initialLib.slice(3),...order]);console.log('AUGURY_ORDER_THEN_PROLIFERATE_PASS',choose,order);
}
