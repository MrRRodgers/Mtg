/** Actual packaged four-seat Commander regression:
 * cast Tower Winder after a real cleanup discard of Command Tower,
 * elect only the graveyard, and verify no library search or shuffle.
 * The opening cards and fixture seed come from the real shuffle. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const [js, wasm, db] = process.argv.slice(2);
assert(js && wasm && db);
const e = await import(pathToFileURL(resolve(js)).href);
await e.default({ module_or_path: await WebAssembly.compile(await readFile(wasm)) });
assert(e.load_card_database(await readFile(db)) > 36_000);
const config = e.getFormatRegistry().find(x => x.format === "Commander").default_config;
const deck = (commander, land) => ({commander:[commander],main_deck:Array(99).fill(land),sideboard:[]});
const decks = [
  {commander:["Grothama, All-Devouring"],main_deck:["Tower Winder","Command Tower","Ornithopter",...Array(96).fill("Forest")],sideboard:[]},
  deck("Isamaru, Hound of Konda","Plains"),
  deck("Zurgo Bellstriker","Mountain"),
  deck("Skrelv, Defector Mite","Plains"),
];
const s=()=>e.get_game_state().state;
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const events=[];
const submit=(actor,action)=>{
  const r=e.submit_action(actor,action);
  assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));
  if(Array.isArray(r.events))events.push(...r.events);
};
const seed=199;
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
const initial=exact();
const id=name=>Object.values(initial.objects).find(o=>o.name===name).id;
const vision=id("Tower Winder"), found=id("Command Tower"), decoy=id("Ornithopter");
assert(initial.players[0].hand.includes(vision));
assert(initial.players[0].hand.includes(found));
assert(initial.players[0].library.indexOf(decoy)>12);
for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
let discarded=false,elected=false,searched=false,actions=0,libraryBefore,graveIncarnation;
for(;actions<1600;actions++){
  const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
  assert(actor!=null,JSON.stringify(q));
  if(searched&&g.stack.length===0&&q.type==="Priority")break;
  const legal=e.get_legal_actions_for_viewer_js(actor).actions;
  let a;
  if(q.type==="Priority"){
    // First P0 turn: deliberately keep all eight cards to force a genuine
    // cleanup discard, not a synthetic move. Play lands normally afterward.
    if(actor!==0||discarded)a=legal.find(a=>a.type==="PlayLand");
    if(!a&&actor===0&&discarded){
      const ownLands=Object.values(g.objects).filter(o=>o.controller===0&&o.zone==="Battlefield"&&o.card_types?.core_types?.includes("Land")).length;
      if(ownLands>=2)a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===vision);
    }
    a??=legal.find(a=>a.type==="PassPriority");
  }else if(q.type==="DeclareAttackers"){
    a={type:"DeclareAttackers",data:{attacks:[]}};
  }else if(q.type==="DeclareBlockers"){
    a={type:"DeclareBlockers",data:{assignments:[]}};
  }else if(q.type==="DiscardToHandSize"&&actor===0&&!discarded){
    assert(q.data.cards.includes(found),"Command Tower must be discarded through a legal action");
    a={type:"SelectCards",data:{cards:[found]}};
    discarded=true;
  }else if(q.type==="ChooseOneOfBranch"&&actor===0){
    assert(discarded);
    const labels=q.data.branch_descriptions;
    assert(labels.some(x=>x==="Search Graveyard and Library"),JSON.stringify(labels));
    assert(labels.some(x=>x==="Search Library"),JSON.stringify(labels));
    const index=labels.indexOf("Search Graveyard");
    assert(index>=0,"must offer actual graveyard-only election");
    const snapshot=exact();
    assert.equal(snapshot.objects[found].zone,"Graveyard");
    assert.equal(snapshot.objects[decoy].zone,"Library");
    assert.equal(Object.keys(snapshot.active_library_searches??{}).length,0,"no hidden view before election");
    assert(!(snapshot.players_who_searched_library_this_turn??[]).includes(0));
    libraryBefore=snapshot.players[0].library.slice();
    graveIncarnation=snapshot.objects[found].incarnation;
    a={type:"ChooseBranch",data:{index}};
    elected=true;
  }else if(q.type==="SearchChoice"&&actor===0){
    assert(elected,"multi-zone search must offer zone election before viewing");
    assert(q.data.cards.includes(found),JSON.stringify(q));
    assert(!q.data.cards.includes(decoy),"library card must not be offered");
    assert(q.data.library_owner==null,"graveyard-only result cannot grant library visibility");
    a={type:"SelectCards",data:{cards:[found]}};
    searched=true;
  }else{
    a=legal.find(a=>["SelectCards","ChooseTarget","ChooseReplacement","OrderTriggers","ChooseCommanderZone"].includes(a.type))??legal[0];
  }
  assert(a,JSON.stringify({q,legal}));
  submit(actor,a);
}
const result=exact();
assert(discarded&&elected&&searched,"must discard, elect, and search through actual game actions");
assert.equal(result.objects[found].zone,"Hand");
assert.equal(result.objects[found].incarnation,graveIncarnation+1,"found card must change zone exactly once");
assert.equal(result.players[0].hand.filter(card=>card===found).length,1);
assert.equal(result.objects[decoy].zone,"Library");
assert.deepEqual(result.players[0].library,libraryBefore,"graveyard-only election must not shuffle library");
assert(!(result.players_who_searched_library_this_turn??[]).includes(0),"graveyard-only election must not record library search");
console.log(JSON.stringify({seed,actions,found:result.objects[found].zone,incarnationDelta:result.objects[found].incarnation-graveIncarnation,decoy:result.objects[decoy].zone,libraryUnchanged:true}));
e.clear_game_state();
