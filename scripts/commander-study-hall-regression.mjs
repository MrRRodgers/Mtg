/** Actual packaged four-player Commander regression (CR 106.6, 903.8).
 * Study Hall pays for exact partnered commander Kediss: scry 1 on first
 * command-zone cast, scry 2 on recast, scry 2 when casting from hand,
 * no trigger on noncommander. Partner Rograkh is cast legally beforehand.
 * --expect-missing is a diagnostic red run of the original production engine;
 * default mode requires coverage AND all exact scry prompts.
 * Usage: node scripts/commander-study-hall-regression.mjs JS WASM DB [--expect-missing] [seed]
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [js, wasm, db, mode, seedArg] = process.argv.slice(2);
assert(js&&wasm&&db);
const missing=mode==='--expect-missing';
const seed=Number(seedArg??(missing?0:mode))||593;
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36_000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const noncommanders=['Raging Goblin','Goblin Guide','Fanatical Firebrand','Monastery Swiftspear','Fervent Champion','Goblin Arsonist','Skirk Prospector','Goblin Javelineer','Foundry Street Denizen'];
const decks=[
 {commander:['Kediss, Emberclaw Familiar','Rograkh, Son of Rohgahh'],main_deck:['Study Hall',...noncommanders,...Array(97-noncommanders.length).fill('Wastes')],sideboard:[]},
 {commander:['Baral, Chief of Compliance'],main_deck:['Unsummon','Island','Fading Hope',...Array(96).fill('Island')],sideboard:[]},
 {commander:['Isamaru, Hound of Konda'],main_deck:Array(99).fill('Plains'),sideboard:[]},
 {commander:['Skrelv, Defector Mite'],main_deck:Array(99).fill('Plains'),sideboard:[]},
];
const report=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(report.selected_format_compatible);
assert.equal(report.coverage.unsupported_cards.some(c=>c.name==='Study Hall'),missing);
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const state=()=>e.get_game_state().state;
const initial=exact(),id=name=>Object.values(initial.objects).find(o=>o.name===name).id;
const hall=id('Study Hall'),kediss=id('Kediss, Emberclaw Familiar'),rograkh=id('Rograkh, Son of Rohgahh'),nonleaderIds=noncommanders.map(id),unsummon=id('Unsummon'),fading=id('Fading Hope');
assert(initial.players[0].hand.includes(hall),'Study Hall needs to be in opening hand');
const submit=(player,action)=>{
 const result=e.submit_action(player,action);
 assert.equal(result.status,'applied',JSON.stringify({player,action,status:result.status,result}));
};
for(let i=0;i<4;i++)submit(i,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
const plans=[
 {name:'first command-zone cast',spell:kediss,zone:'Command',manaLands:3,scry:1,count:1},
 {name:'second command-zone cast',spell:kediss,zone:'Command',manaLands:5,scry:2,count:2},
 {name:'cast from hand',spell:kediss,zone:'Hand',manaLands:3,scry:2,count:2},
 {name:'ordinary noncommander',spell:null,zone:'Hand',manaLands:2,scry:0,count:2},
];
let step=0,activated=false,paid=false,bounce=false,partnerCast=false,actions=0,castTurn=null,offeredScry=0,scryChecks=[],targetChosen=false,snapshotRoundTrip=false;
const hasBoundCommander=(value,commander)=>{
 if(!value||typeof value!=='object')return false;
 if(value.type==='PaidCommanderCastFromCommandZoneCount'&&value.commander===commander)return true;
 return Object.values(value).some(x=>hasBoundCommander(x,commander));
};
const exactCount=(g,cmd)=>g.commander_cast_count[cmd]??0;
for(;actions<5400;actions++){
 const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;
 assert(p!=null,JSON.stringify(q));
 if(actions%400===0)console.error("progress",JSON.stringify({actions,step,turn:g.turn_number,q:q.type,p,activated,paid,bounce,partnerCast,hall:g.objects[hall]?.zone,leader:g.objects[kediss]?.zone}));
 const plan=plans[step]; if(!plan) break;
 if(step===3&&plan.spell===null) plan.spell=nonleaderIds.find(x=>g.objects[x]?.zone==='Hand')??null;
 const on=x=>g.objects[x]?.zone==='Battlefield';
 const ownLands=Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===0&&o.card_types?.core_types?.includes('Land')&&!o.tapped).length;
 // Save and resume with the exact newly bound quantity on the stack.
 // Unlike a synthetic serialization test this exercises the shipped codec,
 // actual mana provenance, and pending trigger across the user's resume path.
 if(!missing&&!snapshotRoundTrip&&step===0&&paid&&q.type==='Priority'&&g.stack.length===2&&g.objects[kediss].zone==='Stack'){
   const save=e.export_game_state_json(),before=JSON.parse(save).state;
   assert(hasBoundCommander(before.stack,kediss),'the actual paid commander ID must be captured in the pending grant');
   e.clear_game_state();
   e.restore_game_state(save);
   e.resume_restored_game_state();
   const after=exact();
   assert.equal(after.waiting_for.type,before.waiting_for.type);
   assert.deepEqual(after.commander_cast_count,before.commander_cast_count);
   assert.equal(after.stack.length,before.stack.length);
   assert(hasBoundCommander(after.stack,kediss),'exact paid-commander binding must survive a real save/resume');
   snapshotRoundTrip=true;
   continue;
 }
 const view=e.get_legal_actions_for_viewer_js(p); const legal=view.actions;
 let a;
 if(paid&&on(plan.spell)&&g.stack.length===0){
   const snapshot=exact();
   assert.equal(exactCount(snapshot,kediss),plan.count,plan.name);
   if(!bounce) assert(snapshot.objects[hall].tapped,'Study Hall must have been activated to supply mandatory red mana');
   assert.equal(exactCount(snapshot,rograkh),1,'partner cast independently');
   if(!bounce){
     assert.equal(offeredScry,missing?0:plan.scry,plan.name);
     scryChecks.push({name:plan.name,observed:offeredScry,expected:plan.scry,castCount:plan.count,partnerCount:1});
     bounce=true;
     if(step>=2){step++;activated=paid=bounce=targetChosen=false;offeredScry=0;continue;}
   }
 }
 // For the first two casts the opponent bounces the commander, first electing
 // command zone, then retaining it in hand, via the engine replacement choice.
 if(bounce&&step<2&&targetChosen&&g.objects[kediss].zone===(step===0?'Command':'Hand')&&g.stack.length===0){
   step++;activated=paid=bounce=targetChosen=false;offeredScry=0;continue;
 }
 if(q.type==='Priority'){
   if(p===0&&g.active_player===0&&g.stack.length===0){
     if(!partnerCast){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===rograkh);if(a)partnerCast=true;}
     if(!activated){a??=legal.find(x=>x.type==='PlayLand'&&x.data.object_id===hall);a??=legal.find(x=>x.type==='PlayLand');}
     if(!a&&!activated&&!paid&&partnerCast&&on(rograkh)&&on(hall)&&!g.objects[hall].tapped&&g.objects[plan.spell]?.zone===plan.zone&&legal.some(x=>x.type==='CastSpell'&&x.data.object_id===plan.spell)){
       const hallActions=[...(view.legalActionsByObject?.[String(hall)]??[]),...legal.filter(x=>x.data?.selection?.source?.object_id===hall||x.data?.source_id===hall)];

       a=hallActions.find(x=>x.data?.selection?.ability_index===1&&(x.data.selection.mana_type==='Red'||x.type==='ActivateManaSource'))??hallActions.find(x=>x.type==='ActivateAbility'&&x.data.ability_index===1);
       assert(a,'Study Hall exact mana-source activation not offered'); const {interactionActionId:_,...action}=a; a=action; activated=true;castTurn=g.turn_number;
     }
     if(!a&&activated&&!paid){
       a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===plan.spell);
       assert(a,'Study Hall mana activation must allow actual spell cast');
       assert.equal(g.turn_number,castTurn);
       const pool=exact().players[0].mana_pool.mana;
       assert.equal(pool.filter(unit=>unit.color==='Red'&&unit.source_id===hall).length,1,'exact Hall-produced red mana must be in pool before cast');
       paid=true;
     }
   }
   if(p===1&&bounce&&step<2&&!targetChosen&&on(kediss)){
     a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===(step===0?unsummon:fading));
   }
   if(!a&&p!==0)a=legal.find(x=>x.type==='PlayLand');
   a??=legal.find(x=>x.type==='PassPriority');
 }else if(q.type==='ChooseManaColor'&&p===0){
   assert(activated&&!paid);
   a={type:'ChooseManaColor',data:{choice:{type:'SingleColor',data:'Red'},count:1}};
 }else if(q.type==='TargetSelection'&&p===1&&bounce){
   a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===kediss);
   assert(a,'opponent bounce must legally target Kediss');targetChosen=true;
 }else if(q.type==='CommanderZoneChoice'&&p===0){
   assert(targetChosen&&q.data.commander_id===kediss);
   a={type:'DecideOptionalEffect',data:{accept:step===0}};
 }else if(q.type==='ReplacementChoice'&&p===0&&targetChosen){
   // CR 903.9b optional command-zone replacement: 0 accepts, 1 declines.
   assert.equal(q.data.kind?.type??'OptionalBranch','OptionalBranch',JSON.stringify(q));
   a=legal.find(x=>x.type==='ChooseReplacement'&&x.data.index===(step===0?0:1));
   assert(a,JSON.stringify({q,legal,step}));
 }else if(q.type==='ScryChoice'){
   if(p===0){assert(paid&&!bounce);assert.equal(offeredScry,0,'exactly one Study Hall trigger');offeredScry=q.data.cards.length;assert.equal(offeredScry,plan.scry,plan.name); const before=exact().players[0].library.slice(0,offeredScry);assert.deepEqual(q.data.cards,before);}
   // Put offered cards back in the same order, avoiding changes to planned draws.
   a={type:'SelectCards',data:{cards:p===0?q.data.cards:[]}};
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice'){
   const protectedIds=new Set([hall,...nonleaderIds,kediss,unsummon,fading]);
   const safe=q.data.cards.filter(x=>!protectedIds.has(x));
   a={type:'SelectCards',data:{cards:safe.slice(0,q.data.count)}};
 }else if(q.type==='ManaPayment'){console.error('PAYMENT',JSON.stringify({q,legal,shortcuts:view.manaPaymentShortcutActions,byObject:view.legalActionsByObject}));throw new Error('Unexpected unresolved cast payment');}
 else a=legal[0];
 assert(a,JSON.stringify({q,legal,step,actions,activated,paid,bounce,targetChosen,partnerCast}));

 submit(p,a);
}
assert.equal(step,plans.length,JSON.stringify({actions,step,activated,paid,bounce,targetChosen,scryChecks,waiting:state().waiting_for}));
assert.equal(scryChecks.length,4);
if(!missing)assert(snapshotRoundTrip,"must exercise new bound quantity save/resume");
console.log(JSON.stringify({seed,actions,missing,snapshotRoundTrip,scryChecks}));
e.clear_game_state();
