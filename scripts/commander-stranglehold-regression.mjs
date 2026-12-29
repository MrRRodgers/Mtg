/** CR 101.2, 701.23, 500.7, 614.1: exact four-seat Stranglehold
 * searcher scope (including another player's library and another caster)
 * and extra-turn recipient scope. Only real legal game actions. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const [js,wasm,db]=process.argv.slice(2);assert(js&&wasm&&db);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36_000);
const config=e.getFormatRegistry().find(x=>x.format==="Commander").default_config;
if(process.argv.includes("--strict")){
 const verdict=e.evaluate_deck_compatibility_js({commander:["Krenko, Mob Boss"],main_deck:["Stranglehold",...Array(98).fill("Mountain")],sideboard:[],selected_format:"Commander",selected_match_type:"Bo1",player_count:4,summary_only:false});
 assert.equal(verdict.selected_format_compatible,true,JSON.stringify(verdict));
 assert.equal(verdict.coverage.supported_unique,3,JSON.stringify(verdict.coverage));
 assert.equal(verdict.coverage.total_unique,3);
}

const deck=(commander,land,cards=[])=>({commander:[commander],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const creatures=["Walking Corpse","Diregraf Ghoul","Black Cat","Dusk Legion Zealot"];
const bounce=["Disperse","Boomerang","Rescind"];
const baseDecks=[deck("Nekusar, the Mindrazer","Mountain",["Stranglehold","Scheming Symmetry",...creatures,...Array(45).fill("Swamp")]),deck("Talrand, Sky Summoner","Island",["Time Warp","Bribery"]),deck("Yargle, Glutton of Urborg","Swamp"),deck("Zurgo Bellstriker","Mountain")];
let decks=baseDecks;
const exact=()=>JSON.parse(e.export_game_state_json()).state,s=()=>e.get_game_state().state;
const start=seed=>{e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);return exact();};
const submit=(actor,action)=>{const r=e.submit_action(actor,action);assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));};
const sorted=xs=>[...xs].sort((a,b)=>a-b);
for(const branch of process.env.STRANGLEHOLD_BRANCH?[process.env.STRANGLEHOLD_BRANCH]:["search","opponent-turn","own-turn","removed-turn"]){
 decks=branch==="removed-turn"?[baseDecks[0],deck("Talrand, Sky Summoner","Island",["Time Warp","Bribery",...bounce]),...baseDecks.slice(2)]:baseDecks;
 const seed=Number(process.env.STRANGLEHOLD_SEED??(branch==="search"?59:branch==="removed-turn"?51:44));
 assert(seed);console.log({seed,branch});
 const initial=start(seed),id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
 const hold=id("Stranglehold"),symmetry=id("Scheming Symmetry"),bribery=id("Bribery"),warp=id("Time Warp"),creatureIds=creatures.map(id),bounceIds=branch==="removed-turn"?bounce.map(id):[];
 for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
 let pending,before,ownSelection,warpTurn,targetCount=0,actions=0,finished=new Set();
 for(;actions<3500;actions++){
  const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player,zone=id=>g.objects[id]?.zone;
  assert(actor!=null,JSON.stringify(q));
  if(pending&&zone(pending)==="Graveyard"&&g.stack.length===0&&q.type==="Priority"){
   const snap=exact();
   if(pending===symmetry){
    assert(ownSelection!=null,"controller is allowed to search");
    assert.equal(targetCount,2);
    assert.equal(snap.players[0].library[0],ownSelection,"selected exact card put on own library top");
    assert.deepEqual(sorted(snap.players[0].library),sorted(before.players[0].library));
    assert.deepEqual(sorted(snap.players[1].library),sorted(before.players[1].library),"blocked search moves no card");
    assert.notDeepEqual(snap.players[1].library,before.players[1].library,"mandatory shuffle still occurs for prohibited search");
    console.log({symmetryOwnSearch:ownSelection,opponentNoSearch:true,opponentShuffled:true});
   }else if(pending===bribery){
    assert.equal(targetCount,1);
    assert.deepEqual(sorted(snap.players[0].library),sorted(before.players[0].library),"opponent cannot search controller's library either");
    assert.notDeepEqual(snap.players[0].library,before.players[0].library,"mandatory owner shuffle still occurs");
    assert(creatureIds.every(n=>snap.objects[n].zone!=="Battlefield"));
    console.log({briberyOpponentSearchingControllerLibraryBlocked:true,ownerShuffled:true});
   }else if(bounceIds.includes(pending)){
    assert.equal(snap.objects[hold].zone,"Hand","Stranglehold removed after extra turn was created");
    assert.deepEqual(snap.extra_turns.map(t=>t.player),[1],"created opponent turn persists pending removal");
   }else {
    assert.equal(pending,warp);assert.equal(targetCount,1);
    assert.deepEqual(snap.extra_turns.map(t=>t.player),[branch==="own-turn"?0:1],"actual extra turn queued before start check");
    warpTurn=g.turn_number;
   }
   finished.add(pending);pending=undefined;
  }
  if(branch==="search"&&finished.has(symmetry)&&finished.has(bribery))break;
  if(warpTurn!=null&&g.turn_number>warpTurn&&q.type==="Priority"){
   const final=exact();
   assert.equal(final.extra_turns.length,0,"extra turn consumed or skipped");
   if(branch==="removed-turn"){assert(bounceIds.some(n=>finished.has(n)),"bounce must have completed before extra turn starts");assert.equal(final.objects[hold].zone,"Hand");}
   else assert.equal(final.objects[hold].zone,"Battlefield");
   assert.equal(g.active_player,branch==="own-turn"?0:branch==="removed-turn"?1:2,"opponent extra turns are skipped only while Stranglehold remains; allowed extra recipient begins next");
   console.log(JSON.stringify({seed,branch,actions,warpTurn,nextActive:g.active_player}));
   break;
  }
  const legal=e.get_legal_actions_for_viewer_js(actor).actions;
  let a;
  if(q.type==="Priority"){
   a=legal.find(a=>a.type==="PlayLand");
   if(!a&&actor===0&&zone(hold)==="Hand")a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===hold);
   if(!a&&!pending&&zone(hold)==="Battlefield"&&warpTurn==null){
    const spell=branch==="search"?(actor===0?symmetry:actor===1?bribery:null):actor===1?warp:null;
    if(spell&&!finished.has(spell)&&(branch!=="removed-turn"||(bounceIds.some(n=>zone(n)==="Hand")&&Object.values(g.objects).filter(o=>o.zone==="Battlefield"&&o.controller===1&&o.name==="Island"&&!o.tapped).length>=7))){
     a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===spell);
     if(a){pending=spell;before=exact();targetCount=0;}
    }
   }
   if(!a&&actor===1&&branch==="removed-turn"&&warpTurn!=null&&!pending&&zone(hold)==="Battlefield"){
    a=legal.find(a=>a.type==="CastSpell"&&bounceIds.includes(a.data.object_id));
    if(a){pending=a.data.object_id;before=exact();targetCount=0;}
   }
   a??=legal.find(a=>a.type==="PassPriority");
  }else if(q.type==="TargetSelection"&&pending){
   if(bounceIds.includes(pending)){a=legal.find(a=>a.type==="ChooseTarget"&&a.data.target?.Object===hold);targetCount++;}else{
   const target=pending===symmetry?(targetCount===0?0:1):pending===bribery?0:branch==="own-turn"?0:1;
   a=legal.find(a=>a.type==="ChooseTarget"&&a.data.target?.Player===target);
   targetCount++;}
  }else if(q.type==="SearchChoice"&&pending){
   assert.equal(pending,symmetry,"opponent must never be allowed to perform Bribery search");
   assert.equal(actor,0,"only allowed affected player searches");
   assert(ownSelection==null);
   ownSelection=q.data.cards.find(n=>before.players[0].library.includes(n));assert(ownSelection!=null);
   a={type:"SelectCards",data:{cards:[ownSelection]}};
  }else if(q.type==="DeclareAttackers")a={type:"DeclareAttackers",data:{attacks:[]}};
  else if(q.type==="DeclareBlockers")a={type:"DeclareBlockers",data:{assignments:[]}};
  else a=legal.find(a=>["ChooseTarget","ChooseManaColor","ChooseReplacement","OrderTriggers","SelectCards","ChooseOption"].includes(a.type))??legal[0];
  assert(a,JSON.stringify({q,legal,seed,branch,pending,finished:[...finished],actions}));
  submit(actor,a);
 }
 assert(actions<3500,JSON.stringify({seed,branch,actions,finished:[...finished],warpTurn}));
 if(branch==="search")console.log(JSON.stringify({seed,branch,actions,bothSearchersDistinguished:true}));
 else assert(warpTurn!=null);
}
e.clear_game_state();
