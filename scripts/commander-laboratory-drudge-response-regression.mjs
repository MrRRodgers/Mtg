import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const [js,wasm,db] = process.argv.slice(2);const e=await import(pathToFileURL(resolve(js)));
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const main={commander:['Gisa and Geralf'],main_deck:['Laboratory Drudge','Think Twice',...Array(97).fill('Island')],sideboard:[]};
const basic=(cmd,land)=>({commander:[cmd],main_deck:Array(99).fill(land),sideboard:[]});
const decks=[main,basic('Isamaru, Hound of Konda','Plains'),basic('Zurgo Bellstriker','Mountain'),basic('Skrelv, Defector Mite','Plains')];
const old=process.argv.includes('--old');
const cov=e.evaluate_deck_compatibility_js({...main,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(cov.selected_format_compatible);
const gaps=cov.coverage.unsupported_cards.find(c=>c.name==='Laboratory Drudge')?.gaps??[];
console.log({old,gaps});
assert.equal(gaps.length>0,old);
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const init=seed=>{e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0)};
const submit=(p,a)=>{const result=e.submit_action(p,a);assert.equal(result.status,'applied',JSON.stringify({p,a,result}));};
const seed=34;init(seed);const state=exact();const early=[...state.players[0].hand,...state.players[0].library.slice(0,8)];
const drudge=early.find(id=>state.objects[id]?.name==='Laboratory Drudge'),think=early.find(id=>state.objects[id]?.name==='Think Twice');assert(drudge&&think,'deterministic real opening setup');console.log({seed,drudge,think});
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let normal=false,flash=false,qualifiedTurn=null,baseline=null,triggerSeen=false; let firstDone=false,resetTurn=null,resetBaseline=null;
for(let i=0;i<2300;i++){
 const g=e.get_game_state().state,q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
 assert(actor!=null,JSON.stringify(q));
 if(firstDone&&g.turn_number>qualifiedTurn&&g.active_player!==0&&g.phase==='End'&&g.stack.some(x=>x.source_id===drudge)&&resetTurn==null){resetTurn=g.turn_number;resetBaseline=g.players[0].hand.length;}
 if(firstDone&&g.turn_number===resetTurn&&g.phase==='End'&&g.stack.length===0){assert.equal(g.players[0].hand.length,resetBaseline,'prior-turn graveyard cast must not qualify again');console.log({resetTurn,resetBaseline,resetAfter:g.players[0].hand.length});e.clear_game_state();process.exit(0);}
 if(flash&&!firstDone&&g.objects[think]?.zone==='Exile'&&g.phase==='End'&&g.turn_number===qualifiedTurn&&g.stack.length===0){
    const delta=g.players[0].hand.length-baseline;
    console.log({i,qualifiedTurn,baseline,after:g.players[0].hand.length,delta,triggerSeen,response:true});
    assert.equal(delta,old?1:2,'one Think Twice draw plus one Drudge draw only on corrected engine');
    firstDone=true;
 }
 if(q.type==='Priority'&&actor!==0){submit(actor,{type:'PassPriority'});continue;}
 const legal=e.get_legal_actions_for_viewer_js(actor).actions;
 let a;
 if(q.type==='Priority'){
   if(actor===0&&!flash&&g.objects[drudge]?.zone==='Battlefield'){
      if(!normal&&g.objects[think]?.zone==='Hand'){
         a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===think);if(a)normal=true;
      }else if(normal&&g.objects[think]?.zone==='Graveyard'&&g.active_player!==0&&g.phase==='End'&&g.stack.some(x=>x.source_id===drudge)){
         a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===think);if(a){flash=true;qualifiedTurn=g.turn_number;baseline=g.players[0].hand.length;triggerSeen=true;
             const before=exact(),save=e.export_game_state_json();
             e.clear_game_state();e.restore_game_state(save);e.resume_restored_game_state();
             const after=exact();assert.deepEqual(after.stack,before.stack,'pending Drudge resolution must survive save/reopen');
             assert.deepEqual(after.players.map(p=>p.hand),before.players.map(p=>p.hand));
             assert(e.get_legal_actions_for_viewer_js(0).actions.some(x=>x.type==='CastSpell'&&x.data.object_id===think),'same legal response remains after reopen');
             console.log({responseOnOpponentEnd: g.active_player,qualifiedTurn,baseline,reopened:true});}
      }
   }
   if(!a&&actor===0&&!flash){a=legal.find(a=>a.type==='PlayLand');if(!a&&g.objects[drudge]?.zone==='Hand')a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===drudge);}
   a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardChoice'){
    const cards=q.data.cards.filter(id=>g.objects[id]?.name==='Island');a={type:'SelectCards',data:{cards:cards.slice(0,q.data.count)}};
 } else {
    a=legal.find(a=>['ChooseCommanderZone','ChooseManaColor','ChooseReplacement','OrderTriggers','ChooseCastingVariant','ChooseCost','SelectCards'].includes(a.type));
 }
 assert(a,JSON.stringify({q,actor,i,normal,flash}));submit(actor,a);
}
assert.fail('did not reach qualifying response and next-turn reset witness');

