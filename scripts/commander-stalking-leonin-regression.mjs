/** Actual packaged WASM + card database, four legal Commander decks.
 * Deliberately retains the repeated-choice coverage warning. No restore,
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
assert.deepEqual(gaps, ["Effect:secret_linked_opponent_repeated_choice"],
  "ordinary support must be real, repeated ETB choice still explicitly unsupported");

const s = () => e.get_game_state().state;
const exact = () => JSON.parse(e.export_game_state_json()).state;
const eventType = event => event.type === "ChosenOpponentRevealed" || Object.hasOwn(event, "ChosenOpponentRevealed");
const seed = 593;

for (const choice of [1, 2]) {
  e.clear_game_state();
  e.initialize_game({
    player: decks[0], opponent: decks[1], ai_decks: decks.slice(2),
    ai_difficulties: ["Medium", "Medium", "Medium"],
  }, seed, config, { match_type: "Bo1" }, 4, 0);
  const initial = exact();
  const id = name => Object.values(initial.objects).find(o => o.name === name).id;
  const leonin = id("Stalking Leonin"), victim = id("Silvercoat Lion"), survivor = id("Isamaru, Hound of Konda");
  assert(initial.players[0].hand.includes(leonin) && initial.players[1].hand.includes(victim),
    "deterministic opening hands required");
  const reveals = [];
  const submit = (actor, action) => {
    const r = e.submit_action(actor, action);
    assert.equal(r.status, "applied", JSON.stringify({ actor, action, status: r.status }));
    const result = r.result ?? r;
    reveals.push(...(result.events ?? []).filter(eventType));
    return result;
  };
  const checkPrivate = () => {
    const owner = e.get_filtered_game_state(0).state.objects[leonin];
    assert.equal(owner.secret_linked_opponent?.opponent, choice, "chooser sees actual choice");
    assert.equal(owner.secret_linked_opponent?.chooser, 0);
    assert.equal(owner.secret_linked_opponent?.incarnation, owner.incarnation);
    assert.equal(owner.revealed_linked_opponent, undefined);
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
  let chose = false, attacked = false, activated = false, selected = false, finished = false, actions = 0;
  for (; actions < 1700; actions++) {
    const g = s(), q = g.waiting_for, actor = q.data?.player ?? q.data?.pending?.[0]?.player;
    assert(actor != null, JSON.stringify(q));
    const legal = e.get_legal_actions_for_viewer_js(actor).actions;
    const onBoard = n => g.objects[n]?.zone === "Battlefield";
    const activation = legal.find(a => a.type === "ActivateAbility" && a.data.source_id === leonin);
    let a;
    if (q.type === "Priority") {
      if (chose && !selected) checkPrivate();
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
          legal.find(a => a.type === "CastSpell" && [leonin, victim, survivor].includes(a.data.object_id));
      }
      a ??= legal.find(a => a.type === "PassPriority");
    } else if (q.type === "NamedChoice" && actor === 0 && !chose) {
      a = { type: "ChooseOption", data: { choice: String(choice) } };
      chose = true;
    } else if (q.type === "DeclareAttackers") {
      const ready = actor === 1 && chose && !attacked && onBoard(leonin) &&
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
      for (const viewer of [0, 1, 2, 3]) {
        const o = e.get_filtered_game_state(viewer).state.objects[leonin];
        assert.equal(o.secret_linked_opponent, undefined);
        assert.equal(o.revealed_linked_opponent?.opponent, choice, "paying reveal is public to every seat");
      }
      assert.equal(reveals.length, 1, "one and only one public reveal event");
    }
  }
  assert(chose && attacked && activated && selected && finished, "required complete legal four-seat sequence not executed");
  const g = s();
  assert.equal(g.objects[victim].zone, choice === 1 ? "Exile" : "Battlefield",
    "resolution exiles only a creature controlled by chosen opponent; unmatched target is legal but not exiled");
  assert.equal(g.objects[survivor].zone, "Battlefield", "unselected direct attacker remains");
  assert.equal(g.objects[leonin].zone, "Battlefield");
  console.log(JSON.stringify({ choice, actions, victim: g.objects[victim].zone, survivor: g.objects[survivor].zone, revealEvents: reveals.length, warning: gaps }));
}
e.clear_game_state();
