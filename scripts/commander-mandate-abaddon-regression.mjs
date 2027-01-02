import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';import fs from 'node:fs';
const [js,wasm,dbPath,mode='correct']=process.argv.slice(2);
const e=await import(pathToFileURL(resolve(js)).href);e.initSync({module:fs.readFileSync(wasm)});assert(e.load_card_database(fs.readFileSync(dbPath))>36000);
const cfg={...e.getFormatRegistry().find(x=>x.format==='Commander').default_config,allow_debug_actions:true};
const ds=[['Ayara, First of Locthwain','Swamp'],['Rograkh, Son of Rohgahh','Mountain'],['Isamaru, Hound of Konda','Plains'],['Fynn, the Fangbearer','Forest']].map(([c,l])=>({commander:[c],main_deck:Array(99).fill(l),sideboard:[]}));
const c=e.evaluate_deck_compatibility_js({commander:ds[0].commander,main_deck:['Mandate of Abaddon',...Array(98).fill('Swamp')],sideboard:[],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert.equal(c.coverage.unsupported_cards.some(x=>x.name==='Mandate of Abaddon'),mode==='baseline');
const g=()=>JSON.parse(e.export_game_state_json()).state,act=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,r}));};const debug=(type,data)=>act(0,{type:'Debug',data:{type,data}});const legal=p=>e.get_legal_actions_for_viewer_js(p).actions;
function create(name,owner=0,zone='Battlefield'){const prev=new Set(Object.keys(g().objects));debug('CreateCard',{card_name:name,owner,zone,run_etb:false,nonlegendary:false,creation_kind:'Card',count:1});return Object.values(g().objects).find(o=>!prev.has(String(o.id))).id}
function setup(targetName='Centaur Courser'){
 e.clear_game_state();e.initialize_game({player:ds[0],opponent:ds[1],ai_decks:ds.slice(2)},123,cfg,{match_type:'Bo1'},4,0);
 for(let p=0;p<4;p++)act(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
 const target=create(targetName), ownSmall=create('Grizzly Bears'), enemySmall=create('Savannah Lions',1), enemyEqual=create('Centaur Courser',2), enemyLarge=create('Hill Giant',3), huge=create('Craw Wurm',3);
 const spell=create('Mandate of Abaddon',0,'Hand'),bolt=create('Lightning Bolt',1,'Hand'),growth=create('Giant Growth',0,'Hand');
 for(let i=0;i<4;i++)create('Swamp');create('Mountain',1);create('Forest',0);debug('SetPhase',{phase:'PreCombatMain',active_player:0});
 return {target,ownSmall,enemySmall,enemyEqual,enemyLarge,huge,spell,bolt,growth};
}
function pass(){const q=g().waiting_for;assert.equal(q.type,'Priority',JSON.stringify(q));act(q.data.player,{type:'PassPriority'});}
function castSpell(player,spell,target){const a=legal(player).find(a=>a.type==='CastSpell'&&a.data.object_id===spell);assert(a);act(player,a);let q=g().waiting_for;if(q.type==='TargetSelection'){const a=legal(player).find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===target);assert(a,JSON.stringify(q));act(player,a);}return g();}
function resolveAll(){for(let i=0;i<40;i++){const s=g();if(!s.stack.length&&s.waiting_for.type==='Priority')return s;assert.equal(s.waiting_for.type,'Priority',JSON.stringify(s.waiting_for));pass();}assert.fail('stack never cleared');}
let ids=setup();console.log('before',JSON.stringify(Object.fromEntries(Object.entries(ids).map(([key,id])=>[key,[g().objects[id].name,g().objects[id].power,g().objects[id].zone]]))));
const a=legal(0).find(a=>a.type==='CastSpell'&&a.data.object_id===ids.spell);assert(a);act(0,a);let q=g().waiting_for;assert.equal(q.type,'TargetSelection');let targets=legal(0).filter(x=>x.type==='ChooseTarget').map(x=>x.data.target?.Object);assert(targets.includes(ids.target)&&targets.includes(ids.ownSmall)&&!targets.includes(ids.enemySmall));act(0,{type:'ChooseTarget',data:{target:{Object:ids.target}}});
assert.equal(g().stack[0].source_id,ids.spell);let end=resolveAll();
let observed=Object.fromEntries(Object.entries(ids).map(([k,id])=>[k,end.objects[id].zone]));console.log('MANDATE_NORMAL',JSON.stringify(observed));
if(mode==='baseline'){assert.notEqual(end.objects[ids.ownSmall].zone,'Graveyard','unexpected baseline correct');console.log('RED: normal target cannot set destruction threshold');process.exit(0);}
assert.equal(end.objects[ids.ownSmall].zone,'Graveyard');assert.equal(end.objects[ids.enemySmall].zone,'Graveyard');for(const id of [ids.target,ids.enemyEqual,ids.enemyLarge,ids.huge])assert.equal(end.objects[id].zone,'Battlefield');console.log('MANDATE_PASS strict threshold all players');
// The threshold is current at resolution, not snapshotted on announcement.
ids=setup();castSpell(0,ids.spell,ids.target);
while(g().waiting_for.data.player!==0)pass();
castSpell(0,ids.growth,ids.target);
for(let i=0;i<10&&g().stack.length>1;i++)pass();
assert.equal(g().objects[ids.target].power,6);
const saved=e.export_game_state_json();e.restore_game_state(saved);e.resume_restored_game_state();
end=resolveAll();for(const id of [ids.ownSmall,ids.enemySmall,ids.enemyEqual,ids.enemyLarge])assert.equal(end.objects[id].zone,'Graveyard');
for(const id of [ids.target,ids.huge])assert.equal(end.objects[id].zone,'Battlefield');
console.log('MANDATE_PASS response pump and save restore');
// Failure to retain the single legal target causes the whole spell to fizzle.
ids=setup();castSpell(0,ids.spell,ids.target);
while(g().waiting_for.data.player!==1)pass();
castSpell(1,ids.bolt,ids.target);
end=resolveAll();assert.equal(end.objects[ids.target].zone,'Graveyard');
for(const id of [ids.ownSmall,ids.enemySmall,ids.enemyEqual,ids.enemyLarge,ids.huge])assert.equal(end.objects[id].zone,'Battlefield');
console.log('MANDATE_PASS illegal target fizzle');
// Power is signed; zero does not destroy other zero-power creatures.
ids=setup('Wall of Omens');const negative=create('Char-Rumbler',2);const zero=create('Wall of Omens',1);
assert.equal(g().objects[negative].power,-1);assert.equal(g().objects[ids.target].power,0);
castSpell(0,ids.spell,ids.target);end=resolveAll();assert.equal(end.objects[negative].zone,'Graveyard');for(const id of [ids.target,zero,ids.ownSmall,ids.enemySmall])assert.equal(end.objects[id].zone,'Battlefield');
console.log('MANDATE_PASS strict signed zero threshold');
