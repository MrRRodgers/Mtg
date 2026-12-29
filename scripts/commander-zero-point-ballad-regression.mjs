/** Zero Point Ballad uses the same typed destruction-result binding in an
 * X-dependent instruction. CR 400.7j, 608.2d, 903.9a. Two real matches
 * verify the X >= 6 gate and life payment, and any-owner graveyard scope. */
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
const decks=[
 deck("Yargle, Glutton of Urborg","Swamp",["Zero Point Ballad",...killCards]),
 deck("Isamaru, Hound of Konda","Plains"),
 deck("Zurgo Bellstriker","Mountain"),
 deck("Toski, Bearer of Secrets","Forest"),
];
const seed=14;
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const s=()=>e.get_game_state().state;
const submit=(actor,action)=>{
 const r=e.submit_action(actor,action);
 assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));
};
for(const x of [5,6]){
 e.clear_game_state();
 e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
 const initial=exact();
 const id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
 const spell=id("Zero Point Ballad"), creatures=decks.map(d=>id(d.commander[0]));
 const [own,old,chosen,indestructible]=creatures;
 const killers=killCards.map(id);
 assert(initial.players[0].hand.includes(spell),"seed must hold Zero Point Ballad");
 assert(initial.players[0].hand.some(id=>killers.includes(id)),"seed has pre-wipe removal");
 for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
 let removedOld=false,castWipe=false,selected=false,actions=0,offered=[],lifeBefore;
 for(;actions<2000;actions++){
  const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
  const zone=id=>g.objects[id]?.zone;
  assert(actor!=null,JSON.stringify(q));
  if(castWipe&&g.stack.length===0&&q.type==="Priority"&&zone(spell)!=="Stack")break;
  const legal=e.get_legal_actions_for_viewer_js(actor).actions;
  let a;
  if(q.type==="Priority"){
   a=legal.find(a=>a.type==="PlayLand");
   if(!a&&actor===0){
    if(zone(old)==="Battlefield"&&!removedOld){
     a=legal.find(a=>a.type==="CastSpell"&&killers.includes(a.data.object_id));
     if(a)removedOld=true;
    }
    if(!a&&removedOld&&zone(old)==="Graveyard")
      a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===own);
    if(!a&&!castWipe&&removedOld&&zone(old)==="Graveyard"&&[own,chosen,indestructible].every(n=>zone(n)==="Battlefield")&&Object.values(g.objects).filter(o=>o.zone==="Battlefield"&&o.controller===0&&o.name==="Swamp"&&!o.tapped).length>=x+1){
      a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===spell);
      if(a){castWipe=true;lifeBefore=exact().players[0].life;}
    }
   }else if(!a&&actor!==0&&!castWipe){
    a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===creatures[actor]);
   }
   a??=legal.find(a=>a.type==="PassPriority");
  }else if(q.type==="ChooseXValue"&&actor===0){
   assert(castWipe);
   a={type:"ChooseX",data:{value:x}};
  }else if(q.type==="DeclareAttackers"){
   // Toski must attack each combat if able. Honor the real combat constraint.
   const attacks=actor===3&&q.data.valid_attacker_ids.includes(indestructible)
      ? [[indestructible,{type:"Player",data:1}]] : [];
   a={type:"DeclareAttackers",data:{attacks}};
  }else if(q.type==="DeclareBlockers"){
   a={type:"DeclareBlockers",data:{assignments:[]}};
  }else if(q.type==="TargetSelection"&&actor===0&&!castWipe&&removedOld){
   a=legal.find(a=>a.type==="ChooseTarget"&&a.data.target?.Object===old);
  }else if(q.type==="EffectZoneChoice"&&actor===0&&castWipe){
   assert(x>=6&&!selected,"exactly one mandatory post-wipe selection only at X>=6");
   offered=[...q.data.cards].sort((a,b)=>a-b);
   assert.deepEqual(offered,[own,chosen].sort((a,b)=>a-b),"only this wipe's actual creature-card graveyard arrivals");
   const before=exact();
   assert.equal(before.objects[indestructible].zone,"Battlefield");
   assert.equal(before.objects[old].zone,"Graveyard");
   assert.equal(before.objects[chosen].zone,"Graveyard","commanders are eligible before SBA selection");
   a={type:"SelectCards",data:{cards:[chosen]}};
   selected=true;
  }else if(q.type==="CommanderZoneChoice"){
   assert(!castWipe||x<6||selected,"commander SBA must not intervene before reanimation");
   a=legal.find(a=>a.type==="DecideOptionalEffect"&&a.data.accept===false);
  }else{
   a=legal.find(a=>["ChooseTarget","ChooseManaColor","ChooseReplacement","OrderTriggers","SelectCards","ChooseOption"].includes(a.type))??legal[0];
  }
  assert(a,JSON.stringify({q,legal,x,removedOld,castWipe,selected,actions}));
  submit(actor,a);
 }
 const final=exact();
 assert(castWipe&&actions<2000,JSON.stringify({x,actions,removedOld,castWipe,selected}));
 assert.equal(final.objects[spell].zone,"Graveyard");
 assert.equal(final.players[0].life,lifeBefore-x,"life loss equals chosen X");
 if(x>=6){
   assert(selected,"must perform mandatory graveyard choice");
   const o=final.objects[chosen];
   assert.equal(o.zone,"Battlefield");
   assert.equal(o.controller,0);
   assert.equal(o.owner,2);
   assert(o.color.includes("Red")&&!o.color.includes("Black"),JSON.stringify(o.color));
   assert.equal(final.objects[old].zone,"Graveyard");
   assert.equal(final.objects[own].zone,"Graveyard");
   assert.equal(final.objects[indestructible].zone,"Battlefield");
 } else {
   assert(!selected,"X below threshold does not offer reanimation");
   for(const id of [old,own,chosen]) assert.equal(final.objects[id].zone,"Graveyard");
   assert.equal(final.objects[indestructible].zone,"Battlefield");
 }
 console.log(JSON.stringify({seed,x,actions,offered,returned:x>=6?final.objects[chosen].name:null,spell:final.objects[spell].zone}));
}
e.clear_game_state();
