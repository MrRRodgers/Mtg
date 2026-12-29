/** Actual packaged WASM + card database, four legal Commander decks.
 * Deliberately retains the repeated-choice official-rules disclosure. No artificial restore,
 * synthetic ability invocation, debug action, or authoritative-state injection.
 * Usage: node scripts/commander-stalking-leonin-regression.mjs <JS> <WASM> <database>
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [js, wasm, db] = process.argv.slice(2);
assert(js && wasm && db, "exact packaged files required");
const e = await import(pathToFileURL(resolve(js)).href);
await e.default({ module_or_path: await WebAssembly.compile(await readFile(wasm)) });
assert(e.load_card_database(await readFile(db)) > 36_000);
const config = e.getFormatRegistry().find(x => x.format === "Commander").default_config;
const deck = (commander, land, cards = []) => ({
  commander: [commander], main_deck: [...cards, ...Array(99 - cards.length).fill(land)], sideboard: [],
});
const decks = [
  deck("Akroma, Angel of Wrath", "Plains", ["Stalking Leonin"]),
  deck("Isamaru, Hound of Konda", "Plains", ["Silvercoat Lion"]),
  deck("Zurgo Bellstriker", "Mountain"),
  deck("Skrelv, Defector Mite", "Plains"),
];
const verdict = e.evaluate_deck_compatibility_js({
  ...decks[0], selected_format: "Commander", selected_match_type: "Bo1", player_count: 4, summary_only: false,
});
assert.equal(verdict.selected_format_compatible, true, JSON.stringify(verdict));
const gaps = verdict.coverage.unsupported_cards.find(c => c.name === "Stalking Leonin")?.gaps;
assert.deepEqual(gaps, ["HouseRule:secret_linked_opponent_reveal_all"],
  "ordinary support must be real, repeated ETB house rule explicitly disclosed");

const s = () => e.get_game_state().state;
const exact = () => JSON.parse(e.export_game_state_json()).state;
const eventType = event => event.type === "ChosenOpponentRevealed" || Object.hasOwn(event, "ChosenOpponentRevealed");
const baseSeed = 593;
const repeatedDecks = [
  deck("Akroma, Angel of Wrath", "Plains", ["Stalking Leonin", "Panharmonicon"]),
  ...decks.slice(1),
];
const initialize = (fixture, seed) => {
  e.clear_game_state();
  e.initialize_game({
    player: fixture[0], opponent: fixture[1], ai_decks: fixture.slice(2),
    ai_difficulties: ["Medium", "Medium", "Medium"],
  }, seed, config, { match_type: "Bo1" }, 4, 0);
};
const openingHas = (g, p, name) => g.players[p].hand.some(id => g.objects[id].name === name);
// Verified on the preceding packaged engine: seed 199 deals both P0 fixture
// cards in the opening hand and puts P1's Lion third in its library. This
// avoids an expensive probabilistic seed search and uses real draws.
const repeatedSeed=199;

for (const choices of [[1],[2],[1,2],[2,1],[2,3],[1,1]]) {
  const repeated=choices.length>1, seed=repeated?repeatedSeed:baseSeed;
  initialize(repeated?repeatedDecks:decks,seed);
  const initial = exact();
  const id = name => Object.values(initial.objects).find(o => o.name === name).id;
  const leonin = id("Stalking Leonin"), victim = id("Silvercoat Lion"), survivor = id("Isamaru, Hound of Konda");
  const panharmonicon = repeated ? id("Panharmonicon") : undefined;
  assert(initial.players[0].hand.includes(leonin), "deterministic Leonin opening hand required");
  if (repeated) {
    assert(initial.players[0].hand.includes(panharmonicon), "deterministic Panharmonicon opening hand required");
    assert.equal(initial.players[1].library.indexOf(victim),2,"real third draw must find second attacker");
  } else {
    assert(initial.players[1].hand.includes(victim),"deterministic Lion opening hand required");
  }
  const reveals = [];
  const submit = (actor, action) => {
    const r = e.submit_action(actor, action);
    assert.equal(r.status, "applied", JSON.stringify({ actor, action, status: r.status }));
    const result = r.result ?? r;
    reveals.push(...(result.events ?? []).filter(eventType));
    return result;
  };
  let chose = 0;
  const checkPrivate = () => {
    const owner = e.get_filtered_game_state(0).state.objects[leonin];
    assert.equal(owner.secret_linked_opponent?.opponent, choices[0], "chooser sees actual choice");
    assert.equal(owner.secret_linked_opponent?.chooser, 0);
    assert.equal(owner.secret_linked_opponent?.incarnation, owner.incarnation);
    assert.equal(owner.revealed_linked_opponent, undefined);
    assert.deepEqual((owner.additional_secret_linked_opponents??[]).map(x=>x.opponent),choices.slice(1,chose));
    assert.equal(!!owner.linked_opponent_house_rule_applies,chose>1);
    assert.deepEqual(owner.chosen_attributes ?? [], [], "not a generic publicly stored chosen player");
    for (const viewer of [1, 2, 3]) {
      const view = e.get_filtered_game_state(viewer).state;
      const o = view.objects[leonin];
      assert.equal(o.secret_linked_opponent, undefined, "opponent may not read secret");
      assert.equal(o.revealed_linked_opponent, undefined);
      assert.deepEqual(o.additional_secret_linked_opponents ?? [], []);
      assert.deepEqual(o.chosen_attributes ?? [], []);
      assert(view.last_named_choice == null, "no leaked generic last choice");
    }
    assert.equal(reveals.length, 0, "no reveal before paying cost");
  };
  for (let p = 0; p < 4; p++) submit(p, { type: "MulliganDecision", data: { choice: { type: "Keep" } } });
  let attacked = false, activated = false, selected = false, finished = false, actions = 0;
  let restoredPrivate=false, restoredPaid=false;
  for (; actions < 1700; actions++) {
    const g = s(), q = g.waiting_for, actor = q.data?.player ?? q.data?.pending?.[0]?.player;
    assert(actor != null, JSON.stringify(q));
    const legal = e.get_legal_actions_for_viewer_js(actor).actions;
    const onBoard = n => g.objects[n]?.zone === "Battlefield";
    const activation = legal.find(a => a.type === "ActivateAbility" && a.data.source_id === leonin);
    let a;
    if (q.type === "Priority") {
      if (chose && !selected) checkPrivate();
      if (repeated && chose===choices.length && !selected && !restoredPrivate && g.stack.length===0) {
        const saved=e.export_game_state_json();
        e.restore_game_state(saved);
        checkPrivate();
        restoredPrivate=true;
      }
      if (selected && g.stack.length === 0 && actor === 0) {
        assert(!activation, "the paid reveal must not be offered again while another attacker remains");
        finished = true;
        break;
      }
      if (attacked && actor === 0 && !activated) {
        assert(activation, "Leonin must offer the one-time reveal after both creatures attack its controller");
        a = activation;
        activated = true;
      }
      if (!a && !activated) {
        a = legal.find(a => a.type === "PlayLand") ??
          legal.find(a => a.type === "CastSpell" && [panharmonicon, leonin, victim, survivor].includes(a.data.object_id)
            && (a.data.object_id !== leonin || !repeated || onBoard(panharmonicon)));
      }
      a ??= legal.find(a => a.type === "PassPriority");
    } else if (q.type === "NamedChoice" && actor === 0 && chose<choices.length) {
      a = { type: "ChooseOption", data: { choice: String(choices[chose]) } };
      chose++;
    } else if (q.type === "DeclareAttackers") {
      const ready = actor === 1 && chose===choices.length && !attacked && onBoard(leonin) &&
        [victim, survivor].every(n => q.data.valid_attacker_ids.includes(n));
      a = { type: "DeclareAttackers", data: { attacks: ready ?
        [victim, survivor].map(n => [n, { type: "Player", data: 0 }]) : [] } };
      if (ready) attacked = true;
    } else if (q.type === "TargetSelection" && actor === 0 && activated && !selected) {
      checkPrivate(); // announcing is not paying the cost
      const targets = legal.filter(a => a.type === "ChooseTarget").map(a => a.data.target?.Object).filter(n => n != null);
      assert(targets.includes(victim) && targets.includes(survivor),
        "target legality checks direct attackers, not the secretly chosen controller");
      a = legal.find(a => a.type === "ChooseTarget" && a.data.target?.Object === victim);
      selected = true;
    } else if (q.type === "DeclareBlockers") {
      a = { type: "DeclareBlockers", data: { assignments: [] } };
    } else {
      a = legal.find(a => ["SelectCards", "ChooseTarget", "ChooseReplacement", "OrderTriggers", "ChooseCommanderZone"].includes(a.type)) ?? legal[0];
    }
    assert(a, JSON.stringify({ q, legal }));
    submit(actor, a);
    if (selected) {
      if (repeated && !restoredPaid) {
        const saved=e.export_game_state_json();
        e.restore_game_state(saved);
        restoredPaid=true;
      }
      for (const viewer of [0, 1, 2, 3]) {
        const o = e.get_filtered_game_state(viewer).state.objects[leonin];
        assert.equal(o.secret_linked_opponent, undefined);
        assert.equal(o.revealed_linked_opponent?.opponent, choices[0], "paying reveal is public to every seat");
        assert.deepEqual((o.additional_revealed_linked_opponents??[]).map(x=>x.opponent),choices.slice(1));
        assert.deepEqual(o.additional_secret_linked_opponents??[],[]);
        assert.deepEqual(o.chosen_attributes??[],[]);
      }
      assert.equal(reveals.length, choices.length, "one public reveal record per actual choice, only one paid activation");
    }
  }
  assert(chose===choices.length && attacked && activated && selected && finished, "required complete legal four-seat sequence not executed");
  const g = s();
  assert.equal(g.objects[victim].zone, choices.includes(1) ? "Exile" : "Battlefield",
    "resolution exiles only a creature controlled by chosen opponent; unmatched target is legal but not exiled");
  assert.equal(g.objects[survivor].zone, "Battlefield", "unselected direct attacker remains");
  assert.equal(g.objects[leonin].zone, "Battlefield");
  if(repeated) assert(restoredPrivate && restoredPaid, "trusted save restore must execute before and after payment");
  console.log(JSON.stringify({ choices, seed, actions, victim: g.objects[victim].zone, survivor: g.objects[survivor].zone, revealEvents: reveals.length, warning: gaps }));
}
e.clear_game_state();
