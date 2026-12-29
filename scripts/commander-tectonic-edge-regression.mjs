/** CR 102.2, 109.3, 602.2: "an opponent controls four or more lands"
 * is an existential per-player threshold, NOT a sum across opponents.
 * The nonbasic target need not be controlled by the qualifying opponent.
 * A legal four-player match drives both sides of the predicate.
 * Usage: node scripts/commander-tectonic-edge-regression.mjs JS WASM DB
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [js,wasm,db]=process.argv.slice(2);
assert(js&&wasm&&db);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36_000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const decks=[
 {commander:['Isamaru, Hound of Konda'],main_deck:[...Array(65).fill('Plains'),'Tectonic Edge',...Array(33).fill('Snow-Covered Plains')],sideboard:[]},
 {commander:['Zurgo Bellstriker'],main_deck:Array(99).fill('Mountain'),sideboard:[]},
 {commander:['Skrelv, Defector Mite'],main_deck:[...Array(70).fill('Plains'),'Command Tower',...Array(28).fill('Snow-Covered Plains')],sideboard:[]},
 {commander:['Kytheon, Hero of Akros'],main_deck:Array(99).fill('Plains'),sideboard:[]},
];
const report=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(report.selected_format_compatible,JSON.stringify(report));
assert(!report.coverage.unsupported_cards.some(card=>card.name==='Tectonic Edge'),JSON.stringify(report.coverage));
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,config,{match_type:'Bo1'},4,0);
const initial=JSON.parse(e.export_game_state_json()).state;
const id=name=>Object.values(initial.objects).find(o=>o.name===name).id;
const source=id('Tectonic Edge'), target=id('Command Tower');
assert(initial.players[0].hand.includes(source));
assert(initial.players[2].hand.includes(target));
function submit(player,action){
 const result=e.submit_action(player,action);
 assert.equal(result.status,'applied',JSON.stringify({player,action,status:result.status}));
}
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let sawNegative=false,sawPositive=false,activated=false,actions=0;
for(;actions<1400;actions++){
 const g=e.get_game_state().state, q=g.waiting_for, player=q.data?.player??q.data?.pending?.[0]?.player;
 assert(player!=null,JSON.stringify(q));
 const on=id=>g.objects[id]?.zone==='Battlefield';
 if(activated&&g.objects[target]?.zone==='Graveyard'){
   assert.equal(g.objects[source]?.zone,'Graveyard');
   break;
 }
 const landCount=[0,1,2,3].map(p=>Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===p&&o.card_types.core_types.includes('Land')).length);
 const legal=e.get_legal_actions_for_viewer_js(player).actions;
 let a;
 if(q.type==='Priority'){
   const use=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===source&&a.data.ability_index===1);
   const ownMana=Object.values(g.objects).some(o=>o.zone==='Battlefield'&&o.controller===0&&o.name!=='Tectonic Edge'&&!o.tapped&&o.card_types.core_types.includes('Land'));
   if(player===0&&!activated&&on(source)&&on(target)&&ownMana&&!g.objects[source].tapped){
     const total=landCount[1]+landCount[2]+landCount[3];
     const highest=Math.max(...landCount.slice(1));
     if(total>=4&&highest<4){assert(!use,'distributed opponent lands must not enable Tectonic Edge');sawNegative=true;}
     if(landCount[1]>=4&&landCount[2]<4){assert(use,'one opponent with four lands must enable Tectonic Edge');sawPositive=true;activated=true;a=use;}
   }
   if(!a&&player===0) a=legal.find(a=>a.type==='PlayLand'&&a.data.object_id===source);
   if(!a&&player===2) a=legal.find(a=>a.type==='PlayLand'&&a.data.object_id===target);
   if(!a&&(player===0||player===1||landCount[player]<2)) a=legal.find(a=>a.type==='PlayLand');
   a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='TargetSelection'){
   assert(activated&&sawPositive);
   a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===target);
   assert(a,'target can be controlled by a nonqualifying opponent');
   assert(!legal.some(a=>a.type==='ChooseTarget'&&a.data.target?.Object&&g.objects[a.data.target.Object]?.card_types.supertypes.includes('Basic')));
 }else if(q.type==='DeclareAttackers') a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers') a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.slice(0,q.data.count)}};
 else a=legal[0];
 assert(a,JSON.stringify({q,player,sawNegative,sawPositive,activated,actions,landCount}));
 submit(player,a);
}
assert(sawNegative&&sawPositive&&activated&&actions<1400);
console.log(JSON.stringify({actions,sawNegative,sawPositive,nonqualifyingOpponentTargetDestroyed:true}));
e.clear_game_state();
