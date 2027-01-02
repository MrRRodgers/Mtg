import fs from 'node:fs';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,dbPath,mode='correct',...cases]=process.argv.slice(2);
const e=await import(pathToFileURL(resolve(js)).href);
e.initSync({module:fs.readFileSync(wasm)});assert(e.load_card_database(fs.readFileSync(dbPath))>36000);
const cfg={...e.getFormatRegistry().find(x=>x.format==='Commander').default_config,allow_debug_actions:true};const ds=[['Valgavoth, Harrower of Souls','Mountain'],['Baral, Chief of Compliance','Island'],['Isamaru, Hound of Konda','Plains'],['Hope of Ghirapur','Wastes']].map(([c,l])=>({commander:[c],main_deck:Array(99).fill(l),sideboard:[]}));
const g=()=>JSON.parse(e.export_game_state_json()).state, legal=()=>e.get_legal_actions_for_viewer_js(0).actions;
function act(p,a){const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,r}));}
function debug(type,data){act(0,{type:'Debug',data:{type,data}})}
function create(name,zone='Battlefield'){const prev=new Set(Object.keys(g().objects));debug('CreateCard',{card_name:name,owner:0,zone,run_etb:false,nonlegendary:false,creation_kind:'Card',count:1});return Object.values(g().objects).find(o=>!prev.has(String(o.id))).id}
for(const test of cases.length?cases:['both','no-signet','no-rock','lands-only','manual','manual-confirm','floating','mayhem']){
 e.clear_game_state();
 e.initialize_game({player:ds[0],opponent:ds[1],ai_decks:ds.slice(2)},123,cfg,{match_type:'Bo1'},4,0);
 for(let p=0;p<4;p++)act(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
 const commander=Object.values(g().objects).find(o=>o.owner===0&&o.is_commander).id;
 const skip=test==='no-signet'?['Rakdos Signet']:test==='no-rock'?['Mind Stone']:test==='lands-only'?['Rakdos Signet','Mind Stone']:[];
 const names=['Mountain','Swamp','Swamp','Mind Stone','Temple of Malice','Rakdos Signet','Bastion of Remembrance','Gleeful Arsonist'].filter(n=>!skip.includes(n));
 const ids=names.map(name=>create(name));
 let spellId=commander;
 if(test==='mayhem'){debug('MoveToZone',{object_id:commander,to_zone:'Battlefield',simulate:true});spellId=create('Mayhem Devil','Hand');}
 debug('SetPhase',{phase:'PreCombatMain',active_player:0});
 const tap=id=>{
  const r=e.get_legal_actions_for_viewer_js(0);
  const a=[...r.actions,...(r.manaPaymentShortcutActions??[]),...(r.legalActionsByObject?.[id]??[])].find(a=>(a.type==='TapLandForMana'&&a.data.selection.source.object_id===id)||(a.type==='ActivateAbility'&&a.data.source_id===id));
  assert(a,'tap source '+id);act(0,a);
 };
 if(test==='floating') tap(ids[0]);
 const cast=legal().find(a=>a.type==='CastSpell'&&a.data.object_id===spellId);
 assert(cast);assert.equal(cast.data.payment_mode.type,'Auto');
 act(0,(test==='manual'||test==='manual-confirm')?{...cast,data:{...cast.data,payment_mode:{type:'Manual'}}}:cast);
 if(test==='manual'){
  assert.equal(g().waiting_for.type,'ManaPayment');
  assert.equal(g().players[0].mana_pool.mana.length,0);
  if(mode==='old'){assert(!legal().some(a=>a.type==='PassPriority'));assert.notEqual(e.submit_action(0,{type:'PassPriority'}).status,'applied');}
  for(const id of ids.slice(0,4))tap(id);
  assert(legal().some(a=>a.type==='PassPriority'));act(0,{type:'PassPriority'});
 }else if(test==='manual-confirm'){
  assert.equal(g().waiting_for.type,'ManaPayment');assert.equal(g().players[0].mana_pool.mana.length,0);
  assert(legal().some(a=>a.type==='PassPriority'),'empty pool can still auto-fund from available sources');act(0,{type:'PassPriority'});
 }else if(mode==='old'&&(test==='both'||test==='mayhem')){
  assert.equal(g().waiting_for.type,'ManaPayment');
  assert(!legal().some(a=>a.type==='PassPriority'));
  console.log('BASELINE_EMPTY_PAYMENT',test);continue;
 }
 const paid=g();console.log('VALGAVOTH_RESULT',test,paid.waiting_for.type,ids.map(id=>[paid.objects[id].name,paid.objects[id].tapped]));
 assert.equal(paid.waiting_for.type,'Priority');
 assert.equal(paid.stack.length,1);assert(paid.stack.some(s=>s.source_id===spellId));
 // The payer must have actually spent the locked cost, not just announced it.
 for(let n=0;n<8&&g().stack.length;n++)act(g().waiting_for.data.player,{type:'PassPriority'});
 assert.equal(g().objects[spellId].zone,'Battlefield');
 console.log('VALGAVOTH_PAYMENT_PASS',test);
}
