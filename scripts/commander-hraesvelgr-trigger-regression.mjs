import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,db,expected='warning']=process.argv.slice(2);const e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const names=['Phyrexian Walker','Myr Sire','Myr Retriever','Steel Overseer','Signal Pest','Bonded Construct','Opt','Memnite','Gingerbrute','Ornithopter','Shield Sphere','Myr Scrapling','Sol Ring','Consider','Ponder','Sparring Construct','Universal Automaton','Silver Myr'];const deck={commander:['Hraesvelgr of the First Brood'],main_deck:[...names,...Array(81).fill('Island')],sideboard:[]};
const spells=['Raise the Alarm','Revitalize','Inspired Charge','Disenchant','Soul Partition','Generous Gift','Make a Stand','Rootborn Defenses','Moment of Heroism','Light of Hope','Defiant Strike','Shelter'];const opp={commander:['Isamaru, Hound of Konda'],main_deck:[...spells,...Array(87).fill('Plains')],sideboard:[]},o2={commander:['Saffi Eriksdotter'],main_deck:[...Array(50).fill('Forest'),...Array(49).fill('Plains')],sideboard:[]},o3={commander:['Hope of Ghirapur'],main_deck:Array(99).fill('Wastes'),sideboard:[]};
const v=e.evaluate_deck_compatibility_js({...deck,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});console.log('compat',v.selected_format_compatible,v.coverage.unsupported_cards);assert(v.selected_format_compatible);assert.equal(v.coverage.unsupported_cards.some(x=>x.name==='Hraesvelgr of the First Brood'&&x.gaps.includes('Misparse:wrong_object')),expected==='warning');
const exact=()=>JSON.parse(e.export_game_state_json()).state;const state=()=>e.get_game_state().state;const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));return r;};

e.initialize_game({player:deck,opponent:opp,ai_decks:[o2,o3],ai_difficulties:['Medium','Medium','Medium']},11,cfg,{match_type:'Bo1'},4,0);
const init=exact();
const id=(p,name)=>init.players[p].hand.find(i=>init.objects[i].name===name);
const steel=id(0,'Steel Overseer'),pest=id(0,'Signal Pest'),opt=id(0,'Opt'),rootborn=id(1,'Rootborn Defenses');assert(steel&&pest&&opt&&rootborn);
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let dragon,etb=false,etbVerified=false,pestCast=false,pestVerified=false,rootCast=false,rootVerified=false,optCast=false,optTrigger=false,oldPower,done=false;
for(let n=0;n<1800;n++){
 const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
 dragon??=g.battlefield.find(i=>g.objects[i].name==='Hraesvelgr of the First Brood');
 if(q.type==='Priority'&&dragon&&etb&&!etbVerified&&g.stack.length===0){
  assert.equal(g.objects[steel].power,2);assert(g.objects[steel].static_definitions.some(s=>s.mode==='CantBeBlocked'));const k=g.objects[dragon].keywords;assert(k.includes('Flying')&&k.includes('Vigilance')&&k.some(x=>x.Ward?.data?.generic===2));etbVerified=true;console.log('ETB_KEYWORDS_PASS');
 }
 if(q.type==='Priority'&&g.stack.length===0&&pestCast&&!pestVerified&&g.objects[pest]?.zone==='Battlefield'){pestVerified=true;console.log('OWN_CREATURE_NO_TRIGGER');}
 if(q.type==='Priority'&&g.stack.length===0&&rootCast&&!rootVerified&&g.objects[rootborn]?.zone==='Graveyard'){rootVerified=true;console.log('OPPONENT_NONCREATURE_NO_TRIGGER');}
 if(q.type==='Priority'&&optTrigger&&g.objects[steel].power===oldPower+1){assert(g.objects[steel].static_definitions.some(s=>s.mode==='CantBeBlocked'));assert.equal(g.stack.length,1);assert.equal(g.objects[opt].zone,'Stack');console.log('OWN_NONCREATURE_BEFORE_SPELL_PASS');done=true;break;}
 if(q.type==='Priority'){
  a=legal.find(x=>x.type==='PlayLand');
  if(!a&&p===0&&!etbVerified){
   a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===steel)??legal.find(x=>x.type==='CastSpell'&&g.objects[x.data.object_id]?.name==='Hraesvelgr of the First Brood');
  }else if(!a&&p===0&&etbVerified&&!pestCast){
   a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===pest);if(a)pestCast=true;
  }else if(!a&&p===0&&pestVerified&&rootVerified&&!optCast){
   a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===opt);if(a){optCast=true;oldPower=g.objects[steel].power;}
  }
  if(!a&&p===1&&etbVerified&&!rootCast){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===rootborn);if(a)rootCast=true;}
  if(!a&&p!==0)a=legal.find(x=>x.type==='CastSpell'&&['Isamaru, Hound of Konda','Saffi Eriksdotter','Hope of Ghirapur'].includes(g.objects[x.data.object_id]?.name));
  a??=legal.find(x=>x.type==='PassPriority');
 }else if(q.type==='TriggerTargetSelection'&&q.data.source_id===dragon){
  assert.equal(p,0);
  if(!etb){assert(q.data.description.includes('enters'));etb=true;}
  else {assert(pestVerified&&rootVerified&&optCast&&!optTrigger,'unexpected Hraesvelgr trigger');assert(q.data.description.includes('noncreature'));assert.equal(q.data.trigger_event.data.object_id,opt);optTrigger=true;const saved=e.export_game_state_json();const before=exact().waiting_for;e.restore_game_state(saved);e.resume_restored_game_state();assert.deepEqual(exact().waiting_for,before);}
  a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===steel);assert(a);
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.filter(i=>![pest,opt,rootborn].includes(i)).slice(0,q.data.count)}};
 a??=legal.find(x=>x.type!=='CancelCast');assert(a,JSON.stringify({q,p}));submit(p,a);
}
assert(done&&etbVerified&&pestVerified&&rootVerified&&optTrigger);
