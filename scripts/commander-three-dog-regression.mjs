/** Actual packaged Commander engine and database. Four legal 100-card decks;
 * seed-selected ordinary opening draws; all state changes through submit_action.
 * Three Dog's first attack pays and sacrifices a chosen Aura; the separate
 * reflexive must make exact Aura copies attached to the other attackers only.
 * Also runs the decline path. Requires newly built WASM for attachment_hosts.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js, wasm, db] = process.argv.slice(2);
assert(js && wasm && db);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const creatures=['Memnite','Ornithopter','Gingerbrute','Hope of Ghirapur','Universal Automaton','Myr Scrapling','Eager Cadet','Savannah Lions','Elite Vanguard','Suntail Hawk','Sacred Cat',"Healer's Hawk",'Raging Goblin','Goblin Motivator','Fanatical Firebrand','Torch Courier','Akroan Crusader'];
const auras=['Holy Strength','Hyena Umbra',"Sentinel's Eyes",'Conviction','Madcap Skills',"Skyblade's Boon"];
const deck=(commander,land)=>({commander:[commander],main_deck:Array(99).fill(land),sideboard:[]});
const deckcards=[...creatures,...auras];
const half=Math.floor((99-deckcards.length)/2);
const decks=[{commander:['Three Dog, Galaxy News DJ'],main_deck:[...deckcards,...Array(half).fill('Plains'),...Array(99-deckcards.length-half).fill('Mountain')],sideboard:[]},deck('Isamaru, Hound of Konda','Plains'),deck('Zurgo Bellstriker','Mountain'),deck('Skrelv, Defector Mite','Plains')];
for(const d of decks) {
 assert.equal(d.main_deck.length,99);
 assert.equal(e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false}).selected_format_compatible,true,JSON.stringify(d.commander));
}
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const s=()=>e.get_game_state().state;
const init=seed=>{e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0)};
const nameOf=(g,id)=>g.objects[id]?.name;
const hostOf=o=>o?.attached_to?.type==='Object'?o.attached_to.data:null;
const onBoard=(g,id)=>g.objects[id]?.zone==='Battlefield';
const landCount=g=>Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===0&&o.card_types?.core_types.includes('Land')&&!o.tapped).length;
// No rewrites to decks after initialization, no manipulated zone or mana state.
// Pick a reachable hand: the first draws contain two Aura cards and three creatures.
const selectedSeed=23;
init(selectedSeed);
const starting=exact(),hand=starting.players[0].hand;
const coming=[...hand,...starting.players[0].library.slice(0,10)];
assert(hand.some(id=>nameOf(starting,id)==='Plains')&&hand.some(id=>nameOf(starting,id)==='Mountain')&&
   hand.filter(id=>creatures.includes(nameOf(starting,id))).length>=2&&
   coming.filter(id=>creatures.includes(nameOf(starting,id))).length>=3&&
   coming.filter(id=>auras.includes(nameOf(starting,id))).length>=2,
   'must preserve the deterministic legal opening and ordinary drawn Auras');
function run(decline){
 init(selectedSeed);
 const initial=exact(), earlier=[...initial.players[0].hand,...initial.players[0].library.slice(0,10)];
 const id=(name,player)=>Object.values(initial.objects).find(o=>o.name===name&&o.owner===player)?.id;
 const dog=id(decks[0].commander[0],0);
 const opps=decks.slice(1).map((d,i)=>id(d.commander[0],i+1));
 const bodies=earlier.filter(id=>creatures.includes(nameOf(initial,id))).slice(0,3);
 const auraIds=earlier.filter(id=>auras.includes(nameOf(initial,id))).slice(0,2);
 const [first,second,bystander]=bodies;
 const [sac,keep]=auraIds;
 assert(dog&&opps.every(x=>x!=null)&&bodies.length===3&&auraIds.length===2);
 console.log({seed:selectedSeed,decline,bodies:bodies.map(id=>nameOf(initial,id)),sac:nameOf(initial,sac),keep:nameOf(initial,keep)});
 const submittedEvents=[];
 const submit=(actor,a)=>{const r=e.submit_action(actor,a);assert.equal(r.status,'applied',JSON.stringify({actor,a,status:r.status}));submittedEvents.push(...(r.result?.events??[]));};
 for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
 let inCast=null,attack=false,chosen=false,optional=false,reflexive=false,untappedBefore=null,actions=0;
 for(;actions<2200;actions++){
   const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
   assert(actor!=null,JSON.stringify(q));
   if(attack&&q.type==='Priority'&&g.stack.length===0)break;
   if(attack&&chosen&&g.objects[sac]?.zone==='Graveyard'&&g.stack.length>0){
      const stack=exact().stack;
      const entry=stack.find(entry=>entry.source_id===dog&&entry.controller===0&&entry.kind?.type==='TriggeredAbility'&&entry.kind?.data?.ability?.effect?.type==='CopyTokenOf');
      if(entry){
        assert(entry.kind.data.ability.effect.attachment_hosts,'actual separate reflexive has a named host population');
        reflexive=true;
      }
   }
   const legal=e.get_legal_actions_for_viewer_js(actor).actions;
   let a;
   if(q.type==='Priority'){
     if(!attack){
       a=legal.find(x=>x.type==='PlayLand');
       if(!a&&actor===0){
         const want=[...bodies,dog,...(onBoard(g,dog)?auraIds:[])];
         a=legal.find(x=>x.type==='CastSpell'&&want.includes(x.data.object_id)&&!onBoard(g,x.data.object_id));
         if(a)inCast=a.data.object_id;
       }
       if(!a&&actor!==0&&!onBoard(g,opps[actor-1])){
         a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===opps[actor-1]);
         if(a)inCast=a.data.object_id;
       }
     }
     a??=legal.find(x=>x.type==='PassPriority');
   }else if(q.type==='DeclareAttackers'){
     const ready=!attack&&actor===0&&[dog,first,second].every(id=>q.data.valid_attacker_ids.includes(id))&&
       onBoard(g,bystander)&&opps.every(id=>onBoard(g,id))&&auraIds.every(id=>onBoard(g,id)&&hostOf(g.objects[id])===dog)&&landCount(g)>=2;
     if(ready){attack=true;untappedBefore=landCount(g);assert(untappedBefore>=2);}
     a={type:'DeclareAttackers',data:{attacks:ready?[[dog,{type:'Player',data:1}],[first,{type:'Player',data:2}],[second,{type:'Player',data:3}]]:[]}};
   }else if(q.type==='DeclareBlockers'){
     a={type:'DeclareBlockers',data:{assignments:[]}};
   }else if(q.type==='TargetSelection'){
     assert(actor===0&&auraIds.includes(inCast)&&!attack,'only real Aura spell target announcement is expected');
     a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===dog);
     assert(a,'Three Dog must be a legal Aura spell target');
   }else if(q.type==='OptionalEffectChoice'){
     assert(attack&&actor===0&&!optional,'exactly one Three Dog attack choice');
     optional=true;a={type:'DecideOptionalEffect',data:{accept:!decline}};
   }else if(q.type==='EffectZoneChoice'){
     assert(attack&&actor===0&&optional&&!decline&&!chosen,'choose which actual attached Aura to sacrifice');
     assert.deepEqual([...q.data.cards].sort((a,b)=>a-b),[...auraIds].sort((a,b)=>a-b));
     assert(q.data.cards.includes(sac)&&q.data.cards.includes(keep));
     chosen=true;a={type:'SelectCards',data:{cards:[sac]}};
   }else if(q.type==='DiscardChoice'){
     // Ordinary cleanup at maximum hand size can discard only extra basic lands.
     assert(!attack);
     const ids=q.data.cards.filter(id=>['Plains','Mountain'].includes(nameOf(g,id)));
     assert(ids.length>=q.data.count);
     a={type:'SelectCards',data:{cards:ids.slice(0,q.data.count)}};
   }else if(q.type==='OrderTriggers'){
     a=legal.find(x=>x.type==='OrderTriggers');
   }else{
     // A target/host-choice here would disprove Three Dog's untargeted, named attachments.
     assert(!attack,JSON.stringify({unexpected_after_attack:q,legal}));
     a=legal.find(x=>['ChooseCommanderZone','ChooseManaColor','ChooseReplacement','SelectCards'].includes(x.type));
   }
   assert(a,JSON.stringify({q,legal,attack,chosen}));
   submit(actor,a);
 }
 const g=exact();
 assert(attack&&optional,'must reach actual Three Dog attack and printed optional choice');
 assert.equal(g.waiting_for.type,'Priority');assert.equal(g.stack.length,0);
 assert.equal(landCount(g),untappedBefore-(decline?0:2),'exact {2} land payment, or no payment on decline');
 assert.equal(g.objects[keep].zone,'Battlefield');assert.equal(hostOf(g.objects[keep]),dog,'unselected Aura remains on Three Dog');
 const tokens=Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.is_token&&o.controller===0&&o.name===nameOf(initial,sac));
 const created=submittedEvents.filter(x=>x.type==='TokenCreated'&&g.objects[x.data?.object_id]?.name===nameOf(initial,sac));
 if(decline){
   assert(!chosen&&!reflexive);assert.equal(g.objects[sac].zone,'Battlefield');assert.equal(hostOf(g.objects[sac]),dog);
   assert.equal(tokens.length,0);assert.equal(created.length,0);
 }else{
   assert(chosen);assert.equal(g.objects[sac].zone,'Graveyard','actual chosen Aura sacrificed');
   assert(reflexive,JSON.stringify({reason:'distinct printed reflexive must be materialized on the stack',actions,attack,chosen,optional,sacrificed:g.objects[sac].zone,kept:g.objects[keep].zone,tokens:tokens.length,created:created.length,untappedBefore,untappedAfter:landCount(g)}));
   assert.deepEqual(tokens.map(hostOf).sort((a,b)=>a-b),[first,second].sort((a,b)=>a-b),'exactly one copy on each other attacker, no Three Dog/nonattacker/opponents');
   assert.equal(created.length,2,'exact token-creation events');
 }
 console.log(JSON.stringify({seed:selectedSeed,actions,decline,attack,optional,chosen,reflexive,untappedBefore,untappedAfter:landCount(g),copyHosts:tokens.map(hostOf),expected:decline?[]:[first,second]}));
}
if(process.argv.includes('--decline-only'))run(true);else{run(false);run(true);}
e.clear_game_state();
