/** Actual packaged WASM + reviewed Oracle data, four-player Commander.
 * CR 508.1/603.3d/115.1d/608.2d: one trigger per attacking player;
 * the attacker chooses the target and direction, but the Aura controller's
 * target legality still applies. Verify tap, untap, decline and non-enchanted
 * attack in actual matches. No synthetic game-state changes.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [js,wasm,db]=process.argv.slice(2);
assert(js&&wasm&&db);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36_000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const curseName='Curse of Inertia';
const seed=593;
const decks=[
  {commander:['Talrand, Sky Summoner'],main_deck:['Invisible Stalker',...Array(64).fill('Island'),curseName,...Array(33).fill('Snow-Covered Island')],sideboard:[]},
  {commander:['Isamaru, Hound of Konda'],main_deck:Array(99).fill('Plains'),sideboard:[]},
  {commander:['Zurgo Bellstriker'],main_deck:[...Array(70).fill('Mountain'),'Raging Goblin',...Array(28).fill('Snow-Covered Mountain')],sideboard:[]},
  {commander:['Kytheon, Hero of Akros'],main_deck:Array(99).fill('Plains'),sideboard:[]},
];
for(const deck of decks){
  const report=e.evaluate_deck_compatibility_js({...deck,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
  assert(report.selected_format_compatible,JSON.stringify(report));
  if(deck===decks[0])assert(!report.coverage.unsupported_cards.some(x=>x.name===curseName),JSON.stringify(report.coverage));
}
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const s=()=>e.get_game_state().state;
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
const initial=exact();
const id=name=>Object.values(initial.objects).find(o=>o.name===name).id;
const curse=id(curseName),stalker=id('Invisible Stalker'),zurgo=id('Zurgo Bellstriker'),goblin=id('Raging Goblin');
assert(initial.players[0].hand.includes(curse)&&initial.players[0].hand.includes(stalker)&&initial.players[2].hand.includes(goblin),'deterministic starting hands');
const submit=(actor,action)=>{
  const r=e.submit_action(actor,action);
  assert.equal(r.status,'applied',JSON.stringify({actor,action,status:r.status}));
};
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});

const cases=[
  {name:'wrong defender',defender:3},
  {name:'tap',defender:1,selected:stalker,expected:true},
  {name:'untap',defender:1,selected:goblin,expected:false},
  {name:'decline',defender:1,selected:stalker,expected:false}
];
let completed=[],active=null,curseCast=false,actions=0;
const casts=[[stalker,curse],[],[zurgo,goblin],[]];
for(;actions<2000;actions++){
  const g=s(), q=g.waiting_for, actor=q.data?.player??q.data?.pending?.[0]?.player;
  assert(actor!=null,JSON.stringify(q));
  const on=id=>g.objects[id]?.zone==='Battlefield';
  if(active&&q.type==='Priority'&&g.stack.length===0) {
    if(active.name==='wrong defender'){
      assert.equal(active.announced,0,'attacking another player must not trigger Curse');
    }else{
      assert.equal(active.announced,1,'two attacking creatures must produce exactly one Curse trigger');
      assert(active.choseOptional,'the attacker must make the resolution may choice');
      assert.equal(active.choseDirection,active.name!=='decline');
      assert.equal(g.objects[active.selected].tapped,active.expected);
      if(active.name==='untap')assert(g.combat.attackers.some(a=>a.object_id===goblin),'untapping does not remove the Goblin from combat');
    }
    completed.push(active.name);
    active=null;
    if(completed.length===cases.length)break;
  }
  const legal=e.get_legal_actions_for_viewer_js(actor).actions;
  let a;
  if(q.type==='Priority'){
    a=legal.find(a=>a.type==='PlayLand')??legal.find(a=>a.type==='CastSpell'&&casts[actor]?.includes(a.data.object_id));
    if(a?.type==='CastSpell'&&a.data.object_id===curse)curseCast=true;
    a??=legal.find(a=>a.type==='PassPriority');
  }else if(q.type==='TargetSelection'){
    assert(curseCast&&actor===0&&!on(curse),'choose the Aura host');
    a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Player===1);
  }else if(q.type==='DeclareAttackers'){
    const ready=!active&&actor===2&&completed.length<cases.length&&[curse,stalker,zurgo,goblin].every(on)
      &&[zurgo,goblin].every(id=>q.data.valid_attacker_ids.includes(id));
    if(ready){
      assert.deepEqual(g.objects[curse].attached_to,{type:'Player',data:1});
      active={...cases[completed.length],announced:0,choseOptional:false,choseDirection:false};
      assert(!g.objects[stalker].tapped,'untapped Hexproof test target before combat');
    }
    a={type:'DeclareAttackers',data:{attacks:ready?[zurgo,goblin].map(id=>[id,{type:'Player',data:active.defender}]):[]}};
  }else if(q.type==='TriggerTargetSelection'){
    assert(active&&active.name!=='wrong defender');
    assert.equal(q.data.source_id,curse);
    assert.equal(actor,2,'the attacking player, not aura controller or defender, announces');
    assert.equal(q.data.target_slots.length,1);
    assert.equal(++active.announced,1);
    assert(legal.some(a=>a.type==='ChooseTarget'&&a.data.target?.Object===stalker),'Aura controller’s hexproof creature must remain legal for attacker-choice');
    if(active.name==='untap')assert(g.objects[goblin].tapped);
    a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===active.selected);
  }else if(q.type==='OptionalEffectChoice'){
    assert(active&&!active.choseOptional&&active.announced===1);
    assert.equal(actor,2,'the attacking player decides whether to perform the effect');
    active.choseOptional=true;
    a={type:'DecideOptionalEffect',data:{accept:active.name!=='decline'}};
  }else if(q.type==='ChooseOneOfBranch'){
    assert(active&&active.choseOptional&&!active.choseDirection&&active.name!=='decline');
    assert.equal(actor,2,'the attacking player selects the direction');
    assert.equal(q.data.controller,0,'the Curse controller remains the ability controller');
    assert.equal(q.data.source_id,curse);
    assert.deepEqual(q.data.parent_targets,[{Object:active.selected}]);
    const labels=q.data.branch_descriptions;
    assert.deepEqual(labels.map(x=>x.toLowerCase()),['tap','untap']);
    active.choseDirection=true;
    a={type:'ChooseBranch',data:{index:active.name==='tap'?0:1}};
  }else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
  else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>['Island','Snow-Covered Island','Mountain','Snow-Covered Mountain','Plains'].includes(g.objects[id]?.name)).slice(0,q.data.count)}};
  else a=legal[0];
  assert(a,JSON.stringify({q,actor,completed,active,actions}));
  submit(actor,a);
}
assert.deepEqual(completed,cases.map(x=>x.name));
assert(actions<2000);
console.log(JSON.stringify({seed,actions,completed,attackerChoosesTarget:true,attackerChoosesDirection:true,controllerTargetLegality:true,oneTriggerPerAttack:true}));
e.clear_game_state();
