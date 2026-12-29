/** Yennett: the revealed top card is castable only with odd mana value,
 * and when not cast the same card is drawn (including declined cast).
 * Exercises normal, unmodified legal four-seat Commander actions.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,wasm,dataPath,mode='strict']=process.argv.slice(2);
assert(js&&wasm&&dataPath);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
const deck=(commander,main_deck)=>({commander:[commander],main_deck,sideboard:[]});
const cards=['Sol Ring','Ornithopter of Paradise','Soul Warden','Serra Ascendant','Baleful Strix','Ponder','Brainstorm','Preordain','Opt','Consider','Dismember','Murder','Vindicate','Esper Sentinel','Swords to Plowshares','Path to Exile','Dark Ritual','Counterspell','Solemn Simulacrum','Midnight Clock',"Commander's Sphere",'Arcane Signet'];
const decks=[deck('Yennett, Cryptic Sovereign',[...cards,...Array(26).fill('Plains'),...Array(25).fill('Island'),...Array(26).fill('Swamp')]),deck('Isamaru, Hound of Konda',Array(99).fill('Plains')),deck('Baral, Chief of Compliance',Array(99).fill('Island')),deck('Yargle, Glutton of Urborg',Array(99).fill('Swamp'))];
const raw=await readFile(dataPath,'utf8');
let data=raw;
if(mode.startsWith('subset')||mode==='baseline'){
 const db=JSON.parse(raw);const card=db['yennett, cryptic sovereign'];
 if(mode.startsWith('subset')){
  card.triggers[0].execute.sub_ability.condition={type:'TargetMatchesFilter',filter:{type:'Typed',type_filters:[],controller:null,properties:[{type:'ManaValueParity',parity:{type:'Fixed',value:'Odd'}}]},use_lki:false};
  delete card.metadata.confirmed_misparse;
 }
 const names=[...new Set([...decks.flatMap(d=>[...d.commander,...d.main_deck]),'Dark Banishing'])];
 data=JSON.stringify(Object.fromEntries(names.map(n=>[n.toLowerCase(),db[n.toLowerCase()]])));
}
assert(e.load_card_database(new TextEncoder().encode(data))>(mode==='strict'?36000:20));
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const s=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state;
function submit(p,a){let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));}
const scenarioList=mode==='baseline'?[[199,'Solemn Simulacrum',false]]:mode==='subset-accept'?[[200,'Swords to Plowshares',true]]:mode==='subset-impossible'?[[200,'Dark Banishing',false]]:[[199,'Solemn Simulacrum',false],[200,'Swords to Plowshares',false],[200,'Swords to Plowshares',true],[201,'Swamp',false],[200,'Dark Banishing',false]];
for(const [seed,expectedName,accept] of scenarioList){
 e.clear_game_state();
 const playerDeck=expectedName==='Dark Banishing'?{...decks[0],main_deck:decks[0].main_deck.map(n=>n==='Swords to Plowshares'?'Dark Banishing':n)}:decks[0];
 e.initialize_game({player:playerDeck,opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
 const result=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
 assert.equal(result.selected_format_compatible,true);
 if(mode!=='baseline')assert(!result.coverage.unsupported_cards.some(x=>x.name==='Yennett, Cryptic Sovereign'),JSON.stringify(result.coverage));
 const id=Object.values(exact().objects).find(o=>o.name==='Yennett, Cryptic Sovereign').id;
 for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
 let attacked=false,top=null,next=null,hand=null,optionalSeen=false,selectedTarget=false,done=false;
 for(let i=0;i<1500;i++){
  const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;
  if(attacked&&q.type==='Priority'&&g.phase==='DeclareAttackers'&&g.stack.length===0){
   const state=exact(),z=state.objects[top];
   assert.equal(z.name,expectedName);
   if(expectedName!=='Dark Banishing')assert.equal(optionalSeen,mode==='baseline'||expectedName==='Swords to Plowshares','only odd may be offered a cast');
   assert.equal(z.zone,accept?'Graveyard':'Hand');
   assert.equal(state.players[0].library[0],next,'only revealed top is removed');
   assert.equal(state.players[0].hand.length,hand+(accept?0:1),'cast does not also draw');
   if(accept){assert.equal(state.objects[id].zone,'Exile','the sole legal target resolves into exile');}
   console.log(JSON.stringify({seed,actions:i,name:z.name,accept,optionalSeen,zone:z.zone,selectedTarget}));
   done=true;break;
  }
  const legal=e.get_legal_actions_for_viewer_js(p).actions;
  let a;
  if(q.type==='Priority'){
   if(g.active_player===p){a=legal.find(a=>a.type==='PlayLand');if(!a&&p===0)a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===id);}
   a??=legal.find(a=>a.type==='PassPriority');
  }else if(q.type==='DeclareAttackers'){
   let attacks=[];
   if(p===0&&!attacked&&q.data.valid_attacker_ids.includes(id)){
    const state=exact();[top,next]=state.players[0].library;
    assert.equal(state.objects[top].name,expectedName);hand=state.players[0].hand.length;
    attacks=[[id,{type:'Player',data:1}]];attacked=true;
   }
   a={type:'DeclareAttackers',data:{attacks}};
  }else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
  else if(attacked&&q.type==='OptionalEffectChoice'){
   assert.equal(p,0);assert.equal(q.data.decision_subject_id,top);assert(!optionalSeen);optionalSeen=true;
   a=legal.find(a=>a.type==='DecideOptionalEffect'&&a.data.accept===(accept||expectedName==='Dark Banishing'));
  }else if(attacked&&q.type==='TargetSelection'){
   assert(accept);a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===id);assert(a);selectedTarget=true;
  }else if(attacked&&q.type==='CommanderZoneChoice'){
   a=legal.find(a=>a.type==='DecideOptionalEffect'&&a.data.accept===false);
  }else if(attacked){
   console.log('pending',q.type,JSON.stringify(q.data).slice(0,240),JSON.stringify(legal).slice(0,300));
   a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===top)??legal.find(a=>a.type==='ChooseCastingVariant'&&a.data.index===0)??legal[0];
  }else a=legal.find(a=>['ChooseManaColor','ChooseTarget','OrderTriggers','SelectCards','ChooseOption'].includes(a.type))??legal[0];
  assert(a,JSON.stringify(q));submit(p,a);
 }
 assert(done,`fixture ${seed}/${accept} must complete`);
}
