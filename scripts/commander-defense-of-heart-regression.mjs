/** CR 603.4 + CR 102.2: a single opponent must control >=3 creatures both
 * at the beginning of your upkeep and at resolution. Actual legal four-seat
 * game: three separate commanders do NOT trigger; then one opponent builds
 * three creatures, causing the real sacrifice and two-creature search.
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
 {commander:['Rishkar, Peema Renegade'],main_deck:['Defense of the Heart','Centaur Courser','Rumbling Baloth','Llanowar Elves','Elvish Mystic','Fyndhorn Elves',...Array(93).fill('Forest')],sideboard:[]},
 {commander:['Isamaru, Hound of Konda'],main_deck:['Ornithopter',...Array(14).fill('Plains'),'Memnite',...Array(83).fill('Snow-Covered Plains')],sideboard:[]},
 {commander:['Zurgo Bellstriker'],main_deck:Array(99).fill('Mountain'),sideboard:[]},
 {commander:['Skrelv, Defector Mite'],main_deck:Array(99).fill('Plains'),sideboard:[]},
];
const report=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(report.selected_format_compatible,JSON.stringify(report));
assert(!report.coverage.unsupported_cards.some(card=>card.name==='Defense of the Heart'),JSON.stringify(report.coverage));
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,config,{match_type:'Bo1'},4,0);
const initial=JSON.parse(e.export_game_state_json()).state;
const id=name=>Object.values(initial.objects).find(o=>o.name===name).id;
const defense=id('Defense of the Heart'), prey=['Centaur Courser','Rumbling Baloth','Llanowar Elves','Elvish Mystic','Fyndhorn Elves'].map(id), extras=[id('Ornithopter'),id('Memnite')], commanders=decks.map(d=>id(d.commander[0]));
assert(initial.players[0].hand.includes(defense));
assert(extras.every(id=>initial.players[1].hand.includes(id)));
assert(prey.filter(id=>initial.objects[id].zone==='Library').length>=2);
function submit(player,action){const r=e.submit_action(player,action);assert.equal(r.status,'applied',JSON.stringify({player,action,status:r.status}));}
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let cast=false,castTurn,distributedUpkeep=false,qualifyingUpkeep=false,searched=false,actions=0,selected=[];
for(;actions<1800;actions++){
 const g=e.get_game_state().state, q=g.waiting_for, player=q.data?.player??q.data?.pending?.[0]?.player;
 assert(player!=null,JSON.stringify(q));
 const on=id=>g.objects[id]?.zone==='Battlefield';
 const count=Array.from({length:4},(_,p)=>Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===p&&o.card_types.core_types.includes('Creature')).length);
 // Own precombat main means the entire prior upkeep has concluded.
 if(cast&&g.active_player===0&&g.turn_number>castTurn&&g.phase==='PreCombatMain'&&!distributedUpkeep){
   assert(on(defense),'distributed 3 opponent creatures must not trigger Defense');
   assert(count.slice(1).every(c=>c===1),JSON.stringify(count));
   distributedUpkeep=true;
 }
 if(searched&&g.stack.length===0&&q.type==='Priority'){
   assert(qualifyingUpkeep);
   assert.equal(g.objects[defense].zone,'Graveyard');
   assert(selected.length===2&&selected.every(on),'both selected library creatures entered battlefield');
   break;
 }
 const legal=e.get_legal_actions_for_viewer_js(player).actions;
 let a;
 if(q.type==='Priority'){
   a=legal.find(a=>a.type==='PlayLand');
   if(!a&&player!==0&&!on(commanders[player])) a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===commanders[player]);
   if(!a&&player===0&&!cast&&commanders.slice(1).every(on)){
     a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===defense);
     if(a){cast=true;castTurn=g.turn_number;}
   }
   if(!a&&distributedUpkeep&&player===1) a=legal.find(a=>a.type==='CastSpell'&&extras.includes(a.data.object_id));
   a??=legal.find(a=>a.type==='PassPriority');
 } else if(q.type==='SearchChoice'){
   assert(distributedUpkeep&&count[1]===3);
   selected=q.data.cards.filter(id=>prey.includes(id)).slice(0,2);
   assert.equal(selected.length,2,JSON.stringify(q));
   qualifyingUpkeep=true;
   a={type:'SelectCards',data:{cards:selected}};
   searched=true;
 } else if(q.type==='DeclareAttackers') a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers') a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice') a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>!extras.includes(id)&&!prey.includes(id)&&id!==defense).slice(0,q.data.count)}};
 else a=legal[0];
 assert(a,JSON.stringify({q,player,cast,distributedUpkeep,qualifyingUpkeep,searched,count,actions}));
 submit(player,a);
}
assert(cast&&distributedUpkeep&&qualifyingUpkeep&&searched&&actions<1800,JSON.stringify({cast,distributedUpkeep,qualifyingUpkeep,searched,actions}));
console.log(JSON.stringify({actions,distributedNoTrigger:true,singleOpponentTrigger:true,selectedBothCreatures:true}));
e.clear_game_state();
