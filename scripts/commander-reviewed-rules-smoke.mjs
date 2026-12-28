/**
 * Verify that the exact packaged browser engine accepts the exact generated
 * database and reports the repaired cards as supported in real legal decks.
 * Native integration tests separately exercise each actual resolution.
 * Usage: node scripts/commander-reviewed-rules-smoke.mjs <engine JS> <WASM> <card-data.json>
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [modulePath, wasmPath, dataPath] = process.argv.slice(2);
if (!modulePath || !wasmPath || !dataPath) throw new Error("Missing exact packaged engine/WASM/data paths");
const engine = await import(pathToFileURL(resolve(modulePath)).href);
const wasm = await readFile(wasmPath);
assert(WebAssembly.validate(wasm), "invalid browser WASM");
await engine.default({ module_or_path: await WebAssembly.compile(wasm) });
assert(engine.load_card_database(await readFile(dataPath)) > 36_000, "real database required");
const fixtures = [
  {
    commander: ["Rukarumel, Biologist"],
    main_deck: ["Neoform", "Vision Quest", ...Array(97).fill("Island")],
    sideboard: [],
  },
  {
    commander: ["Captain Jean-Luc Picard"],
    main_deck: Array(99).fill("Plains"),
    sideboard: [],
  },
  {
    commander: ["Rukarumel, Biologist"],
    main_deck: ["Arcane Adaptation", "Leyline of Transformation", ...Array(97).fill("Island")],
    sideboard: [],
  },
  {
    commander: ["Krenko, Mob Boss"],
    main_deck: ["Rain of Riches", "Territorial Hellkite", "Steel Hellkite", ...Array(96).fill("Mountain")],
    sideboard: [],
  },
  {
    commander: ["Grothama, All-Devouring"],
    main_deck: ["Selvala's Stampede", ...Array(98).fill("Forest")],
    sideboard: [],
  },
  {
    commander: ["Talrand, Sky Summoner"],
    main_deck: ["Mindbreak Trap", "Ertai's Scorn", ...Array(97).fill("Island")],
    sideboard: [],
  },
  {
    commander: ["Krenko, Mob Boss"],
    main_deck: ["Goblin Welder", "Reckless Endeavor", "Transmutation Font", ...Array(96).fill("Mountain")],
    sideboard: [],
  },
  {
    commander: ["Glissa Sunseeker"],
    main_deck: Array(99).fill("Forest"),
    sideboard: [],
  },
];
for (const deck of fixtures) {
  const verdict = engine.evaluate_deck_compatibility_js({
    ...deck, selected_format: "Commander", selected_match_type: "Bo1", player_count: 4, summary_only: false,
  });
  assert.equal(verdict.selected_format_compatible, true, JSON.stringify(verdict));
  console.log(deck.commander[0], JSON.stringify(verdict.coverage));
  assert.equal(verdict.coverage.supported_unique, verdict.coverage.total_unique, "Incomplete card rules remain in exact build");
}
const unproven = engine.evaluate_deck_compatibility_js({
  commander: ["Rukarumel, Biologist"],
  main_deck: ["Arcane Adaptation", "Leyline of Transformation", "Conspiracy", ...Array(96).fill("Island")],
  sideboard: [], selected_format: "Commander", selected_match_type: "Bo1", player_count: 4, summary_only: false,
});
assert.equal(unproven.selected_format_compatible, true, JSON.stringify(unproven));
assert.equal(unproven.coverage.total_unique, 5);
assert.equal(unproven.coverage.supported_unique, 4);
assert.deepEqual(unproven.coverage.unsupported_cards.map((card) => card.name), ["Conspiracy"]);
assert.deepEqual(unproven.coverage.unsupported_cards[0].gaps, ["Replacement:as_enters_projection"]);
console.log("Unproven Conspiracy entry replacement remains separately warned.");
const partial = engine.evaluate_deck_compatibility_js({
  commander: ["Rukarumel, Biologist"],
  main_deck: ["Finale of Devastation", ...Array(98).fill("Island")],
  sideboard: [], selected_format: "Commander", selected_match_type: "Bo1", player_count: 4, summary_only: false,
});
assert.equal(partial.selected_format_compatible, true, JSON.stringify(partial));
assert.equal(partial.coverage.total_unique, 3);
assert.equal(partial.coverage.supported_unique, 2);
assert.deepEqual(partial.coverage.unsupported_cards.map(card => card.name), ["Finale of Devastation"]);
console.log("Finale of Devastation remains separately warned until its full payoff is verified.");
console.log("Exact new browser engine and reviewed data recognize every targeted card.");
