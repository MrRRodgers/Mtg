/** Actual packaged four-seat Commander; per-player attack history, extra combat
 * after actual player damage, and planeswalker attack not counted as a player. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
const [js,wasm,db]=process.argv.slice(2);assert(js&&wasm&&db);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36000);
const config=e.getFormatRegistry().find(x=>x.format==="Commander").default_config;
const deck=(name,land,others=[])=>({commander:[name],main_deck:[...others,...Array(99-others.length).fill(land)],sideboard:[]});
const decks=[deck("Zurgo Bellstriker","Mountain",["Bloodthirster"]),deck("Nahiri, the Lithomancer","Plains"),deck("Skrelv, Defector Mite","Plains"),deck("Kytheon, Hero of Akros","Plains")];
const seed=593;
e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
const s=()=>e.get_game_state().state, exact=()=>JSON.parse(e.export_game_state_json()).state;
const start=exact(),id=n=>Object.values(start.objects).find(o=>o.name===n).id;
const demon=id("Bloodthirster"),walker=id("Nahiri, the Lithomancer");
assert(start.players[0].hand.includes(demon));
const actor=q=>q.data?.player??q.data?.pending?.[0]?.player;
const submit=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,"applied",JSON.stringify({p,a,status:r.status}));};
for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
const targets=q=>q.data.valid_attack_targets_by_attacker?.[demon]??q.data.valid_attack_targets??[];
const playerTargets=q=>targets(q).filter(t=>t.type==="Player").map(t=>t.data).sort();
const walkerLegal=q=>targets(q).some(t=>t.type==="Planeswalker"&&t.data===walker);
const attackPlayer=p=>({type:"DeclareAttackers",data:{attacks:[[demon,{type:"Player",data:p}]]}});
const emptyAttack={type:"DeclareAttackers",data:{attacks:[]}};
const emptyBlock={type:"DeclareBlockers",data:{assignments:[]}};
function discard(g,q,p){const z=exact();return{type:"SelectCards",data:{cards:q.data.cards.filter(i=>["Mountain","Plains"].includes(z.objects[i]?.name)).slice(0,q.data.count??(z.players[p].hand.length-7))}};}
let setup,actions=0;
for(;actions<1700;actions++){
 const g=s(),q=g.waiting_for,p=actor(q),legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
 if(q.type==="Priority"){
    a=legal.find(a=>a.type==="PlayLand")??legal.find(a=>a.type==="CastSpell"&&((p===0&&a.data.object_id===demon)||(p===1&&a.data.object_id===walker)))??legal.find(a=>a.type==="PassPriority");
 }else if(q.type==="DeclareAttackers"){
    if(p===0&&g.objects[demon].zone==="Battlefield"&&g.objects[walker].zone==="Battlefield"&&q.data.valid_attacker_ids.includes(demon)){
       assert.deepEqual(playerTargets(q),[1,2,3],"all three players must be legal initially");
       assert(walkerLegal(q),JSON.stringify(targets(q)));
       assert.deepEqual([g.objects[demon].power,g.objects[demon].toughness],[6,6]);
       setup=e.export_game_state_json();break;
    }
    a=emptyAttack;
 }else if(q.type==="DeclareBlockers")a=emptyBlock;
 else if(q.type==="DiscardToHandSize"||q.type==="DiscardChoice")a=discard(g,q,p);
 else a=legal[0];
 assert(a,JSON.stringify({q,p,legal,actions}));submit(p,a);
}
assert(setup,"actual legal match setup");
const turn=s().turn_number;
console.log(JSON.stringify({seed,setupActions:actions,turn,initialLife:s().players.map(p=>p.life),walkerLoyalty:s().objects[walker].counters?.loyalty}));
function common(g,q,p,legal){if(q.type==="Priority")return legal.find(a=>a.type==="PassPriority");if(q.type==="DeclareBlockers")return emptyBlock;if(q.type==="DiscardToHandSize"||q.type==="DiscardChoice")return discard(g,q,p);return legal.find(a=>a.type==="ChooseCommanderZone")??legal[0];}
function rejectRepeat(q,target){
 const g=s(),old=q.data,life=g.players.map(p=>p.life);
 const bad=e.submit_action(0,attackPlayer(target));
 assert.notEqual(bad.status,"applied","repeat attack must be rejected on player "+target);
 const after=s();assert.equal(after.waiting_for.type,"DeclareAttackers");
 assert.deepEqual(after.waiting_for.data,old);
 assert.deepEqual(after.players.map(p=>p.life),life);
 assert(!after.objects[demon].tapped,"illegal attempt must not tap the creature");
}
let steps=0,attacks=0,branchSave,nextTurn=false;
for(;steps<800;steps++){
  const g=s(),q=g.waiting_for,p=actor(q),legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
  if(q.type==="DeclareAttackers"){
     if(p===0&&g.turn_number===turn){
       if(attacks<3){
         assert.equal(g.objects[demon].tapped,false,"Bloodthirster untaps after hitting a player");
         assert(q.data.valid_attacker_ids.includes(demon));
         assert.deepEqual(playerTargets(q),[1,2,3].slice(attacks),"exact remaining player targets after "+attacks+" combats");
         assert(walkerLegal(q),"a planeswalker controlled by an attacked player stays legal");
         for(let n=1;n<=attacks;n++)assert.equal(g.players[n].life,34,"previously attacked opponents lost exactly 6 life");
         if(attacks===1){branchSave=e.export_game_state_json();rejectRepeat(q,1);}
         if(attacks===2){rejectRepeat(q,1);rejectRepeat(q,2);}
         a=attackPlayer(++attacks);
       }else{
         assert.equal(g.objects[demon].tapped,false);
         assert.deepEqual(playerTargets(q),[],"all three attacked players are forbidden on fourth combat");
         assert(walkerLegal(q),"even after all three attacks, walker remains legal");
         assert.deepEqual(g.players.slice(1).map(p=>p.life),[34,34,34]);
         rejectRepeat(q,3);a=emptyAttack;
       }
     }else if(p===0&&g.turn_number>turn&&attacks===3){
       assert.deepEqual(playerTargets(q),[1,2,3],"attack history must reset next turn");nextTurn=true;break;
     }else a=emptyAttack;
  }else a=common(g,q,p,legal);
  assert(a,JSON.stringify({q,p,legal,steps,attacks}));submit(p,a);
}
assert.equal(attacks,3);assert(nextTurn&&branchSave);
console.log(JSON.stringify({branch:"all players then next turn",steps,attacks,life:s().players.map(p=>p.life),nextTurn}));
e.restore_game_state(branchSave);e.resume_restored_game_state();
let planeAttacked=false,finish=false;
for(let i=0;i<180;i++){
 const g=s(),q=g.waiting_for,p=actor(q),legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
 if(planeAttacked&&g.phase==="PostCombatMain"){
   assert.notEqual(g.objects[walker].zone,"Battlefield","six damage defeats walker");
   assert.deepEqual(g.players.slice(1).map(p=>p.life),[34,40,40],"no player damage when attacking walker");
   assert(g.objects[demon].tapped,"planeswalker damage must not untap Bloodthirster");
   finish=true;console.log(JSON.stringify({branch:"attack same player's walker",steps:i,life:g.players.map(p=>p.life),walker:g.objects[walker].zone,extraCombat:false}));break;
 }
 if(q.type==="DeclareAttackers"){
   assert(!planeAttacked,"planeswalker attack must not add another combat");
   assert.equal(p,0);assert.deepEqual(playerTargets(q),[2,3]);assert(walkerLegal(q));
   planeAttacked=true;
   a={type:"DeclareAttackers",data:{attacks:[[demon,{type:"Planeswalker",data:walker}]]}};
 }else a=common(g,q,p,legal);
 assert(a,JSON.stringify({q,p,legal,i,planeAttacked}));submit(p,a);
}
assert(finish);
const report=e.evaluate_deck_compatibility_js({...decks[0],selected_format:"Commander",selected_match_type:"Bo1",player_count:4,summary_only:false});
assert(report.selected_format_compatible);
assert(!report.coverage.unsupported_cards.some(c=>c.name==="Bloodthirster"),JSON.stringify(report.coverage));
e.clear_game_state();
