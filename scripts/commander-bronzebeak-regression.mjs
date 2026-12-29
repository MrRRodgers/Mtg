/** Exact production WASM + card database regression. A legal four-player
 * Commander game exercises the printed Bronzebeak Foragers ETB (CR 115.1,
 * 603.3d, 610.3), and its linked activated ability (CR 607.2a).
 * No fixture state is mutated. Seed 593 and submitted deck lists place the
 * four nonbasic test cards in their real shuffled opening hands.
 * node commander-bronzebeak-regression.mjs JS WASM DB [pending-save-path]
 */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [js, wasm, db, savePath] = process.argv.slice(2);
assert(js && wasm && db);
const e = await import(pathToFileURL(resolve(js)).href);
await e.default({ module_or_path: await WebAssembly.compile(await readFile(wasm)) });
assert(e.load_card_database(await readFile(db)) > 36_000);
const config = e.getFormatRegistry().find(x => x.format === 'Commander').default_config;
const decks = [
  { commander: ['Isamaru, Hound of Konda'], main_deck: [...Array(65).fill('Plains'), 'Bronzebeak Foragers', ...Array(33).fill('Snow-Covered Plains')], sideboard: [] },
  { commander: ['Zurgo Bellstriker'], main_deck: ['Impact Tremors', ...Array(14).fill('Mountain'), 'Flame Slash', ...Array(83).fill('Snow-Covered Mountain')], sideboard: [] },
  { commander: ['Skrelv, Defector Mite'], main_deck: [...Array(70).fill('Plains'), 'Sol Ring', ...Array(28).fill('Snow-Covered Plains')], sideboard: [] },
  { commander: ['Kytheon, Hero of Akros'], main_deck: Array(99).fill('Plains'), sideboard: [] },
];
for (const deck of decks) {
  const report = e.evaluate_deck_compatibility_js({ ...deck, selected_format: 'Commander', selected_match_type: 'Bo1', player_count: 4, summary_only: false });
  assert(report.selected_format_compatible, JSON.stringify(report));
  if (deck === decks[0]) assert(!report.coverage.unsupported_cards.some(card => card.name === 'Bronzebeak Foragers'), JSON.stringify(report.coverage));
}
const exact = () => JSON.parse(e.export_game_state_json()).state;
const s = () => e.get_game_state().state;
const seed = 593;
e.clear_game_state();
e.initialize_game({ player: decks[0], opponent: decks[1], ai_decks: decks.slice(2), ai_difficulties: ['Medium', 'Medium', 'Medium'] }, seed, config, { match_type: 'Bo1' }, 4, 0);
const initial = exact();
const id = name => Object.values(initial.objects).find(o => o.name === name).id;
const source = id('Bronzebeak Foragers'), enchantment = id('Impact Tremors'), removal = id('Flame Slash'), artifact = id('Sol Ring');
const [own, red, white, skip] = decks.map(d => id(d.commander[0]));
for (const [player, card] of [[0, source], [1, enchantment], [1, removal], [2, artifact]]) assert(initial.players[player].hand.includes(card), 'test card must be in opening hand');
const submit = (player, action) => {
  const r = e.submit_action(player, action);
  assert.equal(r.status, 'applied', JSON.stringify({ player, action, status: r.status }));
};
for (let p=0; p<4; p++) submit(p, { type: 'MulliganDecision', data: { choice: { type: 'Keep' } } });

let cast = false, exiled = false, activated = false, used = false, removed = false, choseX = false, preActivationLife, actions = 0;
const decisions = [];
for (; actions < 1700; actions++) {
  const g = s(), q = g.waiting_for, player = q.data?.player ?? q.data?.pending?.[0]?.player;
  assert(player != null, JSON.stringify(q));
  const zone = card => g.objects[card]?.zone, on = card => zone(card) === 'Battlefield';
  if (cast && !exiled && zone(enchantment) === 'Exile' && zone(artifact) === 'Exile') {
    exiled = true;
    assert.deepEqual(decisions, [enchantment, artifact, null]);
    assert([own, red, white, skip].every(on), 'alternative permanents and skipped opponent remain untouched');
    const links = exact().exile_links.filter(x => x.source_id === source);
    assert.deepEqual(links.map(x => x.exiled_id).sort((a,b) => a-b), [enchantment, artifact].sort((a,b) => a-b));
    assert(links.every(x => Object.hasOwn(x.kind, 'UntilSourceLeaves')), 'both exiles are linked to the source leaving');
  }
  if (activated && !used && zone(artifact) === 'Graveyard') {
    used = true;
    assert(choseX);
    assert.equal(g.players[0].life, preActivationLife + 1, 'X=1 grants exactly one life');
    assert.equal(zone(enchantment), 'Exile', 'only selected exiled card with mana value X moves');
    const links = exact().exile_links.filter(x => x.source_id === source);
    assert.deepEqual(links.map(x => x.exiled_id), [enchantment]);
  }
  if (removed && zone(source) === 'Graveyard') {
    assert(on(enchantment), 'linked enchantment returns with the source leaving');
    assert.equal(g.objects[enchantment].controller, 1);
    assert.equal(zone(artifact), 'Graveyard', 'a card that already left exile cannot return');
    assert(!exact().exile_links.some(x => x.source_id === source));
    break;
  }
  const legal = e.get_legal_actions_for_viewer_js(player).actions;
  let a;
  if (q.type === 'Priority') {
    a = legal.find(a => a.type === 'PlayLand');
    if (!a && !cast) {
      const wish = [[own], [red, enchantment], [white, artifact], [skip]][player];
      a = legal.find(a => a.type === 'CastSpell' && wish.includes(a.data.object_id));
    }
    if (!a && !cast && player === 0 && [own, red, enchantment, white, artifact, skip].every(on)) {
      a = legal.find(a => a.type === 'CastSpell' && a.data.object_id === source);
      if (a) cast = true;
    }
    if (!a && exiled && !activated && player === 0) {
      a = legal.find(a => a.type === 'ActivateAbility' && a.data.source_id === source && a.data.ability_index === 0);
      if (a) { activated = true; preActivationLife = g.players[0].life; }
    }
    if (!a && used && !removed && player === 1) {
      a = legal.find(a => a.type === 'CastSpell' && a.data.object_id === removal);
      if (a) removed = true;
    }
    a ??= legal.find(a => a.type === 'PassPriority');
  } else if (q.type === 'ChooseXValue') {
    assert(activated && player === 0 && !choseX);
    a = { type: 'ChooseX', data: { value: 1 } };
    choseX = true;
  } else if (q.type === 'TriggerTargetSelection') {
    assert(cast && !exiled && player === 0 && q.data.source_id === source);
    const choices = legal.filter(a => a.type === 'ChooseTarget');
    const slot = q.data.selection.current_slot;
    const seat = decisions.length + 1;
    assert.equal(slot, decisions.length * 2 + 1, 'one optional object slot after each auto-bound opponent');
    assert.equal(q.data.target_slots.length, 6);
    assert.deepEqual(q.data.selection.selected_slots.at(-1), { Player: seat });
    const expected = [[red, enchantment], [white, artifact], [skip]][decisions.length].sort((a,b) => a-b);
    const actual = choices.map(c => c.data.target?.Object).filter(Number.isInteger).sort((a,b) => a-b);
    assert.deepEqual(actual, expected, 'offer exactly that opponent’s nonland permanents, never lands, own cards or another opponent');
    assert(choices.some(c => c.data.target === null), 'every opponent choice can be skipped');
    if (!decisions.length && savePath) await writeFile(savePath, e.export_game_state_json());
    const target = [enchantment, artifact, null][decisions.length];
    decisions.push(target);
    a = choices.find(c => target === null ? c.data.target === null : c.data.target?.Object === target);
  } else if (q.type === 'TargetSelection') {
    const target = removed ? source : artifact;
    a = legal.find(a => a.type === 'ChooseTarget' && a.data.target?.Object === target);
  } else if (q.type === 'DeclareAttackers') a = { type: 'DeclareAttackers', data: { attacks: [] } };
  else if (q.type === 'DeclareBlockers') a = { type: 'DeclareBlockers', data: { assignments: [] } };
  else if (q.type === 'DiscardToHandSize' || q.type === 'DiscardChoice') a = { type: 'SelectCards', data: { cards: q.data.cards.filter(id => ['Plains', 'Mountain', 'Snow-Covered Plains', 'Snow-Covered Mountain'].includes(g.objects[id]?.name)).slice(0, q.data.count) } };
  else a = legal[0];
  assert(a, JSON.stringify({ q, player, cast, exiled, activated, used, removed, actions }));
  submit(player, a);
}
assert(cast && exiled && activated && used && removed && actions < 1700);
const result = exact();
assert.equal(result.objects[source].zone, 'Graveyard');
assert.equal(result.objects[enchantment].zone, 'Battlefield');
assert.equal(result.objects[artifact].zone, 'Graveyard');
console.log(JSON.stringify({ seed, actions, decisions, exactNonlandTargets: true, activatedX: 1, lifeGained: 1, returned: result.objects[enchantment].name, consumed: result.objects[artifact].name }));
e.clear_game_state();
