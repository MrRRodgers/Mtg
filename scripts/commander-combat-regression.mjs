/**
 * Commander Table live-engine combat regression (no fabricated card data or state).
 * Usage: node scripts/commander-combat-regression.mjs <engine JS module> <WASM> <card-data.json>
 * For the production build, supply the exact JS/WASM URLs saved locally and its pinned card data.
 * Both matches are advanced solely using valid engine actions.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [modulePath, wasmPath, dataPath] = process.argv.slice(2);
if (!modulePath || !wasmPath || !dataPath) {
  throw new Error("Usage: node commander-combat-regression.mjs <engine JS> <WASM> <card-data.json>");
}
const engine = await import(pathToFileURL(resolve(modulePath)).href);
const wasm = await readFile(wasmPath);
assert(WebAssembly.validate(wasm), "invalid or incomplete engine module");
await engine.default({ module_or_path: await WebAssembly.compile(wasm) });
const count = engine.load_card_database(await readFile(dataPath));
assert(count > 36_000, "real card database required");
const config = engine.getFormatRegistry().find((item) => item.format === "Commander").default_config;
const deck = (commander, land, singleCard) => ({
  commander: [commander],
  main_deck: [...(singleCard ? [singleCard] : []), ...Array(singleCard ? 98 : 99).fill(land)],
  sideboard: [],
});
const player = deck("Jaws, Relentless Predator", "Mountain", "Piggy Bank");
const state = () => engine.get_game_state().state;
const submit = (actor, action) => {
  const result = engine.submit_action(actor, action);
  assert.equal(result.status, "applied", JSON.stringify({ actor, action, status: result.status }));
};

function run({ seats, seed, commander }) {
  engine.clear_game_state();
  const opponent = commander
    ? deck("Codsworth, Handy Helper", "Plains")
    : deck("Isamaru, Hound of Konda", "Plains", "Codsworth, Handy Helper");
  const ai_decks = seats === 4
    ? [deck("Talrand, Sky Summoner", "Island"), deck("Ayara, First of Locthwain", "Swamp")]
    : [];
  engine.initialize_game(
    { player, opponent, ...(seats === 4 ? { ai_decks, ai_difficulties: ["Medium", "Medium", "Medium"] } : {}) },
    seed, config, { match_type: "Bo1" }, seats, 0,
  );
  // Only this new, local simulated match is inspected. No state is modified.
  const start = JSON.parse(engine.export_game_state_json()).state;
  const pig = start.players[0].hand.find((id) => start.objects[id].name === "Piggy Bank");
  const cod = Object.values(start.objects).find((card) => card.name === "Codsworth, Handy Helper").id;
  assert(pig && cod, "fixture cards must exist");
  if (!commander) assert(start.players[1].hand.includes(cod), "deterministic Codsworth opening");
  for (let seat = 0; seat < seats; seat++) {
    submit(seat, { type: "MulliganDecision", data: { choice: { type: "Keep" } } });
  }
  let blocked = false;
  let actions = 0;
  for (; actions < 1000; actions++) {
    const s = state();
    if (blocked && s.objects[pig].zone === "Graveyard" && s.objects[cod].zone === "Graveyard"
      && s.stack.length === 0 && s.battlefield.some((id) => s.objects[id].name === "Treasure")) {
      break;
    }
    const prompt = s.waiting_for;
    const actor = prompt.data?.player ?? prompt.data?.pending?.[0]?.player;
    assert(actor != null, "every prompt has an actor");
    const legal = engine.get_legal_actions_for_viewer_js(actor).actions;
    let action;
    if (prompt.type === "Priority") {
      if (!blocked) {
        action = legal.find((a) => a.type === "PlayLand")
          ?? legal.find((a) => a.type === "CastSpell" && a.data.object_id === (actor === 0 ? pig : actor === 1 ? cod : -1));
      }
      action ??= legal.find((a) => a.type === "PassPriority");
    } else if (prompt.type === "DeclareAttackers") {
      const ready = actor === 1 && s.objects[pig].zone === "Battlefield"
        && prompt.data.valid_attacker_ids.includes(cod);
      if (ready) {
        assert.deepEqual([s.objects[cod].power, s.objects[cod].toughness], [2, 3]);
        assert.deepEqual([s.objects[pig].power, s.objects[pig].toughness], [3, 2]);
      }
      action = { type: "DeclareAttackers", data: { attacks: ready ? [[cod, { type: "Player", data: 0 }]] : [] } };
    } else if (prompt.type === "DeclareBlockers") {
      const ready = actor === 0 && prompt.data.valid_blocker_ids.includes(pig)
        && prompt.data.valid_block_targets[pig]?.includes(cod);
      action = { type: "DeclareBlockers", data: { assignments: ready ? [[pig, cod]] : [] } };
      blocked ||= ready;
    } else {
      // Decline the tested commander's optional command-zone move so that
      // both destroyed cards can be verified at their owner's graveyard.
      action = legal.find((a) => a.type === "ChooseCommanderZone" || a.type === "SelectCards"
        || a.type === "ChooseTarget" || a.type === "ChooseReplacement" || a.type === "OrderTriggers")
        ?? legal[0];
    }
    assert(action, JSON.stringify(prompt));
    submit(actor, action);
  }
  const s = state();
  const result = {
    seats, seed, actions, blocked,
    pig: s.objects[pig].zone,
    codsworth: s.objects[cod].zone,
    treasure: s.battlefield.some((id) => s.objects[id].name === "Treasure" && s.objects[id].controller === 0),
    life: s.players.map((p) => p.life),
  };
  assert(blocked, "must execute the exact block");
  assert.equal(result.pig, "Graveyard");
  assert.equal(result.codsworth, "Graveyard");
  assert.equal(result.treasure, true);
  assert.deepEqual(result.life, Array(seats).fill(40));
  console.log(JSON.stringify(result));
}

try {
  run({ seats: 2, seed: 10, commander: true });
  run({ seats: 4, seed: 593, commander: false });
} finally {
  engine.clear_game_state();
}
