/** Actual packaged Commander regression: cast the printed spell from a legal
 * deck, collect private ballots with public engine actions, reveal once,
 * and deal exactly 12 damage to silence voters in a mixed tally. */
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
const deck = (commander, land, cards=[]) => ({commander:[commander],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const decks = [
  deck("Krenko, Mob Boss","Mountain",["Prisoner's Dilemma"]),
  deck("Isamaru, Hound of Konda","Plains"),
  deck("Zurgo Bellstriker","Mountain"),
  deck("Skrelv, Defector Mite","Plains"),
];
const seed=199;
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
const s=()=>e.get_game_state().state;
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const initial=exact();
const spell=Object.values(initial.objects).find(o=>o.owner===0&&o.name==="Prisoner's Dilemma").id;
assert(initial.players[0].hand.includes(spell),"deterministic opening hand");
const events=[];
const votes=["silence","snitch","silence"];
let actions=0,cast=false,answered=0;
const submit=(actor,action)=>{
  const r=e.submit_action(actor,action);
  assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));
  const result = r.result;
  assert(Array.isArray(result.events), "actual submitted action events required");
  const reveal = result.events.filter(ev=>ev.type==="SecretChoicesRevealed");
  if(action.type==="ChooseOption" && action.data.choice===votes[answered-1] && answered===3) {
    assert.equal(reveal.length,1,"one simultaneous reveal after final choice");
    assert.deepEqual(reveal[0].data.choices,[[1,"silence"],[2,"snitch"],[3,"silence"]]);
    assert((result.log_entries??[]).some(entry=>entry.segments?.some(segment=>
      segment.type==="Text"&&segment.value==="Secret choices revealed: ")), "revealed choices must be visible in the browser log");
  } else {
    assert.equal(reveal.length,0,"no premature reveal");
  }
  events.push(...result.events);
};
for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
for(;actions<1600;actions++){
  const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
  assert(actor!=null,JSON.stringify(q));
  if(cast&&g.stack.length===0&&q.type==="Priority")break;
  const legal=e.get_legal_actions_for_viewer_js(actor).actions;
  let a;
  if(q.type==="Priority"){
    a=legal.find(a=>a.type==="PlayLand");
    if(!a&&actor===0&&!cast){
      const lands=Object.values(g.objects).filter(o=>o.controller===0&&o.zone==="Battlefield"&&o.card_types?.core_types?.includes("Land")).length;
      if(lands>=5){a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===spell);if(a)cast=true;}
    }
    a??=legal.find(a=>a.type==="PassPriority");
  }else if(q.type==="DeclareAttackers")a={type:"DeclareAttackers",data:{attacks:[]}};
  else if(q.type==="DeclareBlockers")a={type:"DeclareBlockers",data:{assignments:[]}};
  else if(q.type==="VoteChoice"){
    assert.equal(actor,answered+1,"only opponents make one choice each");
    assert.deepEqual(q.data.options,["silence","snitch"]);
    assert(q.data.tallies.every(n=>n===0),"earlier private choices hidden in player view");
    assert.equal(q.data.ballots?.length??0,0);
    assert.deepEqual(g.players.map(p=>p.life),[40,40,40,40],"no damage before reveal");
    a={type:"ChooseOption",data:{choice:votes[answered++]}};
  }else{
    a=legal.find(x=>["ChooseCommanderZone","SelectCards","ChooseTarget","ChooseReplacement","OrderTriggers"].includes(x.type))??legal[0];
  }
  assert(a,JSON.stringify({q,legal}));
  submit(actor,a);
}
assert(cast,"must cast the printed card through legal actions");
assert.equal(answered,3,"printed card must offer exactly three secret choices");
const result=exact();
assert.equal(result.objects[spell].zone,"Graveyard");
assert.deepEqual(result.players.map(p=>p.life),[40,28,40,28]);
console.log(JSON.stringify({seed,actions,answered,life:result.players.map(p=>p.life)}));
e.clear_game_state();
