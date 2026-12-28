/** Actual packaged Commander: legal player ballot domain excludes self,
 * earlier secret votes withheld, reveal exact votes, damage both recipients
 * and their creatures, draw exactly for caster's received vote. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const [js, wasm, db] = process.argv.slice(2);
assert(js && wasm && db);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36000);
const config=e.getFormatRegistry().find(x=>x.format==="Commander").default_config;
const deck=(commander,land,cards=[])=>({commander:[commander],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const decks=[
  deck("Krenko, Mob Boss","Mountain",["Mob Verdict"]),
  deck("Isamaru, Hound of Konda","Plains"),
  deck("Zurgo Bellstriker","Mountain"),
  deck("Skrelv, Defector Mite","Plains")
];
const seed=199;
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:["Medium","Medium","Medium"]},seed,config,{match_type:"Bo1"},4,0);
const s=()=>e.get_game_state().state;
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const initial=exact();
const id=name=>Object.values(initial.objects).find(o=>o.name===name).id;
const spell=id("Mob Verdict"), commanders=decks.map(d=>id(d.commander[0]));
assert(initial.players[0].hand.includes(spell));
const votes=[1,0,1,2];let actions=0,cast=false,answered=0,handBefore;
const submit=(actor,action)=>{
 const r=e.submit_action(actor,action);
 assert.equal(r.status,"applied",JSON.stringify({actor,action,status:r.status}));
 const events=r.result.events;
 const reveal=events.filter(x=>x.type==="SecretChoicesRevealed");
 const tally=events.filter(x=>x.type==="VoteResolved");
 if(action.type==="ChooseOption"&&answered===4){
   assert.equal(reveal.length,1,"final secret vote reveal");
   assert.equal(tally.length,1,"one actual completed vote event");
   assert.deepEqual(reveal[0].data.choices.map(v=>v[0]),[0,1,2,3]);
   assert.deepEqual(reveal[0].data.choices.map(v=>v[1]),[tally[0].data.tallies[1][0],tally[0].data.tallies[0][0],tally[0].data.tallies[1][0],tally[0].data.tallies[2][0]]);
   assert.deepEqual(tally[0].data.tallies.map(v=>v[1]),[1,2,1,0]);
   assert((r.result.log_entries??[]).some(entry=>entry.segments?.some(s=>s.type==="Text"&&s.value==="Secret choices revealed: ")));
 }else{
   assert.equal(reveal.length,0,"no premature reveal");
   assert.equal(tally.length,0,"no premature completed vote");
 }
};
for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
for(;actions<2000;actions++){
 const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
 assert(actor!=null,JSON.stringify(q));
 if(cast&&g.stack.length===0&&q.type==="Priority")break;
 const legal=e.get_legal_actions_for_viewer_js(actor).actions;
 let a;
 if(q.type==="Priority"){
   a=legal.find(x=>x.type==="PlayLand");
   if(!a&&!cast&&g.objects[commanders[actor]]?.zone!=="Battlefield")a=legal.find(x=>x.type==="CastSpell"&&x.data.object_id===commanders[actor]);
   if(!a&&actor===0&&!cast&&commanders.every(id=>g.objects[id]?.zone==="Battlefield")){
     a=legal.find(x=>x.type==="CastSpell"&&x.data.object_id===spell);
     if(a){cast=true;handBefore=g.players[0].hand.length;}
   }
   a??=legal.find(x=>x.type==="PassPriority");
 }else if(q.type==="DeclareAttackers")a={type:"DeclareAttackers",data:{attacks:[]}};
 else if(q.type==="DeclareBlockers")a={type:"DeclareBlockers",data:{assignments:[]}};
 else if(q.type==="VoteChoice"){
   assert.equal(actor,answered);
   assert(q.data.tallies.every(n=>n===0),"secret running tallies concealed");
   assert.equal(q.data.ballots?.length??0,0);
   assert.deepEqual(q.data.options,["player:0","player:1","player:2","player:3"]);
   assert(q.data.withdrawn_candidates.includes(actor),"self option unavailable");
   assert.deepEqual(legal.filter(x=>x.type==="ChooseOption").map(x=>x.data.choice).sort(),q.data.options.filter((_,i)=>i!==actor).sort(),"actual legal action domain");
   assert.deepEqual(g.players.map(p=>p.life),[40,40,40,40],"no damage before reveal");
   a={type:"ChooseOption",data:{choice:"player:"+votes[answered++]}};
 }else a=legal.find(x=>["ChooseTarget","ChooseReplacement","OrderTriggers","ChooseCommanderZone","SelectCards"].includes(x.type))??legal[0];
 assert(a,JSON.stringify({q,legal})); submit(actor,a);
}
assert(cast,"must cast actual Mob Verdict");
assert.equal(answered,4,"must exercise actual four secret player votes");
const result=exact();
assert.deepEqual(result.players.map(p=>p.life),[40,36,38,40]);
assert.equal(result.objects[spell].zone,"Graveyard");
assert.equal(result.players[0].hand.length,handBefore,"one card cast and one drawn");
for(const index of [1,2])assert.notEqual(result.objects[commanders[index]].zone,"Battlefield","voted opponent creature receives lethal damage");
for(const index of [0,3])assert.equal(result.objects[commanders[index]].zone,"Battlefield","unvoted creature spared");
console.log(JSON.stringify({seed,actions,answered,life:result.players.map(p=>p.life),drawn:1}));
e.clear_game_state();
