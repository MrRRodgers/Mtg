import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,wasm,db]=process.argv.slice(2);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck=(cmd,cards,land)=>({commander:[cmd],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const cards=['Desert Warfare',...Array(13).fill('Forest'),'Grasping Dunes',...Array(10).fill('Plains'),'Bucolic Ranch',...Array(5).fill('Mountain'),'Hostile Desert',...Array(7).fill('Snow-Covered Forest'),'Cradle of the Accursed',...Array(25).fill('Snow-Covered Plains'),'Hashep Oasis',...Array(16).fill('Snow-Covered Mountain'),'Desert of the Indomitable',...Array(16).fill('Wastes')];assert.equal(cards.length,99);
const decks=[deck('Marisi, Breaker of the Coil',cards,'Forest'),deck('Isamaru, Hound of Konda',[],'Plains'),deck('Kytheon, Hero of Akros',[],'Plains'),deck('Yargle, Glutton of Urborg',[],'Swamp')];
if(process.env.ALLOW_BASELINE_RED!=='1'){const coverage=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(coverage.selected_format_compatible);assert(!coverage.coverage.unsupported_cards.some(c=>c.name==='Desert Warfare'),JSON.stringify(coverage.coverage));}
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,cfg,{match_type:'Bo1'},4,0);
const s=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state;
const initial=exact(),names=Object.fromEntries(Object.values(initial.objects).map(o=>[o.id,o.name])),id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
const warfare=id('Desert Warfare'),dunes=id('Grasping Dunes'),hostile=id('Hostile Desert'),cycle=id('Desert of the Indomitable'),victim=id('Isamaru, Hound of Konda'),desertIDs=['Grasping Dunes','Bucolic Ranch','Hostile Desert','Cradle of the Accursed','Hashep Oasis'].map(id);
console.log('opening',initial.players[0].hand.map(i=>names[i]));
assert([warfare,...desertIDs,cycle].every(i=>initial.players[0].hand.includes(i)));
const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));};
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
function common(g,q,p,legal){
 if(q.type==='DeclareAttackers')return {type:'DeclareAttackers',data:{attacks:[]}};
 if(q.type==='DeclareBlockers')return {type:'DeclareBlockers',data:{assignments:[]}};
 if(q.type==='DiscardToHandSize')return {type:'SelectCards',data:{cards:q.data.cards.filter(i=>['Plains','Swamp','Snow-Covered Plains','Forest','Mountain','Snow-Covered Forest','Snow-Covered Mountain','Wastes'].includes(names[i])).slice(0,q.data.count)}};
 return legal[0];
}
const deserts=g=>Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===0&&o.card_types.subtypes.includes('Desert'));
const tokens=g=>Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===0&&o.name==='Sand Warrior');
let save,actions=0,sawFour=false;
for(;actions<1400;actions++){
 const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;
 let a;
 if(q.type==='Priority'){
  if(g.active_player===0&&g.phase==='BeginCombat'&&g.stack.length===0&&g.objects[warfare].zone==='Battlefield'&&deserts(g).length===4){assert.equal(tokens(g).length,0);sawFour=true;}
  if(p===0&&g.active_player===0&&g.phase==='PreCombatMain'&&g.stack.length===0&&g.objects[warfare].zone==='Battlefield'&&deserts(g).length===5&&Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===0&&o.card_types.core_types.includes('Land')&&!o.tapped).length>=5){save=e.export_game_state_json();break;}
  a=legal.find(x=>x.type==='PlayLand'&&p===0&&desertIDs.includes(x.data.object_id))??legal.find(x=>x.type==='PlayLand'&&x.data.object_id!==cycle);
  if(!a&&p===0&&g.stack.length===0)a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===warfare);
  if(!a&&p===1&&g.stack.length===0)a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===victim);
  a??=legal.find(x=>x.type==='PassPriority');
 } else a=common(g,q,p,legal);
 if(actions%100===0)console.log(actions,g.turn_number,g.phase,deserts(g).length,g.objects[warfare].zone);
 assert(a,JSON.stringify({q,p,actions,legal}));submit(p,a);
}
assert(sawFour,'four Desert negative control');assert(save,'setup warfare at exactly 5 Deserts, 5 available mana');const snap=exact(),turn=snap.turn_number;
for(const branch of ['five','sacrifice','exile','cycle']){
 e.restore_game_state(save);e.resume_restored_game_state();
 let activated=false,exiled=false,done=false,sawCombat=false,checkedEnd=false;
 const expectedTokens=branch==='five'||branch==='cycle'?5:0;
 for(let i=0;i<550;i++){
  const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;
  let a;
  if(g.turn_number!==turn&&!checkedEnd){const state=exact();console.log('result',branch,{tokens:tokens(g).length,dunes:state.objects[dunes].zone,cycle:state.objects[cycle].zone,deserts:deserts(g).length});assert(sawCombat);assert.equal(tokens(g).length,expectedTokens);
   if(branch==='sacrifice'){assert.equal(state.objects[dunes].zone,'Battlefield');assert.equal(state.objects[dunes].controller,0);assert.equal(state.objects[dunes].tapped,false);}
   if(branch==='exile')assert.equal(state.objects[dunes].zone,'Exile');
   if(branch==='cycle'){assert.equal(state.objects[cycle].zone,'Battlefield');assert.equal(state.objects[cycle].controller,0);assert.equal(state.objects[cycle].tapped,true);}
   checkedEnd=true;if(branch!=='cycle'){done=true;break;}}
  if(branch==='cycle'&&checkedEnd&&g.active_player!==0)assert.equal(tokens(g).length,5,'no token creation on opponent turns');
  if(branch==='cycle'&&checkedEnd&&g.active_player===0&&g.phase==='BeginCombat'&&q.type==='Priority'&&g.stack.length===0){assert.equal(deserts(g).length,6);assert.equal(tokens(g).length,11);assert(tokens(g).every(t=>t.keywords.includes('Haste')));console.log('six Desert combat',tokens(g).length,'including 5 previous');done=true;break;}
  if(q.type==='Priority'){
   if(g.turn_number===turn&&g.phase==='BeginCombat'&&g.stack.length===0){assert.equal(tokens(g).length,expectedTokens);if(branch==='cycle')assert.equal(g.objects[cycle].zone,'Graveyard');if(branch==='sacrifice')assert.equal(g.objects[dunes].zone,'Graveyard');if(branch==='exile')assert.equal(g.objects[dunes].zone,'Exile');sawCombat=true;for(const t of tokens(g)){assert(t.keywords.includes('Haste'));assert.equal(t.owner,0);assert.deepEqual([...t.card_types.subtypes].sort(),['Sand','Warrior']);assert.equal(t.power,1);assert.equal(t.toughness,1);assert.deepEqual([...t.color].sort(),['Green','Red','White']);}}
   if(!activated&&p===0&&g.phase==='PreCombatMain'&&g.stack.length===0){
    if(['sacrifice','exile'].includes(branch)){a=legal.find(x=>x.type==='ActivateAbility'&&x.data.source_id===dunes&&x.data.ability_index!==0);if(a)activated=true;}
    else if(branch==='cycle'){a=legal.find(x=>x.type==='ActivateAbility'&&x.data.source_id===cycle);if(a)activated=true;}
   }
   if(!a&&branch==='exile'&&activated&&!exiled&&p===0&&g.objects[dunes].zone==='Graveyard'&&g.stack.length===0){a=legal.find(x=>x.type==='ActivateAbility'&&x.data.source_id===hostile&&x.data.ability_index!==0);if(a)exiled=true;}
   a??=legal.find(x=>x.type==='PassPriority');
  }else if(q.type==='TargetSelection'){a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===victim);}
  else if(q.type==='EffectZoneChoice'||q.type==='CostSelection'||q.type==='ChooseFromZoneChoice'){console.log('cost choice',q.type,JSON.stringify(q.data).slice(0,400),legal);a=legal.find(x=>x.data?.cards?.includes(dunes))??legal[0];}
  else a=common(g,q,p,legal);
  assert(a,JSON.stringify({q,p,legal,branch}));submit(p,a);
 }
 assert(done&&sawCombat&&(branch==='five'||activated)&&(branch!=='exile'||exiled),branch);
}
console.log('PASS',actions,sawFour);e.clear_game_state();
