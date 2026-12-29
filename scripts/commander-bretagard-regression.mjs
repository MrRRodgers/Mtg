/** Package regression: legal four-seat Commander cast of the actual Saga,
 * two normal chapter tokens, non-targeting chapter III, exactly one copy of
 * each selected differently named token, or none on decline. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const [js, wasm, db, strict] = process.argv.slice(2);
assert(js && wasm && db);
const e = await import(pathToFileURL(resolve(js)).href);
await e.default({ module_or_path: await WebAssembly.compile(await readFile(wasm)) });
assert(e.load_card_database(await readFile(db)) > 36_000);
const config = e.getFormatRegistry().find(x => x.format === "Commander").default_config;
const deck = (commander, land) => ({commander:[commander],main_deck:Array(99).fill(land),sideboard:[]});
const decks = [
  {commander:["Rhys the Redeemed"],main_deck:["Battle for Bretagard",...Array(49).fill("Forest"),...Array(49).fill("Plains")],sideboard:[]},
  deck("Isamaru, Hound of Konda","Plains"),
  deck("Zurgo Bellstriker","Mountain"),
  deck("Skrelv, Defector Mite","Plains"),
];
for (const deck of decks) {
  const verdict=e.evaluate_deck_compatibility_js({...deck,selected_format:"Commander",selected_match_type:"Bo1",player_count:4,summary_only:false});
  assert.equal(verdict.selected_format_compatible,true,JSON.stringify(verdict));
  if(strict==="--strict"&&deck===decks[0]){
    assert(!verdict.coverage.unsupported_cards.some(card=>card.name==="Battle for Bretagard"),JSON.stringify(verdict.coverage));
    console.log(JSON.stringify({coverage:verdict.coverage}));
  }
}
const s=()=>e.get_game_state().state;
const submit=(actor,action)=>{const r=e.submit_action(actor,action);assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));};
const names=["Human Warrior","Elf Warrior"];
function tokens(g,name){return Object.values(g.objects).filter(o=>o.is_token&&o.zone==="Battlefield"&&o.controller===0&&o.name===name);}
for(const choice of [0,1,2]){
  const seed=593;
  e.clear_game_state();
  e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
  const initial=JSON.parse(e.export_game_state_json()).state;
  const saga=Object.values(initial.objects).find(o=>o.name==="Battle for Bretagard").id;
  assert(initial.players[0].hand.includes(saga),"Saga not in opening hand");
  for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
  let picked=false,cast=false,actions=0;
  for(;actions<1800;actions++){
    const g=s(), q=g.waiting_for, actor=q.data?.player??q.data?.pending?.[0]?.player;
    assert(actor!=null,JSON.stringify(q));
    if(cast&&g.stack.length===0&&q.type==="Priority"&&g.objects[saga]?.zone==="Graveyard")break;
    const legal=e.get_legal_actions_for_viewer_js(actor).actions;
    let a;
    if(q.type==="Priority"){
      a=legal.find(a=>a.type==="PlayLand");
      if(!a&&actor===0&&!cast){
        a=legal.find(a=>a.type==="CastSpell"&&a.data.object_id===saga);
        if(a){cast=true; console.log(JSON.stringify({stage:"cast",turn:g.turn_number,actions}));}
      }
      a??=legal.find(a=>a.type==="PassPriority");
    }else if(q.type==="DeclareAttackers"){
      a={type:"DeclareAttackers",data:{attacks:[]}};
    }else if(q.type==="DeclareBlockers"){
      a={type:"DeclareBlockers",data:{assignments:[]}};
    }else if(q.type==="ChooseFromZoneChoice"&&actor===0){
      assert(cast&&names.every(name=>tokens(g,name).length===1),"earlier chapters must create exactly one each");
      assert.equal(q.data.constraint?.type,"SharesQualities");
      assert.equal(q.data.constraint?.relation,"DoesNotShare");
      assert(q.data.constraint?.qualities.includes("Name"));
      assert.equal(q.data.up_to,true);
      const offered=names.map(name=>tokens(g,name)[0].id);
      assert(legal.some(a=>a.type==="SelectCards"),"client legal-action interface must support selections");
      if(choice===1){
        const saved=e.export_game_state_json();
        e.restore_game_state(saved);
        e.resume_restored_game_state();
        const resumed=s().waiting_for;
        assert.equal(resumed.type,"ChooseFromZoneChoice");
        assert.equal(resumed.data.player,0);
        assert.deepEqual(resumed.data.cards,q.data.cards);
        assert.deepEqual(resumed.data.constraint,q.data.constraint);
      }
      assert(offered.every(id=>q.data.cards.includes(id)),"own artifact/creature tokens offered");
      a={type:"SelectCards", data:{cards:offered.slice(0,choice)}};
      picked=true;
    }else if(q.type==="ChooseTarget"||q.type==="ChooseTargets"){
      assert.fail("Bretagard chapter III does not target: "+JSON.stringify(q));
    }else{
      a=legal[0];
    }
    assert(a,JSON.stringify({q,legal}));
    submit(actor,a);
  }
  const exact=JSON.parse(e.export_game_state_json()).state;
  assert(cast&&picked,JSON.stringify({reason:"third chapter must use a genuine resolution-choice action",cast,picked,actions,zone:exact.objects[saga].zone,turn:exact.turn_number,priorChapterTokens:names.map(name=>tokens(exact,name).length),prompt:exact.waiting_for.type}));
  assert.equal(exact.objects[saga].zone,"Graveyard");
  const counts=names.map(name=>tokens(exact,name).length);
  assert.deepEqual(counts,[1+(choice>=1?1:0),1+(choice>=2?1:0)]);
  console.log(JSON.stringify({seed,choice,actions,counts,saga:exact.objects[saga].zone}));
}
e.clear_game_state();
