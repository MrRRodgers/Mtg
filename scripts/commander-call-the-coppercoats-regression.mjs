import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';import {readFile,writeFile} from 'node:fs/promises';
const [js,wasm,db,mode='verified']=process.argv.slice(2);const e=await import(pathToFileURL(resolve(js)));await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>(process.env.COMMANDER_DEV_FILTERED_DB==='1'?5:36000));
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const D=(commander,spells,land)=>({commander:[commander],main_deck:[...spells,...Array(99-spells.length).fill(land)],sideboard:[]});
const decks=[D('Isamaru, Hound of Konda',['Call the Coppercoats','Savannah Lions','Elite Vanguard'],'Plains'),D('Josu Vess, Lich Knight',['Walking Corpse','Diregraf Ghoul','Gravecrawler','Rotting Regisaur','Dread Wanderer','Festering Mummy','Undead Augur','Drainpipe Vermin','Ornithopter','Shambling Ghast','Carrion Feeder','Butcher Ghoul'],'Swamp'),D('Isamaru, Hound of Konda',['Savannah Lions','Elite Vanguard','Ornithopter'],'Plains'),D('Zurgo Bellstriker',['Goblin Guide','Raging Goblin','Jackal Pup','Ornithopter'],'Mountain')];
for(const d of decks){const c=e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(c.selected_format_compatible,JSON.stringify(c));if(d===decks[0])assert.equal(c.coverage.unsupported_cards.some(x=>x.name==='Call the Coppercoats'),mode==='baseline');}
const state=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state,submit=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));};
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,cfg,{match_type:'Bo1'},4,0);const begin=exact(),spell=Object.values(begin.objects).find(o=>o.name==='Call the Coppercoats').id;
const isC=o=>o.card_types?.core_types?.includes('Creature'),land=o=>o.name==='Plains',own=(g,p,pred)=>g.battlefield.filter(i=>g.objects[i].controller===p&&pred(g.objects[i]));
console.log('opening',begin.players.map(p=>p.hand.map(i=>begin.objects[i].name)));for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
function common(g,q,p,legal){if(q.type==='DeclareAttackers')return {type:'DeclareAttackers',data:{attacks:[]}};if(q.type==='DeclareBlockers')return {type:'DeclareBlockers',data:{assignments:[]}};if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')return {type:'SelectCards',data:{cards:q.data.cards.filter(i=>i!==spell).slice(0,q.data.count)}};return legal[0];}
let save;
for(let n=0;n<2000;n++){
 const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
 if(n%100===0)console.log('setup',n,g.turn_number,g.objects[spell].zone,[0,1,2,3].map(p=>own(g,p,isC).length));
 if(q.type==='Priority'){
  if(p===0&&g.active_player===0&&[0,1,2,3].every(p=>own(g,p,isC).length>=1)&&own(g,3,isC).length>=2&&own(g,0,o=>land(o)&&!o.tapped).length>=7&&legal.some(a=>a.type==='CastSpell'&&a.data.object_id===spell)){save=e.export_game_state_json();console.log('READY',n,g.turn_number,[0,1,2,3].map(p=>own(g,p,isC).map(id=>g.objects[id].name)));break;}
  a=legal.find(a=>a.type==='PlayLand');
  if(!a&&own(g,p,isC).length<(p===3?2:1))a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id!==spell&&isC(begin.objects[a.data.object_id]));
  a??=legal.find(a=>a.type==='PassPriority');
 }else a=common(g,q,p,legal);
 assert(a,JSON.stringify({q,p,legal}));submit(p,a);
}assert(save);
for(const seats of (mode!=='verified'?[[3]]:[[],[1],[2],[3],[1,3],[1,2,3]])){
 e.restore_game_state(save);e.resume_restored_game_state();const initial=exact(),pool=[0,1,2,3].map(p=>own(initial,p,isC)),mana=own(initial,0,o=>land(o)&&!o.tapped),expected=seats.reduce((n,p)=>n+pool[p].length,0),cost=3+Math.max(0,seats.length-1)*2;let cast=false,targeted=false,done=false;
 for(let n=0;n<70;n++){
  const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
  if(cast&&g.stack.length===0&&q.type==='Priority'&&g.objects[spell].zone==='Graveyard'){
   const final=exact(),tokens=own(final,0,isC).filter(i=>!pool[0].includes(i));
   assert.equal(mana.filter(i=>final.objects[i].tapped).length,cost,'strive exact mana spend');
   for(const p of [1,2,3])assert.deepEqual(own(final,p,isC),pool[p],'opponent board not changed');
   assert.equal(tokens.length,mode==='verified'?expected:0);if(mode==='baseline'||mode==='old-engine')assert(expected>0);
   for(const id of tokens){let o=final.objects[id];assert.equal(o.power,1);assert.equal(o.toughness,1);assert(o.card_types.subtypes.includes('Human'));assert(o.card_types.subtypes.includes('Soldier'));assert.deepEqual(o.color,['White']);}
   console.log(JSON.stringify({mode,seats,expected,actual:tokens.length,cost}));done=true;break;
  }
  if(q.type==='Priority'){if(!cast&&p===0){a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===spell);if(a)cast=true;}a??=legal.find(a=>a.type==='PassPriority');}
  else if(q.type==='TargetSelection'&&p===0&&!targeted){a={type:'SelectTargets',data:{targets:seats.map(p=>({Player:p}))}};targeted=true;}
  else a=common(g,q,p,legal);
  assert(a,JSON.stringify({q,p,legal}));submit(p,a);
 }assert(done);
}
