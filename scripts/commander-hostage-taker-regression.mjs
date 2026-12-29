/** Actual four-seat Commander package. Verify temporary linked exile, retention
 * of cast permission while the victim is exiled, paid cast with the wrong
 * mana color, and the return when the host leaves before the cast. */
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
const killCards=["Murder","Hero's Downfall","Infernal Grasp","Cast Down","Heartless Act"];
const p0={commander:["Sygg, River Cutthroat"],main_deck:["Hostage Taker",...killCards,...Array(46).fill("Island"),...Array(47).fill("Swamp")],sideboard:[]};
const decks=[p0,deck("Isamaru, Hound of Konda","Plains"),deck("Zurgo Bellstriker","Mountain"),deck("Skrelv, Defector Mite","Plains")];
const start=seed=>{
 e.clear_game_state(); e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
 return JSON.parse(e.export_game_state_json()).state;
};
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const s=()=>e.get_game_state().state;
const submit=(actor,action)=>{
 const r=e.submit_action(actor,action);
 assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));
};
const seed=14;
for(const castVictim of [false,true]){
 const initial=start(seed);
 const id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
 const host=id("Hostage Taker"), victim=id("Isamaru, Hound of Konda");
 assert(initial.players[0].hand.includes(host),"deterministic Hostage Taker opening hand");
 const killers=killCards.map(id);
 const commanders=decks.slice(1).map(d=>id(d.commander[0]));
 for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
 let exiled=false,cast=false,removed=false,selected=false,actions=0,exiledTurn,actionTurn;
 for(;actions<2000;actions++){
  const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
  const zone=id=>g.objects[id]?.zone;
  assert(actor!=null,JSON.stringify(q));
  if(zone(host)==="Battlefield"&&zone(victim)==="Exile"&&q.type==="Priority"&&g.stack.length===0&&!exiled){
   const o=exact().objects[victim];
   console.log({castVictim,permission:o.casting_permissions});
   assert(o.casting_permissions?.some(p=>p.type==="PlayFromExile"),"victim must have casting permission");
   assert(o.casting_permissions?.some(p=>p.mana_spend_permission==="AnyTypeOrColor"),"must permit any mana");
   exiled=true;
   exiledTurn=exact().turn_number;
  }
  if(removed&&g.stack.length===0&&q.type==="Priority"&&zone(host)==="Graveyard")break;
  const legal=e.get_legal_actions_for_viewer_js(actor).actions;
  let a;
  if(q.type==="Priority"){
   a=legal.find(a=>a.type==="PlayLand");
   if(!a&&actor===0){
    if(!exiled&&zone(victim)==="Battlefield")a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===host);
    else if(exiled&&g.turn_number>exiledTurn&&castVictim&&!cast){
     a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===victim);
     if(a){cast=true;actionTurn=exact().turn_number;}
    }else if(exiled&&g.turn_number>exiledTurn&&(!castVictim||cast&&zone(victim)==="Battlefield")){
     a=legal.find(a=>a.type==="CastSpell"&&killers.includes(a.data.object_id));
     if(a){removed=true;if(!castVictim)actionTurn=exact().turn_number;}
    }
   }
   if(!a&&actor!==0)a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===commanders[actor-1]);
   a??=legal.find(a=>a.type==="PassPriority");
  }else if(q.type==="DeclareAttackers"){
   a={type:"DeclareAttackers",data:{attacks:[]}};
  }else if(q.type==="DeclareBlockers"){
   a={type:"DeclareBlockers",data:{assignments:[]}};
  }else if(q.type==="TriggerTargetSelection"&&actor===0&&!exiled){
   const actions=legal.filter(a=>a.type==="ChooseTarget"&&a.data.target?.Object!==undefined);
   assert(!actions.some(a=>a.data.target.Object===host),"another, not self");
   a=actions.find(a=>a.data.target.Object===victim);
   assert(a,JSON.stringify({q,legal}));
   selected=true;
  }else if(q.type==="TargetSelection"&&actor===0&&removed){
   a=legal.find(a=>a.type==="ChooseTarget"&&a.data.target?.Object===host);
  }else if(q.type==="CommanderZoneChoice"){
   // CR 903.9a: victim's owner declines the command zone move, keeping the
   // victim in exile for the Hostage Taker's actual duration.
   assert.equal(q.data.commander_id,victim);
   a=legal.find(a=>a.type==="DecideOptionalEffect"&&a.data.accept===false);
   assert(a,JSON.stringify({q,legal}));
  }else{
   a=legal.find(a=>["ChooseTarget","ChooseManaColor","ChooseReplacement","OrderTriggers","SelectCards","ChooseOption"].includes(a.type))??legal[0];
  }
  assert(a,JSON.stringify({q,legal,castVictim,exiled,cast,removed,actions}));
  submit(actor,a);
 }
 const final=exact();
 assert(exiled&&selected&&removed&&actions<2000,JSON.stringify({castVictim,actions,selected,exiled,cast,removed}));
 assert(actionTurn>exiledTurn,"permission persists into a subsequent turn");
 assert.equal(final.objects[host].zone,"Graveyard");
 assert.equal(final.objects[victim].zone,"Battlefield");
 assert.equal(final.objects[victim].controller,castVictim?0:1);
 assert.deepEqual(final.objects[victim].casting_permissions??[],[],"permission cleared on exit from exile");
 console.log(JSON.stringify({seed,castVictim,actions,exiledTurn,actionTurn,victimController:final.objects[victim].controller}));
}
e.clear_game_state();
