/** The exact browser engine's declared-player aggregate, all mode positions,
 * and kicker selection in genuine four-player matches. No state mutation.
 * CR 601.2b, 608.2c, 700.2, 702.33, 701.12. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const [js,wasm,db]=process.argv.slice(2);
assert(js&&wasm&&db);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36_000);
const config=e.getFormatRegistry().find(x=>x.format==="Commander").default_config;
const deck=(commander,land,cards=[])=>({commander:[commander],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const blackCreatures=["Walking Corpse","Diregraf Ghoul","Typhoid Rats","Black Cat","Dusk Legion Zealot"];
const decks=[
 deck("Goreclaw, Terror of Qal Sisma","Forest",["Inscription of Abundance"]),
 deck("Yargle, Glutton of Urborg","Swamp",blackCreatures),
 deck("Isamaru, Hound of Konda","Plains"),
 deck("Kura, the Boundless Sky","Forest"),
];
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const s=()=>e.get_game_state().state;
const start=seed=>{
 e.clear_game_state();
 e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
 return exact();
};
let seed=Number(process.env.INSCRIPTION_SEED??0);
if(!seed){
 for(let i=1;i<=100;i++){
   const g=start(i);
   const h0=g.players[0].hand.map(id=>g.objects[id].name);
   const h1=g.players[1].hand.map(id=>g.objects[id].name);
   if(h0.includes("Inscription of Abundance")&&h1.some(n=>blackCreatures.includes(n))){
    seed=i;console.log({seed,opening:h1});break;
   }
 }
}
assert(seed,"deterministic hand fixture");
const submit=(actor,action)=>{
 const r=e.submit_action(actor,action);
 assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));
};
for(const kicked of [false,true]){
 const initial=start(seed);
 const id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
 const spell=id("Inscription of Abundance"), [own,yargle,foe,other]=decks.map(d=>id(d.commander[0]));
 const small=blackCreatures.map(id).find(x=>initial.players[1].hand.includes(x));
 assert(initial.players[0].hand.includes(spell)&&small);
 for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
 let cast=false,elected=false,decided=false,actions=0,targets=[],lifeBefore,ownBefore;
 for(;actions<2000;actions++){
  const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
  const zone=id=>g.objects[id]?.zone;
  assert(actor!=null,JSON.stringify(q));
  if(cast&&g.stack.length===0&&q.type==="Priority"&&zone(spell)!=="Stack")break;
  const legal=e.get_legal_actions_for_viewer_js(actor).actions;
  let a;
  if(q.type==="Priority"){
   a=legal.find(a=>a.type==="PlayLand");
   if(!a&&actor===0){
    a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===own);
    if(!a&&!cast&&[own,yargle,foe,other,small].every(n=>zone(n)==="Battlefield")&&g.objects[own].power===4&&g.objects[yargle].power===9&&Object.values(g.objects).filter(o=>o.zone==="Battlefield"&&o.controller===0&&o.name==="Forest"&&!o.tapped).length>=5){
     a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===spell);
     if(a){cast=true;const before=exact();lifeBefore=before.players.map(p=>p.life);ownBefore=before.objects[own].damage_marked;}
    }
   }else if(!a&&actor!==0){
    a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===[own,yargle,foe,other][actor]);
    if(!a&&actor===1)a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===small);
   }
   a??=legal.find(a=>a.type==="PassPriority");
  }else if(q.type==="DeclareAttackers"){
   a={type:"DeclareAttackers",data:{attacks:[]}};
  }else if(q.type==="DeclareBlockers"){
   a={type:"DeclareBlockers",data:{assignments:[]}};
  }else if(q.type==="OptionalCostChoice"&&actor===0&&cast){
   assert(!decided,"exactly one kicker choice");
   a={type:"DecideOptionalCost",data:{index:kicked?0:1}};
   decided=true;
  }else if(q.type==="ModeChoice"&&actor===0&&cast){
   assert(decided&&!elected,"mode choice follows kicker");
   // Prove the engine exposes the modes in printed order. Three modes are
   // not legal without kicker; a duplicate mode is never permitted.
   const invalid=kicked?[1,1]:[0,1];
   const rejected=e.submit_action(actor,{type:"SelectModes",data:{indices:invalid}});
   assert.notEqual(rejected.status,"applied","illegal mode combination must fail");
   a={type:"SelectModes",data:{indices:kicked?[0,1,2]:[1]}};
   elected=true;
  }else if(q.type==="TargetSelection"&&actor===0&&cast){
   const target= kicked?[{Object:yargle},{Player:1},{Object:own},{Object:foe}][targets.length]:{Player:1};
   const action=legal.find(a=>a.type==="ChooseTarget"&&JSON.stringify(a.data.target)===JSON.stringify(target));
   assert(action,JSON.stringify({q,legal,targets,target}));
   a=action;
   targets.push(target);
  }else if(q.type==="CommanderZoneChoice"){
   a=legal.find(a=>a.type==="DecideOptionalEffect"&&a.data.accept===false);
  }else{
   a=legal.find(a=>["ChooseTarget","ChooseManaColor","ChooseReplacement","OrderTriggers","SelectCards","ChooseOption"].includes(a.type))??legal[0];
  }
  assert(a,JSON.stringify({q,legal,kicked,cast,elected,actions}));
  submit(actor,a);
 }
 const final=exact();
 assert(cast&&decided&&elected&&actions<2000,JSON.stringify({kicked,actions,cast,decided,elected}));
 assert.equal(targets.length,kicked?4:1);
 assert.equal(final.objects[spell].zone,"Graveyard");
 assert.deepEqual(final.players.map(p=>p.life),lifeBefore.map((n,p)=>n+(p===1?(kicked?11:9):0)),"target player only gains greatest power, after counters");
 assert.equal(final.objects[yargle].power,kicked?11:9);
 assert.equal(final.objects[yargle].counters.P1P1??0,kicked?2:0);
 assert.equal(final.objects[foe].zone,kicked?"Graveyard":"Battlefield");
 assert.equal(final.objects[own].damage_marked,ownBefore+(kicked?2:0));
 assert.equal(final.objects[small].zone,"Battlefield");
 assert.equal(final.objects[other].zone,"Battlefield");
 console.log(JSON.stringify({seed,kicked,actions,targets,gain:final.players[1].life-lifeBefore[1],fightTarget:final.objects[foe].zone,ownDamage:final.objects[own].damage_marked}));
}
e.clear_game_state();
