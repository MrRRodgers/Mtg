/** Actual packaged WASM + reviewed Oracle database: original optional target
 * selection followed by mandatory copy, and independent copy retargeting.
 * CR 115.7d / 707.10 / 707.10c. All choices use genuine four-player games
 * and submitted engine actions; no synthetic save state mutation.
 * node commander-wild-ricochet-regression.mjs JS WASM DB
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [js, wasm, db] = process.argv.slice(2);
assert(js && wasm && db);
const e = await import(pathToFileURL(resolve(js)).href);
await e.default({ module_or_path: await WebAssembly.compile(await readFile(wasm)) });
assert(e.load_card_database(await readFile(db)) > 36_000);
const config = e.getFormatRegistry().find(x => x.format === 'Commander').default_config;
const seed = 593;
const card = 'Wild Ricochet';
const exact = () => JSON.parse(e.export_game_state_json()).state;
const s = () => e.get_game_state().state;
const target = (id) => ({ Player: id });
const submit = (player, action) => {
  const result = e.submit_action(player, action);
  assert.equal(result.status, 'applied', JSON.stringify({player, action, status:result.status}));
};

function run(spell, declineOriginal, keepCopyTarget = false) {
  const decks = [
    { commander: ['Krenko, Mob Boss'], main_deck: [...Array(65).fill('Mountain'), card, ...Array(33).fill('Snow-Covered Mountain')], sideboard: [] },
    { commander: ['Zurgo Bellstriker'], main_deck: [...Array(15).fill('Mountain'), spell, ...Array(83).fill('Snow-Covered Mountain')], sideboard: [] },
    { commander: ['Skrelv, Defector Mite'], main_deck: Array(99).fill('Plains'), sideboard: [] },
    { commander: ['Kytheon, Hero of Akros'], main_deck: Array(99).fill('Plains'), sideboard: [] },
  ];
  for (const deck of decks) {
    const report = e.evaluate_deck_compatibility_js({ ...deck, selected_format: 'Commander', selected_match_type: 'Bo1', player_count: 4, summary_only: false });
    assert(report.selected_format_compatible, JSON.stringify(report));
    if (deck === decks[0]) assert(!report.coverage.unsupported_cards.some(x => x.name === card), JSON.stringify(report.coverage));
  }
  e.clear_game_state();
  e.initialize_game({ player: decks[0], opponent: decks[1], ai_decks: decks.slice(2), ai_difficulties: ['Medium', 'Medium', 'Medium'] }, seed, config, { match_type: 'Bo1' }, 4, 0);
  const initial = exact();
  const id = name => Object.values(initial.objects).find(o => o.name === name).id;
  const original = id(spell), ricochet = id(card);
  assert(initial.players[0].hand.includes(ricochet) && initial.players[1].hand.includes(original), 'deterministic starting hands');
  for (let p=0; p<4; p++) submit(p, { type: 'MulliganDecision', data:{ choice:{ type:'Keep' } } });

  const hasTargets = spell === 'Lightning Bolt';
  let sourceCast=false, responseCast=false, originalChoice=false, originalRetarget=false, copyRetarget=false;
  let witnessedCopy=false, copyId, actions=0, targetBeforeCopy;
  for (; actions<1600; actions++) {
    const g=s(), q=g.waiting_for, player=q.data?.player ?? q.data?.pending?.[0]?.player;
    assert(player!=null, JSON.stringify(q));

    if (responseCast) {
      const stack = exact().stack;
      const originalEntry=stack.find(x=>x.id===original);
      // The copy is a new stack object with the original name, under seat 0;
      // it neither replaces nor changes control of the opponent's spell.
      const copiedEntry=stack.find(x=>x.id!==original && g.objects[x.id]?.name===spell);
      if(copiedEntry && originalEntry) {
        assert.equal(originalEntry.controller,1);
        assert.equal(copiedEntry.controller,0);
        assert(stack.indexOf(copiedEntry)>stack.indexOf(originalEntry),'copy resolves first');
        if(copyId!==undefined) assert.equal(copyId,copiedEntry.id);
        copyId=copiedEntry.id;
        witnessedCopy=true;
      }
      if(witnessedCopy && !stack.length && q.type==='Priority') break;
    }

    const legal=e.get_legal_actions_for_viewer_js(player).actions;
    let a;
    if (q.type==='Priority') {
      if (!sourceCast) {
        a=legal.find(a=>a.type==='PlayLand');
        // The replying player has four untapped mana sources before the
        // first spell is announced, avoiding a failed response for lack of mana.
        const p0Lands=Object.values(g.objects).filter(o=>o.controller===0&&o.zone==='Battlefield'&&['Mountain','Snow-Covered Mountain'].includes(o.name)&&!o.tapped).length;
        if(!a && player===1 && p0Lands>=4) {
          a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===original);
          sourceCast=!!a;
        }
      }
      if(!a && sourceCast && !responseCast && player===0 && g.stack.some(x=>x.id===original)) {
        a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===ricochet);
        responseCast=!!a;
      }
      a??=legal.find(a=>a.type==='PassPriority');
    } else if(q.type==='TargetSelection') {
      const desired=responseCast?{Object:original}:target(2);
      a=legal.find(a=>a.type==='ChooseTarget'&&JSON.stringify(a.data.target)===JSON.stringify(desired));
    } else if(q.type==='OptionalEffectChoice') {
      assert(responseCast && player===0&&!originalChoice);
      originalChoice=true;
      a={type:'DecideOptionalEffect',data:{accept:!declineOriginal}};
    } else if(q.type==='RetargetChoice') {
      assert(responseCast&&hasTargets&&player===0&&!declineOriginal&&!originalRetarget);
      assert.deepEqual(q.data.current_targets,[target(2)]);
      assert(q.data.slot_pools[0].some(x=>x.Player===3));
      originalRetarget=true;
      a={type:'RetargetSpell',data:{new_targets:[target(3)]}};
    } else if(q.type==='CopyRetarget') {
      assert(responseCast&&hasTargets&&player===0&&!copyRetarget);
      assert(q.data.copy_id!==original && q.data.copy_id!==ricochet);
      copyId=q.data.copy_id;
      targetBeforeCopy=declineOriginal?2:3;
      const orig=exact().stack.find(x=>x.id===original);
      assert.equal(orig.kind.data.ability.targets[0].Player, targetBeforeCopy, 'the original target must remain as chosen');
      // The copy must inherit the original's targets as modified immediately
      // before copying, and the chooser can retain them or pick a different one.
      assert.deepEqual(q.data.target_slots[0].current, target(targetBeforeCopy));
      assert(q.data.target_slots[0].can_keep);
      a=legal.find(a=>a.type==='ChooseTarget'&&(keepCopyTarget?a.data.target===null:a.data.target?.Player===1));
      copyRetarget=true;
    } else if(q.type==='DeclareAttackers') a={type:'DeclareAttackers',data:{attacks:[]}};
    else if(q.type==='DeclareBlockers') a={type:'DeclareBlockers',data:{assignments:[]}};
    else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice') a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>['Mountain','Snow-Covered Mountain','Plains'].includes(g.objects[id]?.name)).slice(0,q.data.count)}};
    else a=legal[0];
    assert(a,JSON.stringify({q,player,actions,sourceCast,responseCast}));
    submit(player,a);
  }
  assert(sourceCast&&responseCast&&witnessedCopy&&actions<1600,JSON.stringify({spell,actions,sourceCast,responseCast,witnessedCopy}));
  const g=s();
  assert.equal(g.objects[original].zone,'Graveyard');
  assert.equal(g.objects[ricochet].zone,'Graveyard');
  if(hasTargets) {
    assert(copyRetarget);
    assert.equal(originalRetarget,!declineOriginal);
    assert.deepEqual(g.players.map(p=>p.life), keepCopyTarget
      ? (declineOriginal?[40,40,34,40]:[40,40,40,34])
      : (declineOriginal?[40,37,37,40]:[40,37,40,37]));
  } else {
    assert(!originalRetarget && !copyRetarget, 'targetless spells need no targets');
    const pools=exact().players.slice(0,2).map(p=>p.mana_pool.mana.filter(m=>m.color==='Red').length);
    assert.deepEqual(pools,[5,5], 'Seething Song adds five red mana to both separate controllers');
  }
  console.log(JSON.stringify({spell,declineOriginal,keepCopyTarget,actions,copyId,originalChoice,originalRetarget,copyRetarget,life:g.players.map(p=>p.life)}));
  e.clear_game_state();
}
run('Lightning Bolt',true);
run('Lightning Bolt',false);
run('Lightning Bolt',false,true);
run('Seething Song',false);
