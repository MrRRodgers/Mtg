/** Actual packaged browser engine + actual card database; four legal Commander decks.
 * Drive only engine-admitted actions. The stale coverage marker must not be
 * cleared until this demonstrates the exact controller-damage qualifier. */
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
  deck("Krenko, Mob Boss","Mountain",["Steel Hellkite"]),
  deck("Isamaru, Hound of Konda","Plains",["Silvercoat Lion"]),
  deck("Zurgo Bellstriker","Mountain"),
  deck("Skrelv, Defector Mite","Plains"),
];
const s = () => e.get_game_state().state;
const submit=(actor,action)=>{const r=e.submit_action(actor,action);assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));};
const seed=593;
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
const initial=JSON.parse(e.export_game_state_json()).state;
const has=(p,n)=>initial.players[p].hand.some(id=>initial.objects[id].name===n);
assert(has(0,"Steel Hellkite")&&has(1,"Silvercoat Lion"),"deterministic starting hands required");
const id=(name)=>Object.values(initial.objects).find(o=>o.name===name).id;
const steel=id("Steel Hellkite"), victim=id("Isamaru, Hound of Konda"), wrong=id("Silvercoat Lion"), spared=id("Zurgo Bellstriker"), spared2=id("Skrelv, Defector Mite");
const casts=[[steel],[victim,wrong],[spared],[spared2]];
for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
let attacked=false, activated=false, xChosen=false, actions=0;
for(;actions<1800;actions++){
  const g=s(), q=g.waiting_for, actor=q.data?.player??q.data?.pending?.[0]?.player;
  assert(actor!=null,JSON.stringify(q));
  if(activated&&xChosen&&g.stack.length===0&&g.objects[victim].zone!=="Battlefield")break;
  const legal=e.get_legal_actions_for_viewer_js(actor).actions;
  const onBoard=n=>g.objects[n]?.zone==="Battlefield";
  let a;
  if(q.type==="Priority"){
    if(attacked&&actor===0&&!activated&&g.players[1].life===35&&onBoard(steel)&&onBoard(victim)){
      a=legal.find(a=>a.type==="ActivateAbility"&&a.data.source_id===steel&&a.data.ability_index===1);
      activated=!!a;
      if(a)console.log("activating X destroy",JSON.stringify(a));
    }
    if(!a&&!activated){
      a=legal.find(a=>a.type==="PlayLand")??legal.find(a=>a.type==="CastSpell"&&casts[actor]?.includes(a.data.object_id));
    }
    a??=legal.find(a=>a.type==="PassPriority");
  }else if(q.type==="DeclareAttackers"){
    const ready=actor===0&&!attacked&&q.data.valid_attacker_ids.includes(steel)&&[victim,wrong,spared,spared2].every(onBoard);
    if(ready){attacked=true;console.log("attack Hellkite",g.turn_number);}
    a={type:"DeclareAttackers",data:{attacks:ready?[[steel,{type:"Player",data:1}]]:[]}};
  }else if(q.type==="DeclareBlockers"){
    a={type:"DeclareBlockers",data:{assignments:[]}};
  }else if(q.type==="ChooseXValue"){
    a={type:"ChooseX",data:{value:1}};
    xChosen=true;
  }else{
    a=legal.find(a=>a.type==="ChooseCommanderZone"||a.type==="SelectCards"||a.type==="ChooseTarget"||a.type==="ChooseReplacement"||a.type==="OrderTriggers")??legal[0];
  }
  assert(a,JSON.stringify({q,legal}));
  submit(actor,a);
}
const g=s();
assert(attacked&&activated&&xChosen,"did not activate Hellkite with X=1");
assert.equal(g.players[1].life,35,"exact Steel Hellkite combat damage");
assert.equal(g.objects[victim].zone,"Graveyard","damaged player's MV1 permanent destroyed");
assert.equal(g.objects[wrong].zone,"Battlefield","damaged player's wrong MV permanent spared");
assert.equal(g.objects[spared].zone,"Battlefield","undamaged opponent's same MV permanent spared");
assert.equal(g.objects[spared2].zone,"Battlefield","second undamaged opponent's same MV permanent spared");
assert.equal(g.objects[steel].zone,"Battlefield");
console.log(JSON.stringify({seed,actions,life:g.players.map(p=>p.life),victim:g.objects[victim].zone,wrong:g.objects[wrong].zone,spared:g.objects[spared].zone,spared2:g.objects[spared2].zone}));
e.clear_game_state();
