/** Exact packaged rules engine + database, four legal Commander decks. The
 * stale annotation can be corrected only after testing both anchor choices
 * in a real match, including each opponent's separate beginning of combat. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const [js, wasm, db] = process.argv.slice(2);
assert(js && wasm && db);
const e = await import(pathToFileURL(resolve(js)).href);
await e.default({ module_or_path: await WebAssembly.compile(await readFile(wasm)) });
assert(e.load_card_database(await readFile(db)) > 36_000);
const config=e.getFormatRegistry().find(x=>x.format==="Commander").default_config;
const deck=(commander,land,cards=[])=>({commander:[commander],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const commanderNames=["Isamaru, Hound of Konda","Skrelv, Defector Mite","Zurgo Bellstriker","Kytheon, Hero of Akros"];
const decks=[deck(commanderNames[0],"Plains",["Citadel Siege"]),deck(commanderNames[1],"Plains"),deck(commanderNames[2],"Mountain"),deck(commanderNames[3],"Plains")];
const s=()=>e.get_game_state().state, save=()=>JSON.parse(e.export_game_state_json()).state;
const submit=(actor,action)=>{
  const r=e.submit_action(actor,action);
  assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));
};

for(const mode of ["Dragons","Khans"]){
  const seed=593;
  e.clear_game_state();
  e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
  const initial=save(), id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
  const siege=id("Citadel Siege"), creatures=commanderNames.map(id);
  assert(initial.players[0].hand.includes(siege),"seed must start with Citadel Siege");
  const casts=creatures.map(id=>[id]); casts[0].push(siege);
  for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
  let choseMode=false, combat=null, actions=0;
  const results=[];
  const finishCombat=(g)=>{
    const {active,turn,expected,targeted,powerBefore,tappedBefore}=combat;
    const tappedAfter=creatures.map(id=>g.objects[id].tapped);
    if(mode==="Dragons"){
      for(const [p,id] of creatures.entries()) assert.equal(g.objects[id].tapped,(expected&&p===active)||tappedBefore[p],`${mode} turn ${turn}: only the active opponent's selected creature taps`);
    }else{
      assert.equal(g.objects[creatures[0]].power,powerBefore+(expected?2:0),`${mode} turn ${turn}: put two counters only on own turn`);
      assert(creatures.every(id=>!g.objects[id].tapped));
      for(const [p,id] of creatures.entries()) if(p!==0) assert.equal(g.objects[id].power, combat.powersBefore[p]);
    }
    // The engine auto-targets when there is exactly one legal target.
    const fired = mode === "Dragons" ? tappedAfter.some((t,p) => t && !tappedBefore[p])
      : g.objects[creatures[0]].power !== powerBefore;
    assert.equal(fired,expected,`exactly the licensed trigger fires during seat ${active} combat`);
    results.push({turn,active,targeted:fired});
    combat=null;
  }
  for(;actions<1400;actions++){
    const g=s(), q=g.waiting_for, actor=q.data?.player??q.data?.pending?.[0]?.player;
    if(combat&&g.phase!=="BeginCombat") finishCombat(g);
    if(results.length===4)break;
    assert(actor!=null,JSON.stringify(q));
    const legal=e.get_legal_actions_for_viewer_js(actor).actions;
    const onBoard=n=>g.objects[n]?.zone==="Battlefield";
    if(choseMode&&onBoard(siege)&&creatures.every(onBoard)&&g.phase==="BeginCombat"&&!combat){
      combat={turn:g.turn_number,active:g.active_player,expected:mode==="Dragons"?g.active_player!==0:g.active_player===0,targeted:false,powerBefore:g.objects[creatures[0]].power,tappedBefore:creatures.map(id=>g.objects[id].tapped),powersBefore:creatures.map(id=>g.objects[id].power)};
    }
    let a;
    if(q.type==="Priority"){
      a=legal.find(a=>a.type==="PlayLand")??legal.find(a=>a.type==="CastSpell"&&casts[actor]?.includes(a.data.object_id)&&
        (a.data.object_id!==siege||creatures.every(onBoard)));
      a??=legal.find(a=>a.type==="PassPriority");
    }else if(q.type==="DeclareAttackers"){
      a={type:"DeclareAttackers",data:{attacks:[]}};
    }else if(q.type==="DeclareBlockers"){
      a={type:"DeclareBlockers",data:{assignments:[]}};
    }else if(q.type==="NamedChoice"&&actor===0&&!choseMode){
      assert(JSON.stringify(q.data.choice_type).includes(mode),JSON.stringify(q));
      a={type:"ChooseOption",data:{choice:mode}}; choseMode=true;
    }else if(q.type==="TriggerTargetSelection"&&actor===0){
      assert(combat&&combat.expected&&!combat.targeted,JSON.stringify({mode,combat,q}));
      const target=creatures[mode==="Dragons"?combat.active:0];
      const targets=legal.filter(a=>a.type==="ChooseTarget").map(a=>a.data.target?.Object);
      assert.deepEqual(targets,[target],`${mode} active seat ${combat.active}: exact legal target set`);
      a=legal.find(a=>a.type==="ChooseTarget"&&a.data.target?.Object===target);
      combat.targeted=!!a;
    }else{
      a=legal.find(a=>["ChooseCommanderZone","SelectCards","ChooseTarget","ChooseReplacement","OrderTriggers"].includes(a.type))??legal[0];
    }
    assert(a,JSON.stringify({q,legal}));
    submit(actor,a);
  }
  assert(choseMode);
  assert.equal(results.length,4);
  assert.deepEqual(results.map(r=>r.active).sort(),[0,1,2,3],"one full round, all different seats");
  assert.equal(results.filter(r=>r.targeted).length,mode==="Dragons"?3:1);
  console.log(JSON.stringify({seed,mode,actions,results}));
}
e.clear_game_state();
