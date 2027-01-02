/** CR 603.4, 611.2c/d, 613.1d/7b, 514.2: exact four-seat metalcraft
 * intervening-if and snapshot lifetime, including removal during resolution. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const [js,wasm,db]=process.argv.slice(2);assert(js&&wasm&&db);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36_000);
const config=e.getFormatRegistry().find(x=>x.format==="Commander").default_config;
const deck=(commander,land,cards=[])=>({commander:[commander],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const artifacts=["Sol Ring","Arcane Signet","Wayfarer's Bauble","Welding Jar","Lotus Petal","Tormod's Crypt","Mishra's Bauble","Spellbook","Memnite","Ornithopter","Darksteel Relic"];
const late=["Ambush Viper","Wolfir Avenger","Yeva, Nature's Herald","Nightpack Ambusher","Skylasher","Boon Satyr","Pouncing Cheetah"];
const kill=["Naturalize","Return to Nature","Nature's Claim","Krosan Grip","Wilt","Broken Wings"];
const baseDecks=[deck("Talrand, Sky Summoner","Island",["Vedalken Humiliator",...artifacts]),deck("Goreclaw, Terror of Qal Sisma","Forest",kill),deck("Yargle, Glutton of Urborg","Swamp"),deck("Kura, the Boundless Sky","Forest")];
let decks=baseDecks;
const exact=()=>JSON.parse(e.export_game_state_json()).state,s=()=>e.get_game_state().state;
const start=seed=>{e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);return exact();};
const submit=(actor,action)=>{const r=e.submit_action(actor,action);assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));};
for(const branch of process.env.HUMILIATOR_BRANCH?[process.env.HUMILIATOR_BRANCH]:["two","before","after"]){
 const seed=Number(process.env.HUMILIATOR_SEED??(branch==="after"?55:10));
 decks=branch==="after"?[...baseDecks.slice(0,3),deck("Kura, the Boundless Sky","Forest",late)]:baseDecks;
 const initial=start(seed),id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
 const hum=id("Vedalken Humiliator"),art=artifacts.map(id),removal=kill.map(id),foes=decks.slice(1).map(d=>id(d.commander[0])),lateIds=branch==="after"?late.map(id):[];
 for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
 let attacked=false,attackTurn,triggerSeen=false,destroyed,removalCast=false,removalResolved=false,affected=false,lateCast,lateResolved=false,actions=0;
 for(;actions<3000;actions++){
  const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player,zone=id=>g.objects[id]?.zone;
  assert(actor!=null,JSON.stringify(q));
  const onBoard=art.filter(n=>zone(n)==="Battlefield");
  const triggerStack=g.stack.some(x=>x.source_id===hum);
  const shrunk=foes.every(n=>g.objects[n].power===1&&g.objects[n].toughness===1);
  if(attacked&&triggerStack)triggerSeen=true;
  if(attacked&&shrunk){affected=true;assert.equal(branch,"after","only intact metalcraft at resolution shrinks opponents");assert(!g.objects[foes[2]].keywords.includes("Flying"),"Kura loses flying");assert.equal(g.objects[hum].power,3,"own creatures do not shrink");}
  if(lateCast&&!lateResolved&&zone(lateCast)==="Battlefield"){lateResolved=true;assert(g.objects[lateCast].power>1,"newly entering creature is outside frozen recipient population");assert(shrunk,"previous recipients stay affected");}
  if(removalCast&&!removalResolved&&zone(destroyed)==="Graveyard"){
   removalResolved=true;
   if(branch==="after")assert(shrunk,"effect persists after artifact count drops below three");
  }
  if(attacked&&g.turn_number>attackTurn&&q.type==="Priority"&&g.stack.length===0)break;
  const legal=e.get_legal_actions_for_viewer_js(actor).actions;
  let a;
  if(q.type==="Priority"){
   a=legal.find(a=>a.type==="PlayLand");
   if(!a&&actor===0&&!attacked){
    a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===hum);
    if(!a&&onBoard.length<(branch==="two"?2:3))a=legal.find(a=>a.type==="CastSpell"&&art.includes(a.data.object_id));
   }
   if(!a&&actor!==0&&!attacked)a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===foes[actor-1]);
   if(!a&&actor===1&&attacked&&branch!=="two"&&!removalCast&&triggerSeen&&((branch==="before"&&triggerStack)||(branch==="after"&&!triggerStack&&shrunk))){
    a=legal.find(a=>a.type==="CastSpell"&&removal.includes(a.data.object_id));
    if(a){removalCast=true;destroyed=onBoard.find(n=>g.objects[n].name!=="Darksteel Relic");assert(destroyed);}
   }
   if(!a&&actor===3&&branch==="after"&&removalResolved&&!lateCast){a=legal.find(a=>a.type==="CastSpell"&&lateIds.includes(a.data.object_id));if(a)lateCast=a.data.object_id;}
   a??=legal.find(a=>a.type==="PassPriority");
  }else if(q.type==="DeclareAttackers"){
   let attacks=[];
   if(actor===0&&!attacked&&q.data.valid_attacker_ids.includes(hum)&&foes.every(n=>zone(n)==="Battlefield")&&onBoard.length===(branch==="two"?2:3)){
    const g0=exact();
    assert.equal(g0.objects[hum].power,3);assert(foes.every(n=>g0.objects[n].power>1));
    attacks=[[hum,{type:"Player",data:1}]];
    attacked=true;attackTurn=g.turn_number;
   }
   a={type:"DeclareAttackers",data:{attacks}};
  }else if(q.type==="DeclareBlockers")a={type:"DeclareBlockers",data:{assignments:[]}};
  else if(q.type==="TargetSelection"&&actor===1&&removalCast&&!removalResolved)a=legal.find(a=>a.type==="ChooseTarget"&&a.data.target?.Object===destroyed);
  else if(q.type==="CommanderZoneChoice")a=legal.find(a=>a.type==="DecideOptionalEffect"&&a.data.accept===false);
  else a=legal.find(a=>["ChooseTarget","ChooseManaColor","ChooseReplacement","OrderTriggers","SelectCards","ChooseOption"].includes(a.type))??legal[0];
  assert(a,JSON.stringify({q,legal,seed,branch,attacked,triggerSeen,removalCast,actions}));
  submit(actor,a);
 }
 const final=exact();
 assert(attacked&&actions<3000,JSON.stringify({seed,branch,attacked,triggerSeen,removalCast,actions}));
 assert.equal(triggerSeen,branch!=="two");
 assert.equal(removalResolved,branch!=="two");
 assert.equal(affected,branch==="after");
 assert.equal(lateResolved,branch==="after");
 assert(final.objects[foes[2]].keywords.includes("Flying"),"Kura regains flying");
 for(const n of foes)assert(final.objects[n].power>1&&final.objects[n].toughness>1,"base characteristics restored after cleanup");
 console.log(JSON.stringify({seed,branch,actions,triggerSeen,affected,removalResolved,lateResolved,attackTurn}));
}
e.clear_game_state();
