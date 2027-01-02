import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import fs from 'node:fs';
const [js,wasm,dbPath,mode='correct']=process.argv.slice(2);
const e=await import(pathToFileURL(resolve(js)).href);
e.initSync({module:fs.readFileSync(wasm)});
assert(e.load_card_database(fs.readFileSync(dbPath))>36000);
const cfg={...e.getFormatRegistry().find(x=>x.format==='Commander').default_config,allow_debug_actions:true};
const ds=[['Fynn, the Fangbearer','Forest'],['Ayara, First of Locthwain','Swamp'],['Isamaru, Hound of Konda','Plains'],['Rograkh, Son of Rohgahh','Mountain']].map(([c,l])=>({commander:[c],main_deck:Array(99).fill(l),sideboard:[]}));
const c=e.evaluate_deck_compatibility_js({commander:ds[0].commander,main_deck:['Hungry Lynx',...Array(98).fill('Forest')],sideboard:[],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert.equal(c.coverage.unsupported_cards.some(x=>x.name==='Hungry Lynx'),mode==='baseline');
const g=()=>JSON.parse(e.export_game_state_json()).state, act=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,r}));};
const debug=(type,data)=>act(0,{type:'Debug',data:{type,data}});
const legal=p=>e.get_legal_actions_for_viewer_js(p).actions;
function create(name,owner,zone='Battlefield'){const prev=new Set(Object.keys(g().objects));debug('CreateCard',{card_name:name,owner,zone,run_etb:false,nonlegendary:false,creation_kind:'Card',count:1});return Object.values(g().objects).find(o=>!prev.has(String(o.id))).id}
function setup(){e.clear_game_state();e.initialize_game({player:ds[0],opponent:ds[1],ai_decks:ds.slice(2)},123,cfg,{match_type:'Bo1'},4,0);
for(let p=0;p<4;p++)act(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
const lynx=create('Hungry Lynx',0),cat=create('Savannah Lions',0),core=create('Firdoch Core',0),otherCat=create('Savannah Lions',1),noncat=create('Grizzly Bears',0),rat=create('Rat Colony',1);
return {lynx,cat,core,otherCat,noncat,rat};}
const prot=o=>o.keywords.some(k=>k?.Protection?.CardType?.toLowerCase()==='rats');
const counter=o=>o.counters?.P1P1??0;
let ids=setup(),s=g();for(const id of [ids.lynx,ids.cat])assert(prot(s.objects[id]),s.objects[id].name);
for(const id of [ids.otherCat,ids.noncat,ids.rat])assert(!prot(s.objects[id]),s.objects[id].name);
assert(s.objects[ids.core].card_types.subtypes.includes('Cat'));assert(!s.objects[ids.core].card_types.core_types.includes('Creature'));
assert.equal(prot(s.objects[ids.core]),mode!=='baseline');
console.log('LYNX_PROTECTION',JSON.stringify(Object.fromEntries(Object.entries(ids).map(([name,id])=>[name,{protection:prot(s.objects[id]),types:s.objects[id].card_types.core_types}]))));
if(mode==='baseline'){console.log('RED: noncreature Cat lacks protection from Rats');process.exit(0);}
function pass(){const q=g().waiting_for;assert.equal(q.type,'Priority',JSON.stringify(q));act(q.data.player,{type:'PassPriority'});}
function until(check, choose, limit=100){for(let n=0;n<limit;n++){const state=g();if(check(state))return state;const q=state.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;const a=choose?.(state,q,p,legal(p))??(q.type==='Priority'?{type:'PassPriority'}:null);assert(a,JSON.stringify({q,p}));act(p,a);}assert.fail('did not reach expected prompt');}
const ownerRat=(name,player)=>Object.values(g().objects).filter(o=>o.name===name&&o.owner===player&&o.zone==='Battlefield');
// End-step trigger: opponent of controller's choice creates (and owns) a deathtouch Rat.
debug('SetPhase',{phase:'PostCombatMain',active_player:0});
for(let i=0;i<4;i++)pass();
let q=g().waiting_for;assert.equal(q.type,'TriggerTargetSelection');const saved=e.export_game_state_json();e.restore_game_state(saved);e.resume_restored_game_state();assert.deepEqual(g().waiting_for,q);console.log('LYNX_END_PROMPT',JSON.stringify(q));
let picked=false;
let end=until(x=>ownerRat('Rat',2).length===1,(x,q,p,l)=>{
 if(q.type==='TriggerTargetSelection'){const a=l.find(a=>a.type==='ChooseTarget'&&a.data.target?.Player===2);assert(a,JSON.stringify({q,l}));picked=true;return a;}
 if(q.type==='OrderTriggers')return l[0];
});
assert(picked);const token=ownerRat('Rat',2)[0];assert.equal(token.controller,2);assert.equal(token.owner,2);assert.equal(token.power,1);assert.equal(token.toughness,1);assert(token.keywords.includes('Deathtouch'));assert.equal(ownerRat('Rat',0).length,0);console.log('LYNX_PASS end-step owner and target');
// Actual combat: a Rat may attack a protected Cat's controller, but cannot
// deal damage to it; the Cat's lethal damage triggers one counter per Rat.
ids=setup();debug('SetSummoningSickness',{object_id:ids.rat,sick:false});debug('SetPhase',{phase:'PreCombatMain',active_player:1});
let attacked=false,blocked=false;
end=until(x=>attacked&&blocked&&x.objects[ids.rat].zone==='Graveyard'&&counter(x.objects[ids.cat])===1&&x.stack.length===0,(x,q,p,l)=>{
 if(q.type==='DeclareAttackers'){assert.equal(p,1);assert(q.data.valid_attacker_ids.includes(ids.rat));attacked=true;return {type:'DeclareAttackers',data:{attacks:[[ids.rat,{type:'Player',data:0}]]}};}
 if(q.type==='DeclareBlockers'){if(p===0){assert(q.data.valid_block_targets[ids.cat]?.includes(ids.rat));blocked=true;return {type:'DeclareBlockers',data:{assignments:[[ids.cat,ids.rat]]}};}return {type:'DeclareBlockers',data:{assignments:[]}};}
 if(q.type==='OrderTriggers')return l[0];
});
assert.equal(end.objects[ids.cat].zone,'Battlefield');assert.equal(end.objects[ids.lynx].zone,'Battlefield');assert.equal(end.objects[ids.cat].damage_marked,0);
for(const id of [ids.lynx,ids.cat,ids.core])assert.equal(counter(end.objects[id]),1,end.objects[id].name);
for(const id of [ids.otherCat,ids.noncat])assert.equal(counter(end.objects[id]),0,end.objects[id].name);
console.log('LYNX_PASS rat combat protection and all controlled cats receive counter');
// A Rat can't block a protected Cat. Opponent's non-Rat still may block.
ids=setup();debug('SetSummoningSickness',{object_id:ids.cat,sick:false});debug('SetPhase',{phase:'PreCombatMain',active_player:0});
attacked=false;
end=until(x=>attacked&&x.waiting_for.type==='DeclareBlockers'&&x.waiting_for.data.player===1,(x,q,p,l)=>{
 if(q.type==='DeclareAttackers'){assert.equal(p,0);attacked=true;return {type:'DeclareAttackers',data:{attacks:[[ids.cat,{type:'Player',data:1}]]}};}
 if(q.type==='DeclareBlockers')return {type:'DeclareBlockers',data:{assignments:[]}};
});
assert(!(end.waiting_for.data.valid_block_targets[ids.rat]??[]).includes(ids.cat));
assert(end.waiting_for.data.valid_block_targets[ids.otherCat]?.includes(ids.cat));
console.log('LYNX_PASS protected Cats cannot be blocked by Rats');
// Changeling makes the kindred spell a Rat on the stack, so Cat targets are
// illegal even though the spell is not a creature spell.
ids=setup();const swap=create('Crib Swap',2,'Hand');for(let i=0;i<3;i++)create('Plains',2);
debug('SetPhase',{phase:'PreCombatMain',active_player:2});
const swapCast=legal(2).find(a=>a.type==='CastSpell'&&a.data.object_id===swap);assert(swapCast);act(2,swapCast);
q=g().waiting_for;assert.equal(q.type,'TargetSelection',JSON.stringify(q));
const targetIds=legal(2).filter(a=>a.type==='ChooseTarget').map(a=>a.data.target?.Object);
for(const id of [ids.lynx,ids.cat])assert(!targetIds.includes(id),'Rat spell cannot target protected Cat');
for(const id of [ids.noncat,ids.otherCat])assert(targetIds.includes(id),'unprotected creature remains legal');
act(2,{type:'ChooseTarget',data:{target:{Object:ids.noncat}}});
end=until(x=>x.objects[ids.noncat].zone==='Exile'&&x.stack.length===0);
assert.equal(end.objects[ids.cat].zone,'Battlefield');
console.log('LYNX_PASS protection rejects targeting by kindred Changeling Rat spell');
