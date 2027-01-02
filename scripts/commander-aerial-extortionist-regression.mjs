/** Verify actual cast-origin and player restrictions using complete legal
 * Commander matches and the packaged game entry point, not injected state. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const [js, wasm, db] = process.argv.slice(2); assert(js && wasm && db);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({ module_or_path: await WebAssembly.compile(await readFile(wasm)) });
assert(e.load_card_database(await readFile(db))>36_000);
const config=e.getFormatRegistry().find(x=>x.format==="Commander").default_config;
const deck=(commander,land,cards=[])=>({commander:[commander],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const decks=[
    deck("Isamaru, Hound of Konda","Plains",["Aerial Extortionist"]),
    deck("Skrelv, Defector Mite","Plains",["Ornithopter"]),
    deck("Zurgo Bellstriker","Mountain",["Memnite","Goblin Guide","Goblin Arsonist","Goblin Balloon Brigade","Goblin Motivator","Raging Goblin","Monastery Swiftspear","Fanatical Firebrand","Mogg Fanatic","Frenzied Goblin","Scorch Spitter","Foundry Street Denizen"]),
    deck("Kytheon, Hero of Akros","Plains"),
];
const seed=593;
const s=()=>e.get_game_state().state, save=()=>JSON.parse(e.export_game_state_json()).state;
const submit=(actor,action)=>{
    const r=e.submit_action(actor,action);
    assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));
};
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
const initial=save();
assert([[0,"Aerial Extortionist"],[1,"Ornithopter"]].every(([p,n])=>initial.players[p].hand.some(id=>initial.objects[id].name===n)) && initial.players[2].hand.some(id=>initial.objects[id].name!=="Mountain"),"seed must produce expected opening hands");
const id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
const bird=id("Aerial Extortionist"), own=id("Isamaru, Hound of Konda"), skrelv=id("Skrelv, Defector Mite"), zurgo=id("Zurgo Bellstriker"), thopter=id("Ornithopter"), memnite=initial.players[2].hand.find(id=>initial.objects[id].name!=="Mountain");
for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
let pending=null, actions=0;
const completed=[];
const desired=[
  {actor:1,id:thopter,origin:"Hand",draws:0},
  {actor:0,id:bird,origin:"Hand",draws:0},
  {actor:1,id:thopter,origin:"Exile",draws:1},
  {actor:1,id:skrelv,origin:"Command",draws:1},
  {actor:2,id:memnite,origin:"Hand",draws:0},
  {actor:2,id:zurgo,origin:"Command",draws:1},
  {actor:0,id:own,origin:"Command",draws:0},
];
const handSize=()=>save().players[0].hand.length;
for(;actions<2400;actions++){
   const g=s(), q=g.waiting_for, actor=q.data?.player??q.data?.pending?.[0]?.player;
   if(pending&&g.stack.length===0&&g.objects[pending.id].zone==="Battlefield"&&q.type==="Priority"){
      const delta=handSize()-pending.hand+((pending.actor===0&&pending.origin==="Hand")?1:0);
      assert.equal(delta,pending.draws,JSON.stringify({pending,delta}));
      if(pending.id===bird){assert.equal(g.objects[thopter].zone,"Exile");}
      completed.push({id:pending.id,origin:pending.origin,actor:pending.actor,draws:delta});
      pending=null;
   }
   if(completed.length===desired.length)break;
   assert(actor!=null,JSON.stringify(q));
   const legal=e.get_legal_actions_for_viewer_js(actor).actions;
   let a;
   if(q.type==="Priority"){
      const want=desired[completed.length];
      const canCast=!pending&&want.actor===actor&&g.objects[want.id]?.zone===want.origin;
      if(canCast){
        const cast=legal.find(x=>x.type==="CastSpell"&&x.data.object_id===want.id);
        if(cast){
           a=cast; pending={...want,hand:handSize()};
        }
      }
      a??=legal.find(x=>x.type==="PlayLand");
      a??=legal.find(x=>x.type==="PassPriority");
   }else if(q.type==="DeclareAttackers"){
      a={type:"DeclareAttackers",data:{attacks:[]}};
   }else if(q.type==="DeclareBlockers"){
      a={type:"DeclareBlockers",data:{assignments:[]}};
   }else if(q.type==="TriggerTargetSelection"&&actor===0&&pending?.id===bird){
      a=legal.find(x=>x.type==="ChooseTarget"&&x.data.target?.Object===thopter);
      assert(a,JSON.stringify({q,legal}));
   }else if(q.type==="OptionalEffectChoice"&&actor===0){
      a={type:"DecideOptionalEffect",data:{accept:true}};
   }else{
      a=legal.find(x=>["ChooseCommanderZone","SelectCards","ChooseTarget","ChooseReplacement","OrderTriggers"].includes(x.type))??legal[0];
   }
   assert(a,JSON.stringify({q,legal}));
   submit(actor,a);
}
assert.equal(completed.length,desired.length,JSON.stringify({seed,completed,actions}));
const report=e.evaluate_deck_compatibility_js({...decks[0],selected_format:"Commander",selected_match_type:"Bo1",player_count:4,summary_only:false});
assert(!report.coverage.unsupported_cards.some(c=>c.name==="Aerial Extortionist"),JSON.stringify(report.coverage));
console.log(JSON.stringify({seed,actions,completed,coverage:report.coverage.supported_unique+"/"+report.coverage.total_unique}));
e.clear_game_state();
