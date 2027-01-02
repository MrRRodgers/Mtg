import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const [js,wasm,db]=process.argv.slice(2);const e=await import(pathToFileURL(resolve(js)));await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const old=process.argv.includes('--old'); const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const main={commander:['Gisa and Geralf'],main_deck:['Laboratory Drudge','Entomb','Dregscape Zombie',...Array(60).fill('Island'),...Array(36).fill('Swamp')],sideboard:[]};
const basic=(commander,land)=>({commander:[commander],main_deck:Array(99).fill(land),sideboard:[]});const decks=[main,basic('Isamaru, Hound of Konda','Plains'),basic('Zurgo Bellstriker','Mountain'),basic('Skrelv, Defector Mite','Plains')];
const coverage=e.evaluate_deck_compatibility_js({...main,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(coverage.selected_format_compatible);const gaps=coverage.coverage.unsupported_cards.find(c=>c.name==='Laboratory Drudge')?.gaps??[];assert.equal(gaps.length>0,old);console.log({old,gaps});
const exact=()=>JSON.parse(e.export_game_state_json()).state;const current=()=>e.get_game_state().state;
const init=seed=>{e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,cfg,{match_type:'Bo1'},4,0)};
let drudge,entomb,zombie,seed;for(seed=1;seed<=1200;seed++){init(seed);const g=exact(),early=[...g.players[0].hand,...g.players[0].library.slice(0,8)];drudge=early.find(id=>g.objects[id]?.name==='Laboratory Drudge');entomb=early.find(id=>g.objects[id]?.name==='Entomb');zombie=g.players[0].library.slice(18).find(id=>g.objects[id]?.name==='Dregscape Zombie');if(drudge&&entomb&&zombie)break;}assert(seed<=1200);console.log({seed,drudge,entomb,zombie});
const submit=(p,a)=>{const x=e.submit_action(p,a);assert.equal(x.status,'applied',JSON.stringify({p,a,status:x.status,result:x.result}));};for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let buried=false,activated=false,qualifyingTurn=null,triggerSeen=false,baseline=null;
for(let n=0;n<2600;n++){
 const g=current(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;assert(actor!=null,JSON.stringify(q));
 if(!buried&&g.objects[zombie]?.zone==='Graveyard'){buried=true;console.log({buried:true,turn:g.turn_number});}
 if(activated&&g.objects[zombie]?.zone==='Battlefield'&&qualifyingTurn==null){qualifyingTurn=g.turn_number;const journal=exact().abilities_activated_this_turn_by_player;const records=Object.values(journal??{}).flat(2).filter(r=>r?.source===zombie);assert(records.some(r=>r.activator===0&&r.source_zone==='Graveyard'),'completed activation history must retain source graveyard');console.log({activated:true,qualifyingTurn,records});assert(g.objects[entomb].zone==='Graveyard');}
 if(qualifyingTurn===g.turn_number&&g.phase==='End'&&g.stack.some(x=>x.source_id===drudge)&&!triggerSeen){triggerSeen=true;baseline=g.players[0].hand.length;}
 if(triggerSeen&&g.phase==='End'&&g.turn_number===qualifyingTurn&&g.stack.length===0){assert.equal(g.objects[zombie].zone,'Exile','unearth delayed exile must resolve');const delta=g.players[0].hand.length-baseline;assert.equal(delta,old?0:1,'graveyard activation, not graveyard cast, must qualify');console.log({steps:n,qualifyingTurn,baseline,after:g.players[0].hand.length,delta,activationOnly:true});e.clear_game_state();process.exit(0);}
 if(q.type==='Priority'&&actor!==0){submit(actor,{type:'PassPriority'});continue;}
 const actions=e.get_legal_actions_for_viewer_js(actor).actions;let a;
 if(q.type==='Priority'){
  if(actor===0&&!activated){
    if(g.objects[drudge]?.zone==='Battlefield'&&buried){a=actions.find(x=>x.type==='ActivateAbility'&&x.data.source_id===zombie);if(a)activated=true;}
    if(!a&&g.objects[drudge]?.zone==='Battlefield'&&!buried&&g.objects[entomb]?.zone==='Hand')a=actions.find(x=>x.type==='CastSpell'&&x.data.object_id===entomb);
    if(!a){a=actions.find(x=>x.type==='PlayLand');if(!a&&g.objects[drudge]?.zone==='Hand')a=actions.find(x=>x.type==='CastSpell'&&x.data.object_id===drudge);}
  }
  a??=actions.find(x=>x.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardChoice'||q.type==='DiscardToHandSize'){
   const eligible=q.data.cards, count=q.data.count;
   assert(Number.isInteger(count)&&count>=0&&eligible.length>=count,JSON.stringify(q));
   const cards=actor===0?eligible.filter(id=>['Island','Swamp'].includes(g.objects[id]?.name)):eligible;
   assert(cards.length>=count,'mandatory discard must not discard witness cards');
   a={type:'SelectCards',data:{cards:cards.slice(0,count)}};
 }
 else if(g.objects[entomb]?.zone==='Stack'&&!buried){a=actions.find(x=>x.type==='SelectCards'&&x.data.cards?.includes(zombie));if(!a&&q.data?.cards?.includes(zombie))a={type:'SelectCards',data:{cards:[zombie]}};}
 else a=actions.find(x=>['ChooseCommanderZone','ChooseManaColor','ChooseReplacement','OrderTriggers','ChooseCastingVariant','ChooseCost','SelectCards'].includes(x.type));
 assert(a,JSON.stringify({q,actor,n,buried,activated,actions:actions.slice(0,12)}));submit(actor,a);
}
assert.fail('did not reach qualifying unearth end step');
