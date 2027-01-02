/** Exercise the exact packaged engine's viewer-projected legal land actions and confirmation metadata. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
// Exercise the actual shipped hand/board decision functions, replacing only the
// Zustand preference read with its production default in this Node fixture.
const helperPath=process.env.COMMANDER_CLIENT_HELPER_PATH??new URL('../client/src/viewmodel/cardActionChoice.ts',import.meta.url);
const helperSource=await readFile(helperPath,'utf8');
const prefImport='import { usePreferencesStore } from "../stores/preferencesStore.ts";';
assert(helperSource.includes(prefImport));
const helperModule=stripTypeScriptTypes(helperSource.replace(prefImport,'const usePreferencesStore={getState:()=>({confirmActivations:false})};'));
const {resolveSingleActionDispatch,resolveObjectActivation}=await import('data:text/javascript;base64,'+Buffer.from(helperModule).toString('base64'));
const [js,wasm,data,mode,savePath]=process.argv.slice(2);assert(js&&wasm&&data);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(data))>36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const landNames=mode==='--baseline-save'?['Terramorphic Expanse']:['Terramorphic Expanse','Evolving Wilds','Forgotten Cave','Tranquil Thicket','Sheltered Thicket'];
const mk=(commander,land='Forest')=>({commander:[commander],main_deck:[land,...Array(98).fill(land==='Forgotten Cave'?'Mountain':'Forest')],sideboard:[]});
const state=()=>e.get_game_state().state, view=()=>e.get_filtered_game_state(0).state;
const legal=p=>e.get_legal_actions_for_viewer_js(p).actions;
const submit=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,r}));};
const source=a=>a.data?.object_id??a.data?.source_id;
function begin(name){const decks=[mk('Bello, Bard of the Brambles',name),mk('Fynn, the Fangbearer'),mk('Azusa, Lost but Seeking'),mk('Toski, Bearer of Secrets')];let found=false;for(let seed=1;seed<=200;seed++){e.clear_game_state();const init=e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);assert(!init.error,JSON.stringify(init));let g=state();if(g.players[0].hand.some(id=>g.objects[id].name===name)){found=true;break;}}assert(found);for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});}
function pass(p,q,acts,g,protectedId){if(q.type==='DeclareAttackers')return{type:'DeclareAttackers',data:{attacks:[]}};if(q.type==='DeclareBlockers')return{type:'DeclareBlockers',data:{assignments:[]}};if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')return{type:'SelectCards',data:{cards:(q.data.cards??g.players[p].hand).filter(x=>x!==protectedId).slice(0,q.data.count??g.players[p].hand.length-7)}};return acts.find(a=>a.type==='PassPriority')??acts[0];}
for(const name of landNames){begin(name);let basicPlayed=0,landPlayed=false,wrongPhase=false,spentDrop=false,legalChoice=false,done=false;const cycling=!['Terramorphic Expanse','Evolving Wilds'].includes(name);let cardId;
 for(let n=0;n<500;n++){let g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,acts=legal(p),a;cardId??=g.players[0].hand.find(id=>g.objects[id].name===name);assert(cardId);const matches=acts.filter(a=>source(a)===cardId),obj=view().objects[cardId],play=matches.find(a=>a.type==='PlayLand'),act=matches.find(a=>a.type==='ActivateAbility');
  if(landPlayed){assert.equal(obj.zone,'Battlefield','play must leave land on battlefield');if(!cycling&&p===0&&q.type==='Priority'){assert(act,'optional fetch action remains available on battlefield');assert.equal(obj.abilities[act.data.ability_index].consumes_source,mode?.startsWith('--baseline')?undefined:true,'self-sacrifice must request explicit confirmation');assert.equal(resolveObjectActivation([act],obj,{activatableObjectIds:new Set([cardId]),manaTappableObjectIds:new Set()},cardId).kind,mode?.startsWith('--baseline')?'dispatch':'choose');}assert(wrongPhase&&spentDrop);if(cycling)assert(legalChoice,'cycling action explicitly consuming source');console.log({name,actions:n,zone:obj.zone,wrongPhase,spentDrop,legalChoice,battlefieldOptional:!!act});if(mode==='--baseline-save'){assert(savePath);await writeFile(savePath,e.export_game_state_json());}done=true;break;}
  if(p===0&&q.type==='Priority'){const mana=acts.find(x=>x.type==='TapLandForMana');if(mana)assert.equal(resolveSingleActionDispatch([mana],{}),mana);if(!['PreCombatMain','PostCombatMain'].includes(g.phase)){assert(!play);wrongPhase=true;}if(basicPlayed&&g.turn_number===1){assert(!play);spentDrop=true;}if(cycling&&act){assert.equal(obj.abilities[act.data.ability_index].consumes_source,true);assert.equal(resolveSingleActionDispatch([act],obj),null);if(play)assert.equal(resolveSingleActionDispatch([play,act],obj),null);legalChoice=true;}if(play&&!act)assert.equal(resolveSingleActionDispatch([play],obj),play);if(play){if(basicPlayed<(name==='Sheltered Thicket'?2:1)){a=acts.find(a=>a.type==='PlayLand'&&g.objects[source(a)].name!==name);assert(a);basicPlayed++;}else{assert(g.turn_number>1);if(!cycling)assert(!act,'fetch action must not be legal from hand');a=play;landPlayed=true;}}}
  a??=pass(p,q,acts,g,cardId);assert(a,JSON.stringify(q));submit(p,a);
 }assert(done,name);
}
if(mode==='--baseline-save'){e.clear_game_state();process.exit(0);}
if(mode==='--restore-old'){assert(savePath);const saved=await readFile(savePath,'utf8');const before=JSON.parse(saved).state;e.clear_game_state();e.restore_game_state(saved);e.resume_restored_game_state();const g=view();assert.equal(g.turn_number,before.turn_number);assert.equal(g.active_player,before.active_player);assert.equal(g.phase,before.phase);const old=Object.values(before.objects).find(o=>o.name==='Terramorphic Expanse'&&o.zone==='Battlefield');assert(old);assert(!old.abilities.some(a=>a.consumes_source));const obj=g.objects[old.id],action=legal(0).find(a=>a.type==='ActivateAbility'&&source(a)===old.id);assert(action);assert.equal(obj.zone,old.zone);assert.equal(obj.incarnation,old.incarnation);assert.equal(obj.abilities[action.data.ability_index].consumes_source,true,'restored old save derives new metadata');assert.equal(resolveObjectActivation([action],obj,{activatableObjectIds:new Set([obj.id]),manaTappableObjectIds:new Set()},obj.id).kind,'choose');console.log('Old deployed fetch land save restored; same permanent and legal action, new confirmation metadata');e.clear_game_state();}
// Mandatory enters-the-battlefield sacrifice is still mandatory: Riveteers Overlook.
begin('Riveteers Overlook');let entry,done=false;for(let n=0;n<250;n++){let g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,acts=legal(p),a;entry??=g.players[0].hand.find(id=>g.objects[id].name==='Riveteers Overlook');assert(entry);const obj=view().objects[entry];if(obj.zone==='Graveyard'){done=true;console.log('Riveteers Overlook mandatory ETB sacrifice completed, no activation was submitted');break;}assert(!acts.some(x=>x.type==='DecideOptionalEffect'&&p===0),'mandatory ETB cannot become optional');if(p===0&&obj.zone==='Hand')a=acts.find(x=>x.type==='PlayLand'&&source(x)===entry);a??=pass(p,q,acts,g,entry);assert(a,JSON.stringify(q));assert(!(a.type==='ActivateAbility'&&source(a)===entry));submit(p,a);}assert(done,'mandatory ETB sacrifice must complete');
e.clear_game_state();
