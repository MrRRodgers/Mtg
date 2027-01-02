import assert from 'node:assert/strict';import fs from 'node:fs';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,dbPath,rulesPath,...cases]=process.argv.slice(2);
const e=await import(pathToFileURL(resolve(js)).href);e.initSync({module:fs.readFileSync(wasm)});
assert(e.load_card_database(fs.readFileSync(dbPath))>36000);
const cfg={...e.getFormatRegistry().find(x=>x.format==='Commander').default_config,allow_debug_actions:true};
const ds=[['Sheoldred, the Apocalypse','Swamp'],['Baral, Chief of Compliance','Island'],['Isamaru, Hound of Konda','Plains'],['Hope of Ghirapur','Wastes']].map(([c,l])=>({commander:[c],main_deck:Array(99).fill(l),sideboard:[]}));
const g=()=>JSON.parse(e.export_game_state_json()).state, act=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,r}));};
const reject=(p,a)=>{const r=e.submit_action(p,a);assert.notEqual(r.status,'applied',JSON.stringify({p,a,r}));};
const debug=(type,data)=>act(0,{type:'Debug',data:{type,data}});const legal=(p=0)=>e.get_legal_actions_for_viewer_js(p).actions;
function create(name,owner=0,zone='Battlefield'){const prev=new Set(Object.keys(g().objects));debug('CreateCard',{card_name:name,owner,zone,run_etb:false,nonlegendary:false,creation_kind:'Card',count:1});return Object.values(g().objects).find(o=>!prev.has(String(o.id))).id}
function passStack(){for(let i=0;i<24&&g().stack.length;i++){assert.equal(g().waiting_for.type,'Priority');act(g().waiting_for.data.player,{type:'PassPriority'});}}
function setup(zone){e.clear_game_state();e.initialize_game({player:ds[0],opponent:ds[1],ai_decks:ds.slice(2)},123,cfg,{match_type:'Bo1'},4,0);for(let p=0;p<4;p++)act(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});const champ=create('Champion of Stray Souls',0,zone);
const fodder=['Grizzly Bears','Llanowar Elves','Elite Vanguard'].map(n=>create(n));const gy=['Albino Troll','Doomed Traveler','Solemn Simulacrum'].map(n=>create(n,0,'Graveyard'));const enemy=create('Silvercoat Lion',1,'Graveyard');const foe=create('Grizzly Bears',1);for(let i=0;i<9;i++)create('Swamp');if(zone==='Battlefield')debug('SetSummoningSickness',{object_id:champ,sick:false});debug('SetPhase',{phase:'PreCombatMain',active_player:0});return {champ,fodder,gy,enemy,foe};}
for(const val of (cases.length?cases:['0','1','2','3','graveyard','target-limit','fodder-limit','saved-choice','response'])){
 const {champ,fodder,gy,enemy,foe}=setup(val==='graveyard'?'Graveyard':'Battlefield');
 if(val==='target-limit')debug('MoveToZone',{object_id:gy[2],to_zone:'Exile',simulate:true});
 if(val==='fodder-limit')debug('MoveToZone',{object_id:fodder[2],to_zone:'Exile',simulate:true});
 let cremate=null;if(val==='response'){create('Swamp',1);cremate=create('Cremate',1,'Hand');}
 const activations=legal().filter(x=>x.type==='ActivateAbility'&&x.data.source_id===champ);
 assert.deepEqual(activations.map(x=>x.data.ability_index),[val==='graveyard'?1:0]);
 act(0,activations[0]);
 if(val==='graveyard'){if(g().waiting_for.type==='ManaPayment')act(0,{type:'PassPriority'});passStack();assert.equal(g().objects[champ].zone,'Library');assert.equal(g().players[0].library[0],champ);console.log('CHAMPION_PASS graveyard');continue;}
 const x=Number.isNaN(Number(val))?2:Number(val);assert.equal(g().waiting_for.type,'ChooseXValue');
 console.log('X_RANGE',val,g().waiting_for.data.min,g().waiting_for.data.max);
 if(val==='target-limit'||val==='fodder-limit'){assert.equal(g().waiting_for.data.max,2);reject(0,{type:'ChooseX',data:{value:3}});assert.equal(g().waiting_for.type,'ChooseXValue');console.log('CHAMPION_PASS',val);continue;}
 assert.equal(g().waiting_for.data.max,3);reject(0,{type:'ChooseX',data:{value:4}});
 assert(g().waiting_for.data.min<=x&&g().waiting_for.data.max>=x);
 act(0,{type:'ChooseX',data:{value:x}});
 let targeted=0,paid=false;
 for(let i=0;i<25&&g().waiting_for.type!=='Priority';i++){
  let q=g().waiting_for;console.log('CHAMPION_STEP',x,q.type,JSON.stringify(q.data).slice(0,220));
  if(q.type==='TargetSelection'){
   assert(targeted<x);assert(!g().objects[champ].tapped);assert(fodder.every(id=>g().objects[id].zone==='Battlefield'));
   if(targeted===0){assert(!legal().some(a=>a.type==='ChooseTarget'&&a.data.target?.Object===enemy));reject(0,{type:'ChooseTarget',data:{target:{Object:enemy}}});}else {assert(!legal().some(a=>a.type==='ChooseTarget'&&a.data.target?.Object===gy[targeted-1]));}
 if(val==='saved-choice'&&targeted===1){let save=e.export_game_state_json();e.restore_game_state(save);e.resume_restored_game_state();assert.equal(g().waiting_for.type,'TargetSelection');}
   const a=legal().find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===gy[targeted]);assert(a,'expected own graveyard target');act(0,a);targeted++;
  }else if(q.type==='PayCost'){
   assert.equal(targeted,x);assert.equal(q.data.count,x);assert.equal(q.data.min_count,x);assert(!q.data.choices.includes(champ));assert(!q.data.choices.includes(foe));
   if(x>0){reject(0,{type:'SelectCards',data:{cards:fodder.slice(0,x-1)}});assert.equal(g().waiting_for.type,'PayCost');if(x>1)reject(0,{type:'SelectCards',data:{cards:Array(x).fill(fodder[0])}});reject(0,{type:'SelectCards',data:{cards:[champ,...fodder.slice(1,x)]}});}
 if(val==='saved-choice'){const save=e.export_game_state_json();e.restore_game_state(save);e.resume_restored_game_state();assert.equal(g().waiting_for.type,'PayCost');}
   act(0,{type:'SelectCards',data:{cards:fodder.slice(0,x)}});paid=true;
  }else if(q.type==='ManaPayment'){act(0,{type:'PassPriority'});}
  else if(q.type==='ChooseXValue'){assert.fail('duplicate X prompt');}
  else assert.fail('unexpected '+q.type);
 }
 assert.equal(targeted,x);if(x>0)assert(paid);
 assert.equal(g().waiting_for.type,'Priority');assert.equal(g().stack.length,1);assert(g().objects[champ].tapped);for(let i=0;i<3;i++)assert.equal(g().objects[fodder[i]].zone,i<x?'Graveyard':'Battlefield');
 if(x===2){const save=e.export_game_state_json();e.restore_game_state(save);e.resume_restored_game_state();assert.equal(g().stack.length,1);}
 if(val==='response'){act(0,{type:'PassPriority'});let cast=legal(1).find(a=>a.type==='CastSpell'&&a.data.object_id===cremate);assert(cast);act(1,cast);let a=legal(1).find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===gy[0]);assert(a);act(1,a);if(g().waiting_for.type==='ManaPayment')act(1,{type:'PassPriority'});}
 passStack();for(let i=0;i<3;i++)assert.equal(g().objects[gy[i]].zone,val==='response'&&i===0?'Exile':i<x?'Battlefield':'Graveyard');assert.equal(g().objects[enemy].zone,'Graveyard');console.log('CHAMPION_PASS',x);
}
