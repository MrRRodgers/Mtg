/** Real four-seat Commander combat, with legal saved branches, exercising
 * Hooded Horror's unique and tied creature-count lead across all players. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
const [js,wasm,db]=process.argv.slice(2);assert(js&&wasm&&db);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36000);
const config=e.getFormatRegistry().find(x=>x.format==="Commander").default_config;
const deck=(commander,land,cards=[])=>({commander:[commander],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const decks=[
  deck("Yahenni, Undying Partisan","Swamp",["Hooded Horror","Ornithopter","Memnite","Viscera Seer","Carrion Feeder","Serrated Scorpion","Shambling Ghast","Blood Artist","Doomed Dissenter","Gravecrawler","Diregraf Ghoul","Nested Shambler","Dusk Legion Zealot","Festering Goblin","Foulmire Knight","Gutterbones","Persistent Specimen","Sanitarium Skeleton","Skeletal Vampire","Undead Butler"]),
  deck("Isamaru, Hound of Konda","Plains"),
  deck("Skrelv, Defector Mite","Plains",["Ornithopter","Memnite","Gingerbrute","Gold Myr","Perilous Myr","Manakin","Skyscanner","Circuit Mender","Myr Retriever","Solemn Simulacrum","Silvercoat Lion","Savannah Lions","Elite Vanguard","Doomed Traveler","Thraben Inspector","Novice Inspector","Loyal Sentry","Leonin Vanguard","Soul Warden","Soul's Attendant"]),
  deck("Kytheon, Hero of Akros","Plains",["Ornithopter","Memnite","Gingerbrute","Gold Myr","Perilous Myr","Manakin","Skyscanner","Circuit Mender","Myr Retriever","Solemn Simulacrum","Silvercoat Lion","Savannah Lions","Elite Vanguard","Doomed Traveler","Thraben Inspector","Novice Inspector","Loyal Sentry","Leonin Vanguard","Soul Warden","Soul's Attendant"])
];
let seed=593;
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
const s=()=>e.get_game_state().state, exact=()=>JSON.parse(e.export_game_state_json()).state;
const initial=exact();
const id=(name,owner)=>Object.values(initial.objects).find(o=>o.name===name&&(owner===undefined||o.owner===owner))?.id;
const commander=decks.map((d,p)=>id(d.commander[0],p)), horror=id("Hooded Horror",0);
assert(initial.players[0].hand.includes(horror),"Horror in opening hand");
const extras=decks.map((d,p)=>initial.players[p].hand.filter(i=>!["Swamp","Plains","Hooded Horror"].includes(initial.objects[i].name)));
assert(extras[2].length>=1&&extras[3].length>=1,JSON.stringify(extras));
const casts=[[commander[0],horror],[commander[1]],[commander[2],extras[2][0]],[commander[3],extras[3][0]]];
const submit=(actor,a)=>{const r=e.submit_action(actor,a);assert.equal(r.status,"applied",JSON.stringify({actor,a,status:r.status}));};
const player=q=>q.data?.player??q.data?.pending?.[0]?.player;
const counts=g=>decks.map((_,p)=>g.battlefield.filter(i=>g.objects[i].controller===p&&g.objects[i].card_types.core_types.includes("Creature")).length);
for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
let actions=0,base;
for(;actions<1500;actions++){
  const g=s(),q=g.waiting_for,p=player(q),legal=e.get_legal_actions_for_viewer_js(p).actions;
  let a;
  if(q.type==="Priority"){
    a=legal.find(a=>a.type==="PlayLand")??legal.find(a=>a.type==="CastSpell"&&casts[p].includes(a.data.object_id))??legal.find(a=>a.type==="PassPriority");
  }else if(q.type==="DeclareAttackers"){
    if(p===0&&q.data.valid_attacker_ids.includes(horror)&&JSON.stringify(counts(g))===JSON.stringify([2,1,2,2])){
      base=e.export_game_state_json();break;
    }
    a={type:"DeclareAttackers",data:{attacks:[]}};
  }else if(q.type==="DeclareBlockers"){
    a={type:"DeclareBlockers",data:{assignments:[]}};
  }else if(q.type==="DiscardToHandSize"||q.type==="DiscardChoice"){
    const z=exact();a={type:"SelectCards",data:{cards:q.data.cards.filter(i=>["Swamp","Plains"].includes(z.objects[i]?.name)).slice(0,q.data.count??(z.players[p].hand.length-7))}};
  }else a=legal[0];
  assert(a,JSON.stringify({q,legal}));submit(p,a);
}
assert(base,"base setup must reach legal attack with [2,1,2,2]");
console.log("base setup",actions,counts(s()));

const resume=save=>{e.restore_game_state(save);e.resume_restored_game_state();};
function branchAttack(save,target,expectedBlocked,expectedCounts){
  resume(save); let fired=false,checked=false,steps=0;
  const before=s().players[target].life;
  for(;steps<180;steps++){
    const g=s(),q=g.waiting_for,p=player(q),legal=e.get_legal_actions_for_viewer_js(p).actions;
    if(fired&&g.phase==="EndCombat"){
      assert.equal(g.players[target].life,before-(expectedBlocked?0:4),"actual combat damage conditional on evasion");
      assert(checked||!expectedBlocked,"blockable branch must actually submit a block");
      console.log(JSON.stringify({target,expectedBlocked,expectedCounts,steps,checked,life:g.players[target].life}));
      return;
    }
    let a;
    if(q.type==="DeclareAttackers"){
      assert.equal(p,0);assert.deepEqual(counts(g),expectedCounts);
      assert(q.data.valid_attacker_ids.includes(horror));fired=true;
      a={type:"DeclareAttackers",data:{attacks:[[horror,{type:"Player",data:target}]]}};
    }else if(q.type==="DeclareBlockers"){
      if(p===target){
        checked=true;
        const options=q.data.valid_blocker_ids.filter(i=>q.data.valid_block_targets[i]?.includes(horror));
        assert.equal(options.length>0,expectedBlocked,JSON.stringify({target,expectedBlocked,options,counts:counts(g)}));
        a={type:"DeclareBlockers",data:{assignments:expectedBlocked?[[options[0],horror]]:[]}};
      }else a={type:"DeclareBlockers",data:{assignments:[]}};
    }else if(q.type==="Priority") a=legal.find(x=>x.type==="PassPriority");
    else a=legal.find(x=>x.type==="ChooseCommanderZone")??legal[0];
    assert(a,JSON.stringify({q,p,legal}));submit(p,a);
  }
  assert.fail(JSON.stringify({target,expectedBlocked,fired,checked,steps}));
}
branchAttack(base,1,true,[2,1,2,2]); // Defending player has fewer creatures.
branchAttack(base,2,false,[2,1,2,2]); // Tied for most, including attacker.
branchAttack(base,3,false,[2,1,2,2]); // A separate tied defender as well.
function advanceExtra(save,seat,want,expectedCounts){
  resume(save);let added=false;
  for(let step=0;step<1000;step++){
    const g=s(),q=g.waiting_for,p=player(q),legal=e.get_legal_actions_for_viewer_js(p).actions;
    if(step%200===0)console.log("extra setup progress",seat,step,added,counts(g));
    let a;
    if(q.type==="DeclareAttackers"){
      if(p===0&&added&&g.objects[want].zone==="Battlefield"&&q.data.valid_attacker_ids.includes(horror)){
        assert.deepEqual(counts(g),expectedCounts);
        console.log(JSON.stringify({extraSeat:seat,name:g.objects[want].name,steps:step,expectedCounts}));
        return e.export_game_state_json();
      }
      a={type:"DeclareAttackers",data:{attacks:[]}};
    }else if(q.type==="Priority"){
      if(!added&&p===seat&&g.active_player===seat){
        a=legal.find(x=>x.type==="CastSpell"&&(
            want!==null?x.data.object_id===want:
            g.objects[x.data.object_id]?.zone==="Hand"&&
            g.objects[x.data.object_id]?.card_types.core_types.includes("Creature")&&
            !["Foulmire Knight","Hooded Horror"].includes(g.objects[x.data.object_id]?.name)
        ));
        if(a){want=a.data.object_id;added=true;console.log("cast extra",seat,g.objects[want].name);}
      }
      a??=legal.find(x=>x.type==="PlayLand")??legal.find(x=>x.type==="PassPriority");
    }else if(q.type==="DeclareBlockers") a={type:"DeclareBlockers",data:{assignments:[]}};
    else if(q.type==="DiscardToHandSize"||q.type==="DiscardChoice"){
      const z=exact();a={type:"SelectCards",data:{cards:q.data.cards.filter(i=>["Swamp","Plains"].includes(z.objects[i]?.name)).slice(0,q.data.count??(z.players[p].hand.length-7))}};
    }else{
      // The chosen spare creature may be a split cast with an Adventure.
      a=legal.find(x=>x.type==="ChooseOption"&&/creature|main|Foulmire Knight/i.test(JSON.stringify(x)))??legal[0];
    }
    assert(a,JSON.stringify({q,p,legal}));submit(p,a);
  }
  assert.fail(JSON.stringify({seat,want,added,zone:s().objects[want]?.zone,counts:counts(s())}));
}
assert(extras[2].length>=2&&extras[0].length>=1);
const unique=advanceExtra(base,2,extras[2][1],[2,1,3,2]);
branchAttack(unique,2,false,[2,1,3,2]); // Sole leader.
branchAttack(unique,3,true,[2,1,3,2]);  // Defender with two now trails.
const attackerLeads=advanceExtra(base,0,null,[3,1,2,2]);
branchAttack(attackerLeads,2,true,[3,1,2,2]); // The attacker's creatures count too.
const report=e.evaluate_deck_compatibility_js({...decks[0],selected_format:"Commander",selected_match_type:"Bo1",player_count:4,summary_only:false});
assert(!report.coverage.unsupported_cards.some(c=>c.name==="Hooded Horror"),JSON.stringify(report.coverage));
e.clear_game_state();
