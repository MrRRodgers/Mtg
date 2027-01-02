import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const [binding,wasm,db,mode='candidate',variant='interactive']=process.argv.slice(2);
assert(binding&&wasm&&db);
const e=await import(pathToFileURL(resolve(binding)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36000);
const interactive=variant==='interactive';
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const extras=[
 ['Walking Corpse','Dregscape Zombie','Gutter Skulk','Barony Vampire','Dreg Reaver','Dakmor Scorpion','Dune Beetle','Muck Rats','Nether Horror','Python','Cabal Evangel','Catacomb Slug'],
 ['Elite Vanguard','Savannah Lions','Silvercoat Lion','Glory Seeker','Alaborn Grenadier','Benalish Infantry','Devoted Hero','Dromoka Warrior','Expedition Envoy','Loyal Pegasus','Prowling Caracal','Raptor Companion'],
 ['Alpine Grizzly','Axebane Beast','Balduvian Bears','Barbary Apes','Bear Cub','Centaur Courser','Colossodon Yearling','Cylian Elf','Elvish Warrior','Forest Bear','Grizzly Bears','Kalonian Tusker'],
 ['Balduvian Barbarians','Barbarian Horde','Bonebreaker Giant','Borderland Minotaur','Capital Guard','Dwarven Trader','Falkenrath Reaver','Goblin Assailant','Goblin Cavaliers','Goblin Hero','Goblin Piker','Raging Goblin'] ];
const decks=[['Rankle, Master of Pranks','Swamp'],['Isamaru, Hound of Konda','Plains'],['Fynn, the Fangbearer','Forest'],['Zurgo Bellstriker','Mountain']].map(([c,l],seat)=>({commander:[c],main_deck:[...(interactive?extras[seat]:[]),...Array(99-(interactive?extras[seat].length:0)).fill(l)],sideboard:[]}));
for(const [i,d] of decks.entries()){
 const report=e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
 assert(report.selected_format_compatible,JSON.stringify(report));
 if(i===0)assert.equal(report.coverage.unsupported_cards.some(c=>c.name==='Rankle, Master of Pranks'),mode==='baseline',JSON.stringify(report.coverage));
}
const s=()=>e.get_game_state().state, exact=()=>JSON.parse(e.export_game_state_json()).state;
let events=[];function submit(p,a){const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,r}));events.push(...(r.result?.events??[]));}
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,config,{match_type:'Bo1'},4,0);
const start=exact(),ids=decks.map(d=>Object.values(start.objects).find(o=>o.name===d.commander[0]).id),rankle=ids[0];
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
const choices=(g,p)=>e.get_legal_actions_for_viewer_js(p).actions;
const extraIds=decks.map((_,p)=>Object.values(start.objects).filter(o=>o.owner===p&&extras[p].includes(o.name)).map(o=>o.id));
let attacked=false,save=null,extraChoice=[null,null,null,null];
for(let n=0;n<1600;n++){
 let g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=choices(g,p),a;
 if(q.type==='AbilityModeChoice'){assert(p===0&&attacked);console.log('READY',n,g.turn_number,JSON.stringify(q).slice(0,3000));save=e.export_game_state_json();break;}
 if(q.type==='Priority'){
  a=legal.find(a=>a.type==='PlayLand');
  a??=legal.find(a=>a.type==='CastSpell'&&ids.includes(a.data.object_id));
  if(!a&&interactive&&extraChoice[p]===null){
   a=legal.find(a=>a.type==='CastSpell'&&extraIds[p].includes(a.data.object_id));
   if(a)extraChoice[p]=a.data.object_id;
  }
  a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='DeclareAttackers'){
  if(p===0&&ids.every(i=>g.objects[i].zone==='Battlefield')&&(!interactive||extraChoice.every(i=>i!==null&&g.objects[i].zone==='Battlefield'))&&q.data.valid_attacker_ids.includes(rankle)){a={type:'DeclareAttackers',data:{attacks:[[rankle,{type:'Player',data:1}]]}};attacked=true;}
  else a={type:'DeclareAttackers',data:{attacks:[]}};
 }else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.slice(0,q.data.count)}};
 else a=legal[0];
 assert(a,JSON.stringify({q,p,legal}));submit(p,a);
}
assert(save,'actual combat -> modal');
let q=s().waiting_for;
assert.equal(q.data.modal.min_choices,mode==='baseline'?1:0);
assert.equal(q.data.modal.max_choices,3);
assert.equal(q.data.modal.allow_repeat_modes,false);
if(mode==='baseline'){
 const rejected=e.submit_action(0,{type:'SelectModes',data:{indices:[]}});
 console.log('BASELINE_EMPTY',JSON.stringify(rejected).slice(0,300));assert.notEqual(rejected.status,'applied');process.exit(0);
}
// An unrestricted modal still cannot choose duplicate modes.
const bad=e.submit_action(0,{type:'SelectModes',data:{indices:[0,0]}});
assert.notEqual(bad.status,'applied','cannot repeat a mode');
for(const modes of [[],[1],[2],[0],[0,1,2]]){
 e.restore_game_state(save);e.resume_restored_game_state();events=[];
 const pre=exact();assert.equal(pre.waiting_for.type,'AbilityModeChoice');
 submit(0,{type:'SelectModes',data:{indices:modes}});
 const picked=[];let done=false,discardedSeats=[],sacSeats=[];
 for(let n=0;n<150;n++){
  const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=choices(g,p);
  if(q.type==='Priority'&&g.stack.length===0){done=true;break;}
  let a;
  if(q.type==='Priority')a=legal.find(a=>a.type==='PassPriority');
  else if(q.type==='EffectZoneChoice'||q.type==='DiscardChoice'||q.type==='DiscardToHandSize'){
   console.log('choice',modes,q.type,p,JSON.stringify(q.data).slice(0,400));
   picked.push([q.type,p,q.data.effect_kind??null]);
   if(q.data.effect_kind==='Sacrifice'){
     assert(interactive&&q.data.cards.includes(extraChoice[p]));
     // Choices are collected in APNAP before any sacrifice moves.
     assert(extraChoice.every(i=>g.objects[i].zone==='Battlefield'));
     for(let seat=0;seat<4;seat++){
       assert.equal(g.players[seat].life,pre.players[seat].life-(modes.includes(1)?1:0),'all prior life mode before sacrifice');
       assert.equal(g.players[seat].hand.length,pre.players[seat].hand.length-(modes.includes(0)?1:0)+(modes.includes(1)?1:0),'all prior hand modes before sacrifice');
     }
     sacSeats.push(p);
     a={type:'SelectCards',data:{cards:[extraChoice[p]]}};
   }else{
     if(q.data.effect_kind==='Discard'){
       assert(g.players.every((pl,i)=>JSON.stringify(pl.hand)===JSON.stringify(pre.players[i].hand)&&pl.life===pre.players[i].life),'simultaneous discard before final answer, before next mode');
       discardedSeats.push(p);
     }
     a={type:'SelectCards',data:{cards:q.data.cards.slice(0,q.data.count)}};
   }
  }else if(q.type==='OptionalEffectChoice')a={type:'DecideOptionalEffect',data:{accept:true}};
  else a=legal[0];
  assert(a,JSON.stringify({q,p,legal}));submit(p,a);
 }
 assert(done,'ability resolves');
 const post=exact();
 for(let p=0;p<4;p++){
  assert.equal(post.players[p].life,pre.players[p].life-(modes.includes(1)?1:0),'life mode');
  assert.equal(post.players[p].hand.length,pre.players[p].hand.length-(modes.includes(0)?1:0)+(modes.includes(1)?1:0),'hand modes');
  assert.equal(post.objects[ids[p]].zone,!interactive&&modes.includes(2)?'Graveyard':'Battlefield','sac mode');
  if(interactive)assert.equal(post.objects[extraChoice[p]].zone,modes.includes(2)?'Graveyard':'Battlefield','selected extra sacrifice');
 }
 if(modes.includes(0))assert.deepEqual(discardedSeats,[0,1,2,3],'discard APNAP');
 if(interactive&&modes.includes(2))assert.deepEqual(sacSeats,[0,1,2,3],'sacrifice APNAP');
 console.log('MODE_PASS',modes,'choice count',picked.length,events.filter(e=>/Discard|ZoneChanged|LifeChanged|CardsDrawn/.test(e.type)).map(e=>e.type));
}
