/** Compatibility gate: old deployed WASM writes real local snapshots; new
 * packaged WASM opens them through the same restore + automation entry points
 * the client worker uses. Test a legal Commander match after actions plus an
 * active target-selection state. No state injection into a legal match.
 * Usage: node script OLD_JS OLD_WASM NEW_JS NEW_WASM OLD_DB NEW_DB
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [oldJs,oldWasm,newJs,newWasm,oldDb,newDb]=process.argv.slice(2);
assert(oldJs&&oldWasm&&newJs&&newWasm&&oldDb&&newDb);
const load=async(js,wasm,db)=>{
  const e=await import(pathToFileURL(resolve(js)).href);
  await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
  assert(e.load_card_database(await readFile(db))>36000);
  return e;
};
const old=await load(oldJs,oldWasm,oldDb);
const config=old.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const main={commander:["Sythis, Harvest's Hand"], main_deck:["Calix, Destiny's Hand",...Array(49).fill('Forest'),...Array(49).fill('Plains')],sideboard:[]};
const basic=(cmd,land)=>({commander:[cmd],main_deck:Array(99).fill(land),sideboard:[]});
const decks=[main,basic('Isamaru, Hound of Konda','Plains'),basic('Zurgo Bellstriker','Mountain'),basic('Skrelv, Defector Mite','Plains')];
for(const d of decks){
  assert.equal(old.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false}).selected_format_compatible,true);
}
old.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},42,config,{match_type:'Bo1'},4,0);
const submit=(e,p,a)=>assert.equal(e.submit_action(p,a).status,'applied',JSON.stringify({p,a}));
for(let p=0;p<4;p++)submit(old,p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let played=false;
for(let i=0;i<120&&!played;i++){
  const g=old.get_game_state().state,q=g.waiting_for,p=q.data?.player;
  assert(p!=null, JSON.stringify(q));
  const legal=old.get_legal_actions_for_viewer_js(p).actions;
  const land=p===0&&legal.find(a=>a.type==='PlayLand');
  if(land){submit(old,p,land);played=true;break;}
  const pass=legal.find(a=>a.type==='PassPriority');
  assert(pass,JSON.stringify(q));submit(old,p,pass);
}
assert(played,'old legal Commander game must take a real action before save');
const ordinary=old.export_game_state_json();
const ordinaryState=JSON.parse(ordinary).state;
assert.equal(ordinaryState.players.length,4);
assert(ordinaryState.players.every(p=>p.life===40));
assert(ordinaryState.objects&&Object.values(ordinaryState.objects).some(o=>o.zone==='Battlefield'&&o.controller===0&&o.card_types?.core_types.includes('Land')));
old.clear_game_state();
// This real engine-authored four-seat pending-spell fixture is loaded and then
// rewritten with the exact OLD deployed engine to witness previous-save decode.
old.restore_game_state(await readFile(new URL('../client/e2e/fixtures/phoneTargetSave.json',import.meta.url),'utf8'));
const mid=old.export_game_state_json(), midState=JSON.parse(mid).state;
assert.equal(midState.waiting_for.type,'TargetSelection');
const oldTargets=old.get_legal_actions_for_viewer_js(0).actions.filter(a=>a.type==='ChooseTarget');
assert(oldTargets.some(a=>a.data.target?.Player===1));
old.clear_game_state();
const next=await load(newJs,newWasm,newDb);
const snapshot=e=>JSON.parse(e.export_game_state_json()).state;
const compare=(before,after)=>{
  for(const k of ['turn_number','active_player','phase','priority_player'])assert.deepEqual(after[k],before[k],k);
  assert.deepEqual(after.players.map(p=>({life:p.life,hand:p.hand,library:p.library,graveyard:p.graveyard})),before.players.map(p=>({life:p.life,hand:p.hand,library:p.library,graveyard:p.graveyard})));
  assert.equal(after.waiting_for.type,before.waiting_for.type);
};
next.restore_game_state(ordinary);
next.resume_restored_game_state();
compare(ordinaryState,snapshot(next));
const ordinaryQ=next.get_game_state().state.waiting_for, ordinaryActor=ordinaryQ.data.player;
const nextLegal=next.get_legal_actions_for_viewer_js(ordinaryActor).actions;
const pass=nextLegal.find(a=>a.type==='PassPriority');
assert(pass);submit(next,ordinaryActor,pass);
console.log('Old deployed engine legal four-seat Commander save loaded with identical hold/hand/life/turn and accepted another action');
next.clear_game_state();
next.restore_game_state(mid);
next.resume_restored_game_state();
compare(midState,snapshot(next));
const newTargets=next.get_legal_actions_for_viewer_js(0).actions.filter(a=>a.type==='ChooseTarget');
assert.deepEqual(newTargets,oldTargets,'same target choices after old→new restart');
const target=newTargets.find(a=>a.data.target?.Player===1);
assert(target);submit(next,0,target);
assert(snapshot(next).stack.some(entry=>entry.kind.type==='Spell'&&entry.kind.data.ability?.targets?.some(t=>t.Player===1)));
console.log('Old deployed engine pending-target save restored and accepted the same target choice');
next.clear_game_state();
