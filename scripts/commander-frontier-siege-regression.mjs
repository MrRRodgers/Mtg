/** Exact packaged browser rules engine and database: actual four-seat Commander
 * game, no synthetic ability invocation or state injection. */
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
  deck("Kura, the Boundless Sky","Forest",["Frontier Siege"]),
  deck("Isamaru, Hound of Konda","Plains",["Silvercoat Lion"]),
  deck("Zurgo Bellstriker","Mountain"),
  deck("Skrelv, Defector Mite","Plains"),
];
const s = () => e.get_game_state().state;
const submit = (actor, action) => {
  const r=e.submit_action(actor,action);
  assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));
};
const seed=593;
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
const initial=JSON.parse(e.export_game_state_json()).state;
const has=(p,n)=>initial.players[p].hand.some(id=>initial.objects[id].name===n);
assert(has(0,"Frontier Siege")&&has(1,"Silvercoat Lion"),"deterministic hands required");
const id=(name)=>Object.values(initial.objects).find(o=>o.name===name).id;
const siege=id("Frontier Siege"), flyer=id("Kura, the Boundless Sky"),
  lion=id("Silvercoat Lion"), other=id("Isamaru, Hound of Konda"),
  spared=id("Zurgo Bellstriker"), spared2=id("Skrelv, Defector Mite");
const casts=[[siege,flyer],[lion,other],[spared],[spared2]];
for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
let choseMode=false, choseTarget=false, accepted=false, actions=0;
for(;actions<1500;actions++){
  const g=s(), q=g.waiting_for, actor=q.data?.player??q.data?.pending?.[0]?.player;
  assert(actor!=null,JSON.stringify(q));
  const onBoard=n=>g.objects[n]?.zone==="Battlefield";
  if (accepted&&g.stack.length===0&&q.type==="Priority") break;
  const legal=e.get_legal_actions_for_viewer_js(actor).actions;
  let a;
  if(q.type==="Priority"){
    a=legal.find(a=>a.type==="PlayLand")??legal.find(a=>a.type==="CastSpell"&&casts[actor]?.includes(a.data.object_id)&&
      (a.data.object_id!==flyer || (choseMode&&onBoard(siege)&&[lion,other,spared,spared2].every(onBoard))));
    a??=legal.find(a=>a.type==="PassPriority");
  }else if(q.type==="DeclareAttackers"){
    a={type:"DeclareAttackers",data:{attacks:[]}};
  }else if(q.type==="DeclareBlockers"){
    a={type:"DeclareBlockers",data:{assignments:[]}};
  }else if(q.type==="NamedChoice"&&actor===0&&!choseMode){
    a={type:"ChooseOption",data:{choice:"Dragons"}};
    choseMode=true;
  }else if(q.type==="TriggerTargetSelection"&&actor===0){
    a=legal.find(a=>a.type==="ChooseTarget"&&a.data.target?.Object===lion);
    choseTarget=!!a;
    assert(a,JSON.stringify({q,legal}));
  }else if(q.type==="OptionalEffectChoice"&&actor===0){
    a={type:"DecideOptionalEffect",data:{accept:true}};
    accepted=true;
  }else{
    a=legal.find(a=>["ChooseCommanderZone","SelectCards","ChooseTarget","ChooseReplacement","OrderTriggers"].includes(a.type))??legal[0];
  }
  assert(a,JSON.stringify({q,legal}));
  submit(actor,a);
}
const g=s();
assert(choseMode&&choseTarget&&accepted,"must exercise Dragons mode, selecting the Lion and accepting the fight");
const exact=JSON.parse(e.export_game_state_json()).state;
console.log(JSON.stringify({seed,actions,opponent:exact.objects[lion].zone,flyerDamage:exact.objects[flyer].damage_marked,flyer:exact.objects[flyer].zone,other:exact.objects[other].zone,spared:exact.objects[spared].zone,spared2:exact.objects[spared2].zone}));
assert.equal(g.objects[lion].zone,"Graveyard","selected Lion receives lethal damage from entering Kura");
assert.equal(g.objects[flyer].zone,"Battlefield","Kura survives the Lion's 2 damage");
assert.equal(exact.objects[flyer].damage_marked,2,"entering creature receives exactly 2 damage");
assert.equal(g.objects[siege].zone,"Battlefield","enchantment is not a fighter");
for(const unselected of [other,spared,spared2]){
  assert.equal(g.objects[unselected].zone,"Battlefield","unselected creature spared");
  assert.equal(exact.objects[unselected].damage_marked,0,"unselected creature not damaged");
}
e.clear_game_state();
