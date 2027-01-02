/** Packaged engine regression: real legal four-seat Commander decks,
 * correctly sacrificed MV2, found MV3, exactly one entry counter. */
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
  {commander:["Zimone, Quandrix Prodigy"],main_deck:["Neoform","Centaur Courser","Rumbling Baloth",...Array(48).fill("Forest"),...Array(48).fill("Island")],sideboard:[]},
  deck("Isamaru, Hound of Konda","Plains"),
  deck("Zurgo Bellstriker","Mountain"),
  deck("Skrelv, Defector Mite","Plains"),
];
const s=()=>e.get_game_state().state;
const submit=(actor,action)=>{const r=e.submit_action(actor,action);assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));};
const seed=593;
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
const initial=JSON.parse(e.export_game_state_json()).state;
const id=name=>Object.values(initial.objects).find(o=>o.name===name).id;
const neoform=id("Neoform"), zimone=id("Zimone, Quandrix Prodigy"), found=id("Centaur Courser"), decoy=id("Rumbling Baloth");
assert(initial.players[0].hand.includes(neoform),"Neoform not in opening hand");
assert.equal(initial.objects[found].zone,"Library");
assert.equal(initial.objects[decoy].zone,"Library");
for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
let paid=false,searched=false,actions=0;
for(;actions<1200;actions++){
  const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
  assert(actor!=null,JSON.stringify(q));
  if(searched&&g.stack.length===0&&q.type==="Priority")break;
  const legal=e.get_legal_actions_for_viewer_js(actor).actions;
  let a;
  if(q.type==="Priority"){
    a=legal.find(a=>a.type==="PlayLand");
    if(!a&&actor===0){
      a=legal.find(a=>a.type==="CastSpell"&&(a.data.object_id===zimone ||
        (a.data.object_id===neoform&&g.objects[zimone]?.zone==="Battlefield")));
    }
    a??=legal.find(a=>a.type==="PassPriority");
  }else if(q.type==="DeclareAttackers"){
    a={type:"DeclareAttackers",data:{attacks:[]}};
  }else if(q.type==="DeclareBlockers"){
    a={type:"DeclareBlockers",data:{assignments:[]}};
  }else if(q.type==="PayCost"&&actor===0){
    a={type:"SelectCards",data:{cards:[zimone]}};
    paid=true;
  }else if(q.type==="SearchChoice"&&actor===0){
    assert(q.data.cards.includes(found),JSON.stringify(q));
    assert(!q.data.cards.includes(decoy),"wrong mana value cannot be offered");
    a={type:"SelectCards",data:{cards:[found]}};
    searched=true;
  }else if(q.type==="ChooseCommanderZone"){
    a=legal.find(a=>a.type==="ChooseCommanderZone")??legal[0];
  }else{
    a=legal.find(a=>["SelectCards","ChooseTarget","ChooseReplacement","OrderTriggers"].includes(a.type))??legal[0];
  }
  assert(a,JSON.stringify({q,legal}));
  submit(actor,a);
}
const exact=JSON.parse(e.export_game_state_json()).state;
assert(paid&&searched,"must sacrifice and search through actual prompts");
assert.notEqual(exact.objects[zimone].zone,"Battlefield");
assert.equal(exact.objects[found].zone,"Battlefield");
assert.equal(exact.objects[decoy].zone,"Library");
assert.equal(exact.objects[found].counters.P1P1,1,"Neoform puts its creature onto the battlefield with one +1/+1 counter");
console.log(JSON.stringify({seed,actions,sacrifice:exact.objects[zimone].zone,found:exact.objects[found].zone,counters:exact.objects[found].counters,decoy:exact.objects[decoy].zone}));
e.clear_game_state();
