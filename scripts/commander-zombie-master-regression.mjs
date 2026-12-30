import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';import {readFile} from 'node:fs/promises';
const [js,wasm,db,mode='verified']=process.argv.slice(2);const e=await import(pathToFileURL(resolve(js)));await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>(process.env.COMMANDER_DEV_FILTERED_DB==='1'?5:36000));
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;

const decks=[
 {commander:['Josu Vess, Lich Knight'],main_deck:['Zombie Master','Walking Corpse',...Array(97).fill('Swamp')],sideboard:[]},
 {commander:['Tormod, the Desecrator'],main_deck:['Firdoch Core',...Array(98).fill('Swamp')],sideboard:[]},
 {commander:['Zurgo Bellstriker'],main_deck:['Shatter',...Array(98).fill('Mountain')],sideboard:[]},
 {commander:['Isamaru, Hound of Konda'],main_deck:['Disenchant',...Array(98).fill('Plains')],sideboard:[]}
];
for(const d of decks){const c=e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(c.selected_format_compatible,JSON.stringify(c));if(d===decks[0])assert.equal(c.coverage.unsupported_cards.some(x=>x.name==='Zombie Master'),mode==='baseline');}
const state=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state,submit=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));};e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,cfg,{match_type:'Bo1'},4,0);const begin=exact(),id=n=>Object.values(begin.objects).find(o=>o.name===n).id;const master=id('Zombie Master'),core=id('Firdoch Core'),own=id('Josu Vess, Lich Knight'),opp=id('Tormod, the Desecrator'),non=id('Isamaru, Hound of Konda'),shatter=id('Shatter'),dis=id('Disenchant');console.log('opening',begin.players.map(p=>p.hand.map(i=>begin.objects[i].name)));for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
function common(g,q,p,legal){if(q.type==='DeclareAttackers')return {type:'DeclareAttackers',data:{attacks:[]}};if(q.type==='DeclareBlockers')return {type:'DeclareBlockers',data:{assignments:[]}};if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')return {type:'SelectCards',data:{cards:q.data.cards.filter(i=>![master,core,shatter,dis].includes(i)).slice(0,q.data.count)}};return legal[0];}
const act=(legal,oid)=>legal.filter(a=>a.type==='ActivateAbility'&&a.data.source_id===oid);let save;
for(let n=0;n<2500;n++){
 const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
 if(n%150===0)console.log('setup',n,g.turn_number,[master,core,own,opp,non,shatter,dis].map(i=>g.objects[i].zone));
 if(q.type==='Priority'){
  if(p===1&&[master,core,own,opp,non].every(i=>g.objects[i].zone==='Battlefield')&&g.objects[dis].zone==='Hand'&&g.active_player===1&&g.battlefield.filter(i=>g.objects[i].controller===1&&!g.objects[i].tapped&&g.objects[i].card_types.core_types.includes('Land')).length>=4){
   console.log('READY',n,g.turn_number,act(legal,core));save=e.export_game_state_json();break;
  }
  a=legal.find(a=>a.type==='PlayLand');
  a??=legal.find(a=>a.type==='CastSpell'&&[master,core,own,opp,non].includes(a.data.object_id));
  a??=legal.find(a=>a.type==='PassPriority');
 }else a=common(g,q,p,legal);
 assert(a,JSON.stringify({q,p,legal}));submit(p,a);
}assert(save);

const regenIndex=o=>o.abilities.findIndex(a=>a.effect?.type==='Regenerate');
const hasWalk=o=>o.keywords.some(k=>k?.Landwalk==='Swamp');
let first=state();
for(const i of [own,opp]){assert(regenIndex(first.objects[i])>=0);assert(hasWalk(first.objects[i]));}
for(const i of [master,non]){assert.equal(regenIndex(first.objects[i]),-1);assert(!hasWalk(first.objects[i]));}
assert(first.objects[core].card_types.subtypes.includes('Zombie'));assert(!first.objects[core].card_types.core_types.includes('Creature'));assert(!hasWalk(first.objects[core]));
assert.equal(regenIndex(first.objects[core])>=0,mode!=='baseline');
if(mode==='baseline'){console.log('RED: noncreature Changeling Zombie lacks granted regeneration');process.exit(0);}
const shieldCount=o=>(o.replacement_definitions??[]).filter(r=>r.shield_kind==='Regeneration'&&!r.is_consumed).length;
for(const shield of [true,false]){
 e.restore_game_state(save);e.resume_restored_game_state();let activated=false,cast=false,targeted=false,done=false;
 for(let n=0;n<150;n++){
  const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
  if(cast&&g.objects[dis].zone==='Graveyard'&&q.type==='Priority'&&g.stack.length===0){
   const end=exact();assert.equal(end.objects[core].zone,shield?'Battlefield':'Graveyard');assert.equal(end.objects[master].zone,'Battlefield');assert.equal(end.objects[own].zone,'Battlefield');assert.equal(end.objects[opp].zone,'Battlefield');if(shield){assert(end.objects[core].tapped);assert.equal(shieldCount(end.objects[core]),0);}console.log(JSON.stringify({shield,core:end.objects[core].zone,tapped:end.objects[core].tapped,master:end.objects[master].zone,n}));done=true;break;
  }
  if(q.type==='Priority'){
   if(shield&&!activated&&p===1){a=act(legal,core).find(a=>a.data.ability_index===regenIndex(g.objects[core]));assert(a,JSON.stringify({q,legal,regen:regenIndex(g.objects[core])}));activated=true;}
   if(!a&&!cast&&p===3&&g.stack.length===0&&(!shield||activated)){
    if(shield){const x=exact();console.log('shields',JSON.stringify(x.objects[core].replacement_definitions),JSON.stringify(x.objects[master].replacement_definitions));assert.equal(shieldCount(x.objects[core]),1);assert.equal(shieldCount(x.objects[master]),0);}
    a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===dis);if(a){cast=true;assert.deepEqual(g.battlefield.filter(id=>g.objects[id].card_types.core_types.some(t=>['Artifact','Enchantment'].includes(t))),[core]);}
   }
   a??=legal.find(a=>a.type==='PassPriority');
  }else if(q.type==='TargetSelection'&&p===3&&cast&&!targeted){a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===core);assert(a,JSON.stringify({q,legal}));targeted=true;}
  else a=common(g,q,p,legal);
  assert(a,JSON.stringify({q,p,legal}));submit(p,a);
 }assert(done);
}
// Actual block legality distinguishes Swamp vs non-Swamp defender.
for(const defending of [0,3]){
 e.restore_game_state(save);e.resume_restored_game_state();let attacked=false,observed=false;
 const defender=defending===0?own:non;
 for(let n=0;n<100;n++){
  const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
  if(attacked&&defending===0&&g.players[0].life<first.players[0].life){assert.equal(first.players[0].life-g.players[0].life,g.objects[opp].power);console.log(JSON.stringify({swampwalk:true,defending,able:false,autoSkipped:true}));observed=true;break;}
  if(q.type==='Priority')a=legal.find(a=>a.type==='PassPriority');
  else if(q.type==='DeclareAttackers'&&p===1&&!attacked){assert(q.data.valid_attacker_ids.includes(opp));a={type:'DeclareAttackers',data:{attacks:[[opp,{type:'Player',data:defending}]]}};attacked=true;}
  else if(q.type==='DeclareBlockers'&&p===defending&&attacked){const able=(q.data.valid_block_targets?.[defender]??[]).includes(opp);assert.equal(able,defending===3);console.log(JSON.stringify({swampwalk:true,defending,able}));observed=true;break;}
  else a=common(g,q,p,legal);
  assert(a,JSON.stringify({q,p,legal}));submit(p,a);
 }assert(observed);
}
