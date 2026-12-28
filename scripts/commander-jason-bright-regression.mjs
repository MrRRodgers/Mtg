/** Actual four-seat Commander game: cast Jason from command zone and use both
 * sacrifice activations. Universal Automaton is both a Zombie and Mutant,
 * and must trigger exactly once only after its power was increased. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,wasm,data]=process.argv.slice(2);
assert(js&&wasm&&data);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(data))>36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck=(commander,land,extra=[])=>({commander:[commander],main_deck:[...extra,...Array(99-extra.length).fill(land)],sideboard:[]});
const decks=[deck('Jason Bright, Glowing Prophet','Island',['Ornithopter','Universal Automaton']),deck('Isamaru, Hound of Konda','Plains'),deck('Zurgo Bellstriker','Mountain'),deck('Skrelv, Defector Mite','Plains')];
const seed=199;
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
const s=()=>e.get_game_state().state;
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const init=exact();
const id=name=>Object.values(init.objects).find(o=>o.name===name).id;
const jason=id('Jason Bright, Glowing Prophet'), first=id('Ornithopter'), second=id('Universal Automaton');
assert(init.players[0].hand.includes(first)&&init.players[0].hand.includes(second),JSON.stringify(init.players[0].hand.map(id=>init.objects[id].name)));
const submit=(actor,action)=>{const r=e.submit_action(actor,action);assert.equal(r.status,'applied',JSON.stringify({actor,action,status:r.status}));};
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let stages=0, committed=0, handBefore, targetChosen=0,sacrificed=0, actions=0;
for(;actions<1200;actions++){
 const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
 assert(actor!=null,JSON.stringify(q));
 const board=id=>g.objects[id]?.zone==='Battlefield';
 if(committed>stages && g.stack.length===0 && q.type==='Priority' && (committed===1?g.objects[first].zone==='Graveyard':g.objects[second].zone==='Graveyard')){
   const x=exact();const target=committed===1?second:jason;
   console.log('resolved activation',committed,JSON.stringify({power:g.objects[target].power,counters:g.objects[target].counters,hand:x.players[0].hand.length,handBefore}));
   assert.equal(g.objects[target].power,committed===1?2:3,'counter changes power of the actual target');
   assert.equal(g.objects[target].counters.P1P1,1,'actual +1/+1 counter on target');
   assert.equal(x.players[0].hand.length,handBefore+(committed===2?1:0),'Jason must draw exactly one card from a changed-power Zombie/Mutant death');
   stages=committed;
   if(stages===2)break;
 }
 const legal=e.get_legal_actions_for_viewer_js(actor).actions;
 let a;
 if(q.type==='Priority'){
  a=legal.find(a=>a.type==='PlayLand');
  if(!a&&actor===0&&g.active_player===0&&committed===stages){
   a=legal.find(a=>a.type==='CastSpell'&&[first,second,jason].includes(a.data.object_id)&&!board(a.data.object_id));
   if(!a&&board(jason)&&board(second)&&(stages===1||board(first))){
     a=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===jason&&a.data.ability_index===0);
     if(a){committed++;handBefore=exact().players[0].hand.length; console.log('activate',committed,g.turn_number);}
   }
  }
  a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='PayCost'&&actor===0&&committed>stages){
  const victim=committed===1?first:second;
  assert(q.data.choices.includes(victim),JSON.stringify(q));
  a={type:'SelectCards',data:{cards:[victim]}};sacrificed++;
 }else if(q.type==='TargetSelection'&&actor===0&&committed>stages){
  const target=committed===1?second:jason;
  a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===target);
  assert(a,JSON.stringify({q,legal}));targetChosen++;
 }else if(q.type==='DiscardToHandSize'){
  const x=exact();a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>['Plains','Island','Mountain'].includes(x.objects[id].name)).slice(0,q.data.count??(x.players[actor].hand.length-7))}};
 }else a=legal.find(a=>['ChooseTarget','SelectCards','ChooseReplacement','OrderTriggers','ChooseCommanderZone'].includes(a.type))??legal[0];
 assert(a,JSON.stringify({q,legal}));
 submit(actor,a);
}
assert.equal(stages,2);assert.equal(sacrificed,2);assert.equal(targetChosen,2);
console.log(JSON.stringify({seed,actions,activated:stages,drawFromChangedPowerDeath:true}));
e.clear_game_state();
