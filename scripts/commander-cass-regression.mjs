/** Success regression for candidate/new packaged Commander engine: four legal decks, actual other-creature dies with equipped Bonesplitter and no attached Aura. This script has NOT yet been run on repaired packaged WASM. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [modulePath, wasmPath, dataPath]=process.argv.slice(2);
assert(modulePath && wasmPath && dataPath);
const e=await import(pathToFileURL(resolve(modulePath)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasmPath))});
assert(e.load_card_database(await readFile(dataPath)) > 36_000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const cards=['Memnite','Bonesplitter','Lightning Bolt','Ornithopter','Sol Ring','Arcane Signet','Pacifism','Cartouche of Solidarity',"Sentinel's Eyes"];
const deck=(commander,land,cards=[])=>({commander:[commander],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const decks=[{commander:['Cass, Hand of Vengeance'],main_deck:[...cards,...Array(45).fill('Plains'),...Array(45).fill('Mountain')],sideboard:[]},deck('Isamaru, Hound of Konda','Plains'),deck('Zurgo Bellstriker','Mountain'),deck('Skrelv, Defector Mite','Plains')];
for(const d of decks)assert.equal(e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false}).selected_format_compatible,true);
const exact=()=>JSON.parse(e.export_game_state_json()).state,s=()=>e.get_game_state().state;
const init=seed=>{e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0)};
const seed=103; init(seed);
const initial=exact(),id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
const cass=id('Cass, Hand of Vengeance'),dead=id('Memnite'),equip=id('Bonesplitter'),bolt=id('Lightning Bolt'),decoy=id('Isamaru, Hound of Konda');
const submit=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,r:r.status}));};
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
console.log({cass,dead,equip,bolt});
let stage='',deathCast=false,triggerReached=false,equipChoice=false,actions=0;
let beforeDeath;
for(;actions<2800;actions++){
 const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
 if(deathCast&&g.objects[dead]?.zone==='Graveyard'&&q.type==='Priority'&&g.stack.length===0)break;
 const legal=e.get_legal_actions_for_viewer_js(actor).actions;
 let a;
 if(q.type==='Priority'){
   a=legal.find(a=>a.type==='PlayLand');
   // Resolve an actual second legal creature host, not just the surviving Cass.
   if(!a&&actor===1&&!deathCast&&g.objects[decoy]?.zone==='Command')a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===decoy);
   if(!a&&actor===0&&!deathCast){
     if(g.objects[cass]?.zone==='Battlefield'&&g.objects[dead]?.zone==='Battlefield'&&g.objects[equip]?.attached_to?.data===dead&&g.objects[decoy]?.zone==='Battlefield'){
       a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===bolt);
       if(a){stage='bolt';deathCast=true;beforeDeath=exact();assert.equal(beforeDeath.objects[equip].attached_to.data,dead);assert.equal(beforeDeath.objects[cass].zone,'Battlefield');assert.equal(beforeDeath.objects[decoy].zone,'Battlefield');}
     }
     if(!a&&g.objects[dead]?.zone==='Battlefield'&&g.objects[equip]?.zone==='Battlefield'&&!g.objects[equip]?.attached_to){a=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===equip);if(a)stage='equip';}
     if(!a){a=legal.find(a=>a.type==='CastSpell'&&[cass,dead,equip].includes(a.data.object_id));if(a)stage='cast';}
   }
   a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(['TargetSelection','TriggerTargetSelection'].includes(q.type)){
   if(deathCast&&q.type==='TriggerTargetSelection'){assert(!triggerReached);assert.equal(q.data.target_slots.length,1);assert.equal(q.data.target_slots[0].optional,false);const targets=q.data.target_slots[0].legal_targets;assert(targets.some(t=>t.Object===cass)&&targets.some(t=>t.Object===decoy),JSON.stringify(targets));triggerReached=true;stage='cass';}
   const wanted=stage==='cass'?cass:dead;
   a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===wanted);
   console.log('target',stage,JSON.stringify(q).slice(0,350),JSON.stringify(a));
 }else if(q.type==='EffectZoneChoice'){
   console.log('equipment choice',JSON.stringify(q).slice(0,2000));assert(deathCast&&triggerReached&&!equipChoice,'only historical Equipment subset is selectable for actual no-Aura death');
   assert.deepEqual(q.data.cards,[equip]);
   equipChoice=true;
   a={type:'SelectCards',data:{cards:[equip]}};
 }
 else a=legal.find(a=>['SelectCards','ChooseTarget','ChooseReplacement','OrderTriggers','ChooseCommanderZone','ChooseManaColor'].includes(a.type))??legal[0];
 assert(a,JSON.stringify({q,legal}));submit(actor,a);
 if(actions%500===0) console.log('tick',actions,g.objects[cass]?.zone,g.objects[dead]?.zone,g.objects[equip]?.zone,g.objects[equip]?.attached_to);
}
const after=exact(); assert(deathCast && beforeDeath, 'actual equipped other creature was targeted by Bolt'); assert.equal(after.objects[dead].zone,'Graveyard'); assert.equal(after.objects[cass].zone,'Battlefield'); assert.equal(after.objects[decoy].zone,'Battlefield'); assert.equal(after.waiting_for.type,'Priority'); assert.equal(after.stack.length,0); assert.deepEqual(after.objects[equip].attached_to,{type:'Object',data:cass},'actual printed Equipment transferred to chosen Cass host'); assert(triggerReached&&equipChoice,'both actual target and independent Equipment selection must be reached'); console.log({actions,deathCast,triggerReached,cass:after.objects[cass].zone,dead:after.objects[dead].zone,equip:after.objects[equip].attached_to, waiting:after.waiting_for});
