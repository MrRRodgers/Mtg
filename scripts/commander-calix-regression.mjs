/** Actual packaged WASM & card-data, legal four-player Commander decks.
 * Drive ordinary legal land/spell/activation actions. Do not mutate fixtures.
 * Usage: node commander-calix-regression.mjs JS WASM DB [--old-data].
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [js, wasm, db] = process.argv.slice(2);
assert(js && wasm && db);
const oldData = process.argv.includes('--old-data');
const e = await import(pathToFileURL(resolve(js)).href);
await e.default({ module_or_path: await WebAssembly.compile(await readFile(wasm)) });
assert(e.load_card_database(await readFile(db)) > 36000);
const config = e.getFormatRegistry().find(x => x.format === 'Commander').default_config;
const calixName = "Calix, Destiny's Hand";
const anchorNames = ['Seal of Cleansing', 'Seal of Primordium'];
const creatures = ['Goblin Piker','Goblin Roughrider','Goblin Assailant','Goblin Mountaineer','Raging Goblin','Monastery Swiftspear','Goblin Raider'];
const basic = (commander, land) => ({ commander: [commander], main_deck: Array(99).fill(land), sideboard: [] });
const decks = [
  { commander: ['Sythis, Harvest\'s Hand'], main_deck: [calixName, ...anchorNames, ...Array(48).fill('Forest'), ...Array(48).fill('Plains')], sideboard: [] },
  basic('Isamaru, Hound of Konda','Plains'),
  { commander: ['Zurgo Bellstriker'], main_deck: [...creatures,...Array(99-creatures.length).fill('Mountain')], sideboard: [] },
  basic('Skrelv, Defector Mite','Plains')
];
for (const d of decks) {
  const c = e.evaluate_deck_compatibility_js({ ...d, selected_format: 'Commander', selected_match_type: 'Bo1', player_count: 4, summary_only: false });
  assert.equal(c.selected_format_compatible, true, JSON.stringify(c));
  if (d === decks[0]) {
    const gaps = c.coverage.unsupported_cards.find(x => x.name === calixName)?.gaps ?? [];
    if (oldData) assert(gaps.length > 0, 'prior card data must retain the explicit warning');
    else assert.deepEqual(gaps, [], 'the repaired full printed card must be supported');
    console.log({ gaps, oldData });
  }
}
const exact = () => JSON.parse(e.export_game_state_json()).state;
const s = () => e.get_game_state().state;
const init = seed => { e.clear_game_state(); e.initialize_game({ player: decks[0], opponent: decks[1], ai_decks: decks.slice(2), ai_difficulties: ['Medium','Medium','Medium'] }, seed, config, { match_type: 'Bo1' }, 4, 0); };
const on = (g,id) => g.objects[id]?.zone === 'Battlefield';
let state, seed, walker, anchor, victim, sythis, opponentCommanders;
for (seed=1;seed<=1000;seed++) {
  init(seed);
  const g = exact();
  const early = seat => [...g.players[seat].hand,...g.players[seat].library.slice(0,12)];
  const early0=early(0), early2=early(2);
  walker = early0.find(id=>g.objects[id]?.name===calixName);
  anchor = early0.find(id=>anchorNames.includes(g.objects[id]?.name));
  victim = early2.find(id=>creatures.includes(g.objects[id]?.name));
  sythis = Object.values(g.objects).find(o=>o.name==="Sythis, Harvest's Hand"&&o.owner===0)?.id;
  opponentCommanders=[1,3].map(seat=>Object.values(g.objects).find(o=>o.name===decks[seat].commander[0]&&o.owner===seat)?.id);
  if(walker&&anchor&&victim&&sythis&&opponentCommanders.every(Boolean)){state=g;break;}
}
assert(state,'a legal seed should draw Calix, a Seal, and an opposing creature');
console.log({ seed, anchor:state.objects[anchor].name, victim:state.objects[victim].name });
const submit = (actor,action) => {
  const r=e.submit_action(actor,action);
  assert.equal(r.status,'applied',JSON.stringify({actor,action,status:r.status,result:r.result}));
  return r;
};
for(let p=0;p<4;p++) submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let started=false, selected=0, exiled=false, sealStarted=false, sealChosen=false, witnessLink=false, actions=0;
for(;actions<2000;actions++){
  const g=s(), q=g.waiting_for, actor=q.data?.player??q.data?.pending?.[0]?.player;
  assert(actor!=null,JSON.stringify(q));
  if(actions%200===0) console.log({actions,turn:g.turn_number,phase:g.phase,started,selected,walker:g.objects[walker]?.zone,anchor:g.objects[anchor]?.zone,sythis:g.objects[sythis]?.zone,victim:g.objects[victim]?.zone});
  if(oldData&&started&&g.objects[victim]?.zone==='Exile'&&selected<2){
    assert.fail('old data omitted the mandatory second target');
  }
  if(started&&selected===2&&g.objects[victim]?.zone==='Exile'&&!exiled){
    exiled=true;
    assert(on(g,anchor)&&on(g,walker),'only chosen victim must move');
    const link=exact().exile_links.find(x=>x.exiled_id===victim);
    assert.equal(link.source_id,walker,'source provenance belongs to Calix');
    assert.equal(link.kind.UntilTargetLeaves.anchor.object_id,anchor,'return lifetime belongs to chosen enchantment');
    // Prove the NEW typed link survives an actual local autosave/reopen.
    const checkpoint=e.export_game_state_json();
    e.clear_game_state();
    e.restore_game_state(checkpoint);
    e.resume_restored_game_state();
    assert.deepEqual(exact().exile_links.find(x=>x.exiled_id===victim),link);
    assert.equal(exact().objects[victim].zone,'Exile');
    witnessLink=true;
    console.log({ exiled:true, restored:true, link });
  }
  if(sealChosen&&!on(g,anchor)){
    assert(on(g,victim),'CR 610.3: sacrificing the exact enchantment must return the victim immediately, before the Seal ability resolves');
    assert(g.stack.length>0,'return must occur while the Seal ability is still on the stack');
    assert(on(g,walker),'Calix does not need to leave');
    assert.equal(g.objects[victim].controller,2);
    console.log({ returnedImmediately:true, stackDepth:g.stack.length });
    break;
  }
  const legal=e.get_legal_actions_for_viewer_js(actor).actions;
  let a;
  if(q.type==='Priority'){
    if(!started&&actor===0&&on(g,walker)&&on(g,anchor)&&on(g,sythis)&&on(g,victim)&&opponentCommanders.every(id=>on(g,id))){
      a=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===walker&&a.data.ability_index===1);
      if(a)started=true;
    }
    if(exiled&&actor===0&&!sealStarted){
      a=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===anchor&&a.data.ability_index===0);
      if(a)sealStarted=true;
    }
    if(!a&&!started){
      a=legal.find(a=>a.type==='PlayLand');
      if(!a&&actor===0)a=legal.find(a=>a.type==='CastSpell'&&[walker,anchor,sythis].includes(a.data.object_id)&&!on(g,a.data.object_id));
      if(!a&&actor===2&&!on(g,victim))a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===victim);
      if(!a&&[1,3].includes(actor)){
        const id=opponentCommanders[actor===1?0:1];
        if(!on(g,id))a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===id);
      }
    }
    a??=legal.find(a=>a.type==='PassPriority');
  }else if(q.type==='TargetSelection'){
    const targets=legal.filter(a=>a.type==='ChooseTarget').map(a=>a.data.target?.Object);
    let target;
    if(sealStarted&&!sealChosen){target=sythis;sealChosen=true;}
    else{
      assert(started&&!exiled&&actor===0&&selected<2,JSON.stringify({q,actor,selected,exiled}));
      if(selected===0){
        assert(targets.includes(victim)&&!targets.includes(anchor)&&!targets.includes(sythis),'first target must be opposing creature/enchantment');
        target=victim;
      }else{
        assert(targets.includes(anchor)&&targets.includes(sythis)&&!targets.includes(victim),'second target must be own enchantment');
        target=anchor;
      }
      selected++;
    }
    a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===target);
    assert(a,JSON.stringify({q,targets,target}));
  }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
  else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
  else if(q.type==='DiscardChoice'){
    const cards=q.data.cards.filter(id=>['Plains','Forest','Mountain'].includes(g.objects[id]?.name));
    a={type:'SelectCards',data:{cards:cards.slice(0,q.data.count)}};
  }else{
    a=legal.find(a=>['ChooseCommanderZone','ChooseManaColor','ChooseReplacement','OrderTriggers','SelectCards'].includes(a.type));
  }
  assert(a,JSON.stringify({q,actor,started,selected,exiled,sealStarted}));
  submit(actor,a);
  if(started&&selected===1&&oldData&&s().waiting_for.type==='Priority'){
    assert.fail('old data omitted the mandatory second target');
  }
}
const g=exact();
assert(started&&selected===2&&witnessLink&&sealChosen&&on(g,victim)&&!on(g,anchor),'complete legal exile, chosen anchor sacrifice and immediate return required');
assert.equal(g.objects[victim].controller,2);
assert(!g.exile_links.some(x=>x.exiled_id===victim),'completed link must be consumed');
console.log(JSON.stringify({seed,actions,targets:selected,anchor:g.objects[anchor].name,victim:g.objects[victim].name,returned:true}));
e.clear_game_state();
