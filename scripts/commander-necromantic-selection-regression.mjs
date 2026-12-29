/** Actual four-player Commander sample, no state mutation: CR 400.3,
 * 400.7j, 608.2d, 611.2e, 903.9a. Only creature cards put in any graveyard
 * by this wipe may return; the chosen card enters under the caster with
 * black and Zombie added while the spell exiles itself, even with no choice. */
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
 deck("Yargle, Glutton of Urborg","Swamp",["Necromantic Selection",...killCards]),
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
for(const empty of [false,true]){
 e.clear_game_state();
 e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
 const initial=exact();
 const id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
 const spell=id("Necromantic Selection"), creatures=decks.map(d=>id(d.commander[0]));
 const [own,old,chosen,indestructible]=creatures;
 const killers=killCards.map(id);
 assert(initial.players[0].hand.includes(spell),"seed must hold Necromantic Selection");
 assert(initial.players[0].hand.some(id=>killers.includes(id)),"seed has pre-wipe removal");
 for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
 let removedOld=false,castWipe=false,selected=false,actions=0,offered=[];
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
    if(!empty&&zone(old)==="Battlefield"&&!removedOld){
     a=legal.find(a=>a.type==="CastSpell"&&killers.includes(a.data.object_id));
     if(a)removedOld=true;
    }
    if(!a&&!empty&&removedOld&&zone(old)==="Graveyard")
      a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===own);
    if(!a&&!castWipe&&(empty||removedOld&&zone(old)==="Graveyard"&&[own,chosen,indestructible].every(n=>zone(n)==="Battlefield"))){
      a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===spell);
      if(a)castWipe=true;
    }
   }else if(!a&&actor!==0&&!empty&&!castWipe){
    a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===creatures[actor]);
   }
   a??=legal.find(a=>a.type==="PassPriority");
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
   assert(!empty&&!selected,"exactly one mandatory post-wipe selection");
   offered=[...q.data.cards].sort((a,b)=>a-b);
   assert.deepEqual(offered,[own,chosen].sort((a,b)=>a-b),"only this wipe's actual creature-card graveyard arrivals");
   const before=exact();
   assert.equal(before.objects[indestructible].zone,"Battlefield");
   assert.equal(before.objects[old].zone,"Graveyard");
   assert.equal(before.objects[chosen].zone,"Graveyard","commanders are eligible before SBA selection");
   a={type:"SelectCards",data:{cards:[chosen]}};
   selected=true;
  }else if(q.type==="CommanderZoneChoice"){
   assert(!castWipe||selected,"commander SBA must not intervene before reanimation");
   a=legal.find(a=>a.type==="DecideOptionalEffect"&&a.data.accept===false);
  }else{
   a=legal.find(a=>["ChooseTarget","ChooseManaColor","ChooseReplacement","OrderTriggers","SelectCards","ChooseOption"].includes(a.type))??legal[0];
  }
  assert(a,JSON.stringify({q,legal,empty,removedOld,castWipe,selected,actions}));
  submit(actor,a);
 }
 const final=exact();
 assert(castWipe&&actions<2000,JSON.stringify({empty,actions,removedOld,castWipe,selected}));
 assert.equal(final.objects[spell].zone,"Exile","always exile the resolving spell");
 if(!empty){
   assert(selected,"must perform mandatory graveyard choice");
   const o=final.objects[chosen];
   assert.equal(o.zone,"Battlefield");
   assert.equal(o.controller,0);
   assert.equal(o.owner,2);
   assert(o.color.includes("Black")&&o.color.includes("Red"),JSON.stringify(o.color));
   assert.deepEqual([...o.card_types.subtypes].sort(),["Orc","Warrior","Zombie"].sort(),JSON.stringify(o.card_types));
   assert(o.card_types.core_types.includes("Creature")&&o.card_types.supertypes.includes("Legendary"),JSON.stringify(o.card_types));
   assert.equal(final.objects[old].zone,"Graveyard");
   assert.equal(final.objects[own].zone,"Graveyard");
   assert.equal(final.objects[indestructible].zone,"Battlefield");
 }
 console.log(JSON.stringify({seed,empty,actions,offered,returned:empty?null:final.objects[chosen].name,spell:final.objects[spell].zone}));
}
e.clear_game_state();
