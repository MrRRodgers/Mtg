import { readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const [wasmGlue, wasmBytes, database] = process.argv.slice(2);
assert(wasmGlue && wasmBytes && database);
const engine = await import(pathToFileURL(resolve(wasmGlue)).href);
await engine.default({ module_or_path: await WebAssembly.compile(await readFile(wasmBytes)) });
assert(engine.load_card_database(await readFile(database)) > 36_000);
const config = {...engine.getFormatRegistry().find(x => x.format === "Commander").default_config, allow_debug_actions:true};
const makeDeck = (commander, land) => ({commander:[commander],main_deck:Array(99).fill(land),sideboard:[]});
const deck = {commander:["Tinybones, the Pickpocket"],main_deck:["Sadistic Shell Game",...Array(98).fill("Swamp")],sideboard:[]};
const enemies = [makeDeck("Isamaru, Hound of Konda","Plains"),makeDeck("Zurgo Bellstriker","Mountain"),makeDeck("Baral, Chief of Compliance","Island")];
const state = () => JSON.parse(engine.export_game_state_json()).state;
const submit = (p, action) => {
  const r=engine.submit_action(p,action);
  assert.equal(r.status,"applied",JSON.stringify({p,action,status:r.status,error:r.error}));
  return r;
};
const debug = (kind, data) => submit(0,{type:"Debug",data:{type:kind,data}});
const make = (name,owner,zone="Battlefield") => debug("CreateCard",{card_name:name,owner,zone,run_etb:false,nonlegendary:false,creation_kind:"Card",count:1});
function advance(predicate) {
  for(let n=0;n<700;n++){
    const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;
    if(predicate(g,q,p))return g;
    let a;
    if(q.type==="Priority")a={type:"PassPriority"};
    else if(q.type==="DeclareAttackers")a={type:"DeclareAttackers",data:{attacks:[]}};
    else if(q.type==="DeclareBlockers")a={type:"DeclareBlockers",data:{assignments:[]}};
    else if(q.type==="DiscardToHandSize"||q.type==="DiscardChoice")a={type:"SelectCards",data:{cards:q.data.cards.slice(0,q.data.count)}};
    else if(q.type==="OptionalEffectChoice")a={type:"DecideOptionalEffect",data:{accept:false}};
    else throw Error("Unexpected wait "+JSON.stringify(q));
    submit(p,a);
  }
  throw Error("advance exhausted");
}
for(const seats of [3,4]){
  engine.initialize_game({player:deck,opponent:enemies[0],ai_decks:enemies.slice(1,seats-1),ai_difficulties:Array(seats-1).fill("Medium")},6,config,{match_type:"Bo1"},seats,0);
  for(let p=0;p<seats;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
  advance((g,q,p)=>q.type==="Priority"&&p===0&&g.active_player===0&&g.phase==="PreCombatMain"&&!g.stack.length);
  make("Tinybones, the Pickpocket",0);
  make("Isamaru, Hound of Konda",1);
  make("Zurgo Bellstriker",2);
  if(seats===4)make("Baral, Chief of Compliance",3);
  make("Sadistic Shell Game",0,"Hand");
  debug("AddMana",{player_id:0,mana:Array(8).fill("Black")});
  const g=state();
  const target=Object.values(g.objects).find(o=>o.name==="Isamaru, Hound of Konda"&&o.zone==="Battlefield");
  const alternate=Object.values(g.objects).find(o=>o.name==="Zurgo Bellstriker"&&o.zone==="Battlefield");
  const cast=engine.get_legal_actions_for_viewer_js(0).actions.find(a=>a.type==="CastSpell"&&g.objects[a.data.object_id]?.name==="Sadistic Shell Game");
  assert(cast,"actual Shell Game spell is castable");submit(0,cast);
  for(let k=1;k<seats;k++){
    const s=advance((_,q)=>q.type==="ChooseFromZoneChoice");
    assert.equal(s.waiting_for.data.player,k);
    assert(s.waiting_for.data.cards.includes(target.id),"opponent may choose same Isamaru");
    submit(k,{type:"SelectCards",data:{cards:[target.id]}});
  }
  const s=advance((_,q)=>q.type==="ChooseFromZoneChoice");
  assert.equal(s.waiting_for.data.player,0);
  assert.equal(s.waiting_for.data.count,1);
  assert(s.waiting_for.data.cards.includes(target.id));assert(s.waiting_for.data.cards.includes(alternate.id));
  assert.equal(s.waiting_for.data.prior_choices.length,seats-1);
  assert(s.waiting_for.data.prior_choices.every(q=>q.chosen.id===target.id&&q.chosen.public_name==="Isamaru, Hound of Konda"));
  console.log("REAL_SHELL_CHOICE",seats,JSON.stringify(s.waiting_for),"alternate",alternate.id);
  const exported=engine.export_game_state_json();
  const out=`client/e2e/fixtures/sadisticShellChoice-${seats}.json.gz`;
  await writeFile(out,gzipSync(exported));
  // The snapshot must remain actionable in the exact same engine.
  engine.restore_game_state(exported);engine.resume_restored_game_state();
  assert.equal(state().waiting_for.type,"ChooseFromZoneChoice");
  submit(0,{type:"SelectCards",data:{cards:[alternate.id]}});
  const finished=state();
  assert.equal(finished.objects[target.id].zone,"Graveyard");
  assert.equal(finished.objects[alternate.id].zone,"Graveyard");
  console.log("REAL_SHELL_RESOLUTION",seats,target.id,alternate.id);
}
