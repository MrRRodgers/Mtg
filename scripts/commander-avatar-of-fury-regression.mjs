/** CR 102.2 + CR 601.2f: seven lands of one opponent, not seven in total.
 * Actual Commander legal casts: only two Mountains available; cast unavailable
 * at total 7 across opponents, available and pays RR when one opponent has 7.
 * Usage: node ... JS WASM DB
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,wasm,db]=process.argv.slice(2);
assert(js&&wasm&&db);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36_000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const decks=[
 {commander:['Zurgo Bellstriker'],main_deck:[...Array(65).fill('Mountain'),'Avatar of Fury',...Array(33).fill('Snow-Covered Mountain')],sideboard:[]},
 {commander:['Isamaru, Hound of Konda'],main_deck:Array(99).fill('Plains'),sideboard:[]},
 {commander:['Skrelv, Defector Mite'],main_deck:Array(99).fill('Plains'),sideboard:[]},
 {commander:['Kytheon, Hero of Akros'],main_deck:Array(99).fill('Plains'),sideboard:[]},
];
const report=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(report.selected_format_compatible,JSON.stringify(report));
assert(!report.coverage.unsupported_cards.some(card=>card.name==='Avatar of Fury'),JSON.stringify(report.coverage));
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,config,{match_type:'Bo1'},4,0);
const initial=JSON.parse(e.export_game_state_json()).state;
const avatar=Object.values(initial.objects).find(o=>o.name==='Avatar of Fury').id;
assert(initial.players[0].hand.includes(avatar));
function submit(player,action){const r=e.submit_action(player,action);assert.equal(r.status,'applied',JSON.stringify({player,action,status:r.status}));}
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let denied=false,cast=false,actions=0;
for(;actions<2000;actions++){
 const g=e.get_game_state().state,q=g.waiting_for,player=q.data?.player??q.data?.pending?.[0]?.player;
 assert(player!=null,JSON.stringify(q));
 const landCount=[0,1,2,3].map(p=>Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===p&&o.card_types.core_types.includes('Land')).length);
 if(cast&&g.objects[avatar]?.zone==='Battlefield'){
    assert.equal(landCount[0],2);
    assert(Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===0&&o.card_types.core_types.includes('Land')).every(o=>o.tapped));
    break;
 }
 const legal=e.get_legal_actions_for_viewer_js(player).actions;
 let a;
 if(q.type==='Priority'){
    const candidate=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===avatar);
    if(!cast&&player===0&&g.active_player===0&&g.phase==='PreCombatMain'&&landCount[0]===2){
      const total=landCount.slice(1).reduce((x,y)=>x+y,0),maximum=Math.max(...landCount.slice(1));
      if(total>=7&&maximum<7){assert(!candidate,'distributed lands must not reduce Avatar cost');denied=true;}
      if(landCount[1]>=7){
         assert(candidate,'one opponent with seven lands reduces cost to RR');
         assert(denied);
         a=candidate;cast=true;
      }
    }
    if(!a&&(player===1||landCount[player]<2))a=legal.find(a=>a.type==='PlayLand');
    a??=legal.find(a=>a.type==='PassPriority');
 } else if(q.type==='DeclareAttackers') a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers') a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice') a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>id!==avatar).slice(0,q.data.count)}};
 else a=legal[0];
 assert(a,JSON.stringify({q,player,denied,cast,landCount,actions}));
 submit(player,a);
}
assert(denied&&cast&&actions<2000);
console.log(JSON.stringify({actions,distributedDenied:true,oneOpponentThreshold:true,paidTwoRed:true}));
e.clear_game_state();
