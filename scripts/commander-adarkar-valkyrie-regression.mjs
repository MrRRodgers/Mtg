/** Adarkar Valkyrie: exact chosen other creature, same-turn death only.
 * Five branches restored from an actual legal four-player target choice.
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
const deck=(commander,main_deck)=>({commander:[commander],main_deck,sideboard:[]});
const kills=['Murder','Hero\'s Downfall','Infernal Grasp','Ultimate Price','Heartless Act','Go for the Throat','Doom Blade','Fatal Push','Cut Down','Dismember','Dark Banishing','Disfigure','Tragic Slip','Vendetta','Unholy Heat'];
// Exclude off-color Unholy Heat.
kills.pop();
const d=[deck('Isamaru, Hound of Konda',['Adarkar Valkyrie',...Array(98).fill('Plains')]),deck('Rograkh, Son of Rohgahh',Array(99).fill('Mountain')),deck('Yargle, Glutton of Urborg',[...kills,...Array(99-kills.length).fill('Swamp')]),deck('Baral, Chief of Compliance',['Unsummon','Vapor Snag','Into the Roil','Blink of an Eye','Fading Hope','Snap','Boomerang','Withdraw','Wipe Away','Disperse',...Array(89).fill('Island')])];
const compatibility=e.evaluate_deck_compatibility_js({...d[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(compatibility.selected_format_compatible);
assert(!compatibility.coverage.unsupported_cards.some(c=>c.name==='Adarkar Valkyrie'),JSON.stringify(compatibility.coverage));
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const s=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state;
function submit(p,a){let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));}
const seed=199;
e.initialize_game({player:d[0],opponent:d[1],ai_decks:d.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
const init=exact(),id=n=>Object.values(init.objects).find(o=>o.name===n)?.id;
const val=id('Adarkar Valkyrie'),opp=id('Rograkh, Son of Rohgahh'),own=id('Isamaru, Hound of Konda'); const killId=id('Ultimate Price');
console.log('initial',seed,init.players[0].hand.includes(val),init.players[2].hand.map(i=>init.objects[i].name));
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
const bounceIds=['Unsummon','Vapor Snag','Into the Roil','Blink of an Eye','Fading Hope','Snap','Boomerang','Withdraw','Wipe Away','Disperse'].map(id);
let activation=false,snapshot=null;
for(let i=0;i<1500;i++){
 const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;
 if(activation&&q.type==='TargetSelection'){
  const targets=legal.filter(a=>a.type==='ChooseTarget').map(a=>a.data.target?.Object).sort((a,b)=>a-b);
  assert.deepEqual(targets,[own,opp].sort((a,b)=>a-b),'other creatures only; never source');
  snapshot=e.export_game_state_json();console.log('activation target choice',i,targets,'P3 hand',exact().players[3].hand.map(i=>exact().objects[i].name));break;
 }
 let a;
 if(q.type==='Priority'){
  if(g.active_player===p){
   a=legal.find(a=>a.type==='PlayLand');
   if(!a&&p===0)a=legal.find(a=>a.type==='CastSpell'&&[val,own].includes(a.data.object_id));
   if(!a&&p===1)a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===opp);
  }
  if(!a&&p===0&&!activation&&g.objects[val]?.zone==='Battlefield'&&g.objects[opp]?.zone==='Battlefield'&&g.objects[own]?.zone==='Battlefield'&&g.active_player===0&&g.phase==='PreCombatMain'){
   a=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===val);if(a)activation=true;
  }
  a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else a=legal.find(a=>['ChooseManaColor','ChooseTarget','OrderTriggers','SelectCards','ChooseOption'].includes(a.type))??legal[0];
 assert(a,JSON.stringify(q));submit(p,a);
}
assert(snapshot,'fixture reached target selection');
for(const branch of ['opponent','own','wrong','expired','bounce']){
 e.restore_game_state(snapshot);e.resume_restored_game_state();
 const select=branch==='own'?own:opp;
 const victim=branch==='own'||branch==='wrong'?own:opp;
 const startingTurn=exact().turn_number;
 let selected=false,resolved=false,cast=false,done=false,usedSpell=null;
 for(let i=0;i<400;i++){
  const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;
  if(selected&&q.type==='Priority'&&g.stack.length===0&&!resolved){
   const watcher=exact().delayed_triggers.find(x=>x.ability?.source_id===val);assert(watcher);
   assert.deepEqual(watcher.ability.targets,[{Object:select}]);resolved=true;
  }
  if(cast&&q.type==='Priority'&&g.stack.length===0){
   const state=exact(),v=state.objects[victim];const expZone=branch==='bounce'?'Hand':branch==='expired'||branch==='wrong'?'Graveyard':'Battlefield';
   if(branch==='bounce')assert(['Hand','Command'].includes(v.zone),JSON.stringify({branch,i,zone:v.zone}));else assert.equal(v.zone,expZone,JSON.stringify({branch,i,zone:v.zone}));
   if(branch==='opponent'||branch==='own'){assert.equal(v.controller,0);assert.equal(v.owner,branch==='own'?0:1);}
   if(branch==='wrong')assert.equal(state.objects[select].zone,'Battlefield');
   console.log(JSON.stringify({branch,actions:i,selected:select,victim,zone:v.zone,controller:v.controller,owner:v.owner,spell:state.objects[usedSpell].name}));done=true;break;
  }
  let a;
  if(q.type==='Priority'){
   if(resolved&&!cast&&(branch==='expired'?g.turn_number>startingTurn:true)&&p===(branch==='bounce'?3:2)){
    a=legal.find(a=>a.type==='CastSpell'&&(branch==='bounce'?bounceIds.includes(a.data.object_id):a.data.object_id===killId));
    if(a){cast=true;usedSpell=a.data.object_id;}
   }
   a??=legal.find(a=>a.type==='PassPriority');
  }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
  else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
  else if(q.type==='TargetSelection'&&!selected){
   a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===select);selected=true;
  }else if(q.type==='TargetSelection'&&cast){a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===victim);}
  else if(q.type==='CommanderZoneChoice'){a=legal.find(a=>a.type==='DecideOptionalEffect'&&a.data.accept===false);}
  else a=legal.find(a=>a.type==='DecideOptionalCost'&&a.data.index===0)??legal.find(a=>a.type==='DecideOptionalEffect'&&a.data.accept===false)??legal[0];
  assert(a,JSON.stringify({branch,q,legal}));submit(p,a);
 }
 assert(done,branch);
}
