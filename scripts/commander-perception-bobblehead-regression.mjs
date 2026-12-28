/** Actual packaged four-seat Commander regression for Perception Bobblehead.
 * A reproducible real shuffle gives two Bobbleheads and legal cards in the
 * next peek. Drive real casts and activation (no state mutation) then accept
 * or decline, checking exact candidate, private batch and random-bottom cleanup. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const [modulePath, wasmPath, dataPath] = process.argv.slice(2);
assert(modulePath && wasmPath && dataPath);
const e = await import(pathToFileURL(resolve(modulePath)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasmPath))});
assert(e.load_card_database(await readFile(dataPath)) > 36_000);
const config=e.getFormatRegistry().find(x=>x.format==="Commander").default_config;
const bob=["Perception Bobblehead","Strength Bobblehead","Charisma Bobblehead","Endurance Bobblehead","Intelligence Bobblehead","Luck Bobblehead","Agility Bobblehead"];
const cheap=["Sol Ring","Arcane Signet","Wayfarer's Bauble","Ornithopter","Memnite","Mind Stone","Commander's Sphere","Fellwar Stone","Thought Vessel","Worn Powerstone","Moss Diamond","Traveler's Amulet","Chromatic Star","Chromatic Sphere"];
const deck=(commander,land,cards=[])=>({commander:[commander],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const decks=[deck("Grothama, All-Devouring","Forest",[...bob,...cheap]),deck("Isamaru, Hound of Konda","Plains"),deck("Zurgo Bellstriker","Mountain"),deck("Skrelv, Defector Mite","Plains")];
for(const d of decks)assert.equal(e.evaluate_deck_compatibility_js({...d,selected_format:"Commander",selected_match_type:"Bo1",player_count:4,summary_only:false}).selected_format_compatible,true);
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const s=()=>e.get_game_state().state;
const seed=14;
for(const accept of [true,false]){
  e.clear_game_state();
  e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
  const initial=exact();
  const id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
  const source=id("Perception Bobblehead"), second=id("Endurance Bobblehead"), wanted=id("Thought Vessel");
  assert(initial.players[0].hand.includes(source)&&initial.players[0].hand.includes(second),"actual opening fixture");
  const submit=(actor,action)=>{const r=e.submit_action(actor,action);assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));};
  for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
  let activated=false, elected=false, actions=0, before, looked, selected;
  for(;actions<1600;actions++){
    const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
    assert(actor!=null,JSON.stringify(q));
    if(elected&&g.stack.length===0&&q.type==="Priority")break;
    const legal=e.get_legal_actions_for_viewer_js(actor).actions;
    let a;
    if(q.type==="Priority"){
      if(!activated){
        a=legal.find(a=>a.type==="PlayLand");
        if(!a&&actor===0){
          if(g.objects[source]?.zone==="Battlefield"&&g.objects[second]?.zone==="Battlefield"){
            a=legal.find(a=>a.type==="ActivateAbility"&&a.data.source_id===source&&a.data.ability_index===1);
            if(a){activated=true;before=exact().players[0].library.slice();}
          }
          a??=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===source);
          a??=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===second);
        }
      }
      a??=legal.find(a=>a.type==="PassPriority");
    }else if(q.type==="DeclareAttackers"){
      a={type:"DeclareAttackers",data:{attacks:[]}};
    }else if(q.type==="DeclareBlockers"){
      a={type:"DeclareBlockers",data:{assignments:[]}};
    }else if(q.type==="OptionalEffectChoice"&&actor===0&&activated){
      // Accept the nested one-shot choice, then elect cast/no cast explicitly.
      a={type:"DecideOptionalEffect",data:{accept:true}};
    }else if(q.type==="EffectZoneChoice"&&actor===0&&activated){
      assert(!elected,"only one private cast choice");
      const snapshot=exact();
      looked=before.slice(0,2);
      assert.deepEqual(snapshot.players[0].library,before,"look must not move library cards");
      assert.deepEqual(q.data.cards,[wanted],"looked card with MV<=3 only");
      assert(looked.includes(wanted),"eligible looked card");
      assert.equal(snapshot.objects[wanted].zone,"Library");
      assert(looked.some(id=>snapshot.objects[id].name==="Forest"),"land among looked cards excluded");
      selected=accept?wanted:null;
      a={type:"SelectCards",data:{cards:selected?[selected]:[]}};
      elected=true;
    }else{
      a=legal.find(a=>["SelectCards","ChooseTarget","ChooseReplacement","OrderTriggers","ChooseCommanderZone","ChooseManaColor"].includes(a.type))??legal[0];
    }
    assert(a,JSON.stringify({q,legal}));
    submit(actor,a);
  }
  const after=exact();
  assert(activated&&elected,"actual activated Bobblehead reached and completed its private offer");
  assert.equal(after.objects[source].zone,"Battlefield");
  assert.equal(after.objects[second].zone,"Battlefield");
  assert(after.objects[source].tapped,"activation paid tap cost");
  assert.equal(after.objects[wanted].zone,accept?"Battlefield":"Library");
  const remaining=looked.filter(x=>x!==selected), actual=after.players[0].library;
  assert.deepEqual(actual.slice(0,before.length-2),before.slice(2),"unlooked cards stayed in exact order");
  assert.deepEqual(actual.slice(before.length-2).sort(),remaining.slice().sort(),"all and only uncast looked cards bottomed");
  assert.equal(actual.length,before.length-(accept?1:0));
  for(const card of remaining)assert.equal((after.objects[card].casting_permissions??[]).length,0,"no lasting permission");
  console.log(JSON.stringify({seed,accept,actions,looked:looked.map(id=>after.objects[id].name),selected:after.objects[wanted].zone,bottom:actual.slice(before.length-2).map(id=>after.objects[id].name),unlookedUnchanged:true}));
}
e.clear_game_state();
