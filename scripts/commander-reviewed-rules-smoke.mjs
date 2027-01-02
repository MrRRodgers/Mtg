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
    commander: ["Talrand, Sky Summoner"],
    main_deck: ["Vedalken Humiliator", ...Array(98).fill("Island")],
    sideboard: [],
  },
  {
    commander: ["Tymna the Weaver"],
    main_deck: ["Primaris Chaplain", ...Array(49).fill("Plains"), ...Array(49).fill("Swamp")],
    sideboard: [],
  },
  {
    commander: ["Massacre Girl"],
    main_deck: Array(99).fill("Swamp"),
    sideboard: [],
  },
  {
    commander: ["Krenko, Mob Boss"],
    main_deck: ["Stranglehold", ...Array(98).fill("Mountain")],
    sideboard: [],
  },
  {
    commander: ["Zurgo Bellstriker"],
    main_deck: ["Bloodthirster", ...Array(98).fill("Mountain")],
    sideboard: [],
  },
  {
    commander: ["Disa the Restless"],
    main_deck: Array(99).fill("Forest"),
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
// The dynamic named token's source-linked mana cost has only been verified
// when Disa creates it directly. Keep the Aura's granted-ability gap visible.
const grantedToken = engine.evaluate_deck_compatibility_js({
  commander: ["Glissa Sunseeker"], main_deck: ["Tarmogoyf Nest", ...Array(98).fill("Forest")],
  sideboard: [], selected_format: "Commander", selected_match_type: "Bo1", player_count: 4, summary_only: false,
});
assert.equal(grantedToken.selected_format_compatible, true, JSON.stringify(grantedToken));
assert.deepEqual(grantedToken.coverage.unsupported_cards.map(card => card.name), ["Tarmogoyf Nest"], JSON.stringify(grantedToken.coverage));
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
// All exact 41 reviewed search mechanics in one legal deck. Keep the
// Boonweaver attachment warning until that full interaction is proven.
const searchCards = [
  "Angrath's Fury",
  "Ashiok's Forerunner",
  "Basri's Aegis",
  "Boonweaver Giant",
  "Chandra's Firemaw",
  "Delivery Moogle",
  "Domri's Nodorog",
  "Dovin's Dismissal",
  "Elspeth's Devotee",
  "Ethereal Elk",
  "Fang-Druid Summoner",
  "Finale of Devastation",
  "Garruk's Warsteed",
  "Gate to the Afterlife",
  "Gideon's Battle Cry",
  "Goldmane Griffin",
  "Grand Master of Flowers",
  "Grasping Current",
  "Jace's Ruse",
  "Last Light of Durin's Day",
  "Liliana's Scorn",
  "Niambi, Faithful Healer",
  "Oko's Hospitality",
  "Ral's Dispersal",
  "Raven Clan War-Axe",
  "Rhythmic Water Vortex",
  "Rowan's Stalwarts",
  "Runed Crown",
  "Runeforge Champion",
  "Sanctum of All",
  "Sorin's Guide",
  "Sun-Blessed Mount",
  "Tale of Momo",
  "Teferi's Wavecaster",
  "Tezzeret's Betrayal",
  "The First Doctor",
  "Tower Winder",
  "Visage of Bolas",
  "Vraska's Scorn",
  "Vraska's Stoneglare",
  "Yanling's Harbinger"
];
const multiZoneDeck = engine.evaluate_deck_compatibility_js({
  commander: ["Rukarumel, Biologist"],
  main_deck: [...searchCards, ...Array(99 - searchCards.length).fill("Island")],
  sideboard: [], selected_format: "Commander", selected_match_type: "Bo1", player_count: 4, summary_only: false,
});
assert.equal(multiZoneDeck.selected_format_compatible, true, JSON.stringify(multiZoneDeck));
assert.equal(multiZoneDeck.coverage.total_unique, 43);
assert.equal(multiZoneDeck.coverage.supported_unique, 42, JSON.stringify(multiZoneDeck.coverage));
assert.deepEqual(multiZoneDeck.coverage.unsupported_cards.map(card => card.name), ["Boonweaver Giant"]);
assert.deepEqual(multiZoneDeck.coverage.unsupported_cards[0].gaps, ["Misparse:condition_wrong"]);
console.log("Verified 40 repaired multi-zone cards supported (including Finale of Devastation); Boonweaver attachment warning retained.");
const preconBatchCards = [
  "Contaminated Drink",
  "Havoc Eater",
  "Nuclear Fallout",
  "Otherworldly Escort",
  "Perception Bobblehead",
  "Spectacular Showdown",
  "Trouble in Pairs"
];
const preconBatch = engine.evaluate_deck_compatibility_js({
  commander: ["Rukarumel, Biologist"], main_deck: [...preconBatchCards, ...Array(99 - preconBatchCards.length).fill("Island")],
  sideboard: [], selected_format: "Commander", selected_match_type: "Bo1", player_count: 4, summary_only: false,
});
assert.equal(preconBatch.selected_format_compatible, true, JSON.stringify(preconBatch));
assert.equal(preconBatch.coverage.total_unique, preconBatchCards.length + 2);
assert.deepEqual(preconBatch.coverage.unsupported_cards, [], JSON.stringify(preconBatch.coverage));
console.log("Verified precon support:", preconBatchCards.join(", "));
const secondPreconCards = [
  "Animal Friend",
  "Bloatfly Swarm",
  "Cait, Cage Brawler",
  "Ian the Reckless",
  "Jason Bright, Glowing Prophet",
  "Lily Bowen, Raging Grandma",
  "Marcus, Mutant Mayor",
  "Nelly Borca, Impulsive Accuser",
  "Nightkin Ambusher",
  "Prisoner's Dilemma",
  "Silver Shroud Costume",
  "Strong, the Brutish Thespian",
  "Vault 12: The Necropolis",
  "Winding Constrictor"
];
const secondPreconDeck = engine.evaluate_deck_compatibility_js({
  commander: ["Rukarumel, Biologist"], main_deck: [...secondPreconCards, ...Array(99 - secondPreconCards.length).fill("Island")],
  sideboard: [], selected_format: "Commander", selected_match_type: "Bo1", player_count: 4, summary_only: false,
});
assert.equal(secondPreconDeck.selected_format_compatible, true, JSON.stringify(secondPreconDeck));
assert.equal(secondPreconDeck.coverage.total_unique, secondPreconCards.length + 2);
assert.deepEqual(secondPreconDeck.coverage.unsupported_cards, [], JSON.stringify(secondPreconDeck.coverage));
console.log("Verified second precon support:", secondPreconCards.join(", "));
const thirdPreconCards = ["Feather, Radiant Arbiter", "Hot Pursuit", "Mariposa Military Base", "Mob Verdict", "Nuka-Nuke Launcher", "Raul, Trouble Shooter", "Struggle for Project Purity", "Vault 21: House Gambit"];
const thirdPreconDeck = engine.evaluate_deck_compatibility_js({
  commander: ["Rukarumel, Biologist"], main_deck: [...thirdPreconCards, ...Array(99 - thirdPreconCards.length).fill("Island")],
  sideboard: [], selected_format: "Commander", selected_match_type: "Bo1", player_count: 4, summary_only: false,
});
assert.equal(thirdPreconDeck.selected_format_compatible, true, JSON.stringify(thirdPreconDeck));
assert.equal(thirdPreconDeck.coverage.total_unique, thirdPreconCards.length + 2);
assert.deepEqual(thirdPreconDeck.coverage.unsupported_cards, [], JSON.stringify(thirdPreconDeck.coverage));
console.log("Verified third precon support:", thirdPreconCards.join(", "));
const fourthPreconCards = ["Cass, Hand of Vengeance", "Lumbering Megasloth", "Tato Farmer", "The Master, Transcendent"];
const fourthPreconDeck = engine.evaluate_deck_compatibility_js({
  commander: ["Rukarumel, Biologist"], main_deck: [...fourthPreconCards, ...Array(99 - fourthPreconCards.length).fill("Island")],
  sideboard: [], selected_format: "Commander", selected_match_type: "Bo1", player_count: 4, summary_only: false,
});
assert.equal(fourthPreconDeck.selected_format_compatible, true, JSON.stringify(fourthPreconDeck));
assert.equal(fourthPreconDeck.coverage.total_unique, fourthPreconCards.length + 2);
assert.deepEqual(fourthPreconDeck.coverage.unsupported_cards, [], JSON.stringify(fourthPreconDeck.coverage));
console.log("Verified fourth precon support:", fourthPreconCards.join(", "));
const finalPreconCards = ["Three Dog, Galaxy News DJ", "Stalking Leonin"];
const finalPreconDeck = engine.evaluate_deck_compatibility_js({
  commander: ["Rukarumel, Biologist"], main_deck: [...finalPreconCards, ...Array(99 - finalPreconCards.length).fill("Island")],
  sideboard: [], selected_format: "Commander", selected_match_type: "Bo1", player_count: 4, summary_only: false,
});
assert.equal(finalPreconDeck.selected_format_compatible, true, JSON.stringify(finalPreconDeck));
assert.equal(finalPreconDeck.coverage.total_unique, finalPreconCards.length + 2);
assert.equal(finalPreconDeck.coverage.supported_unique, 3, JSON.stringify(finalPreconDeck.coverage));
assert.deepEqual(finalPreconDeck.coverage.unsupported_cards.map(card => card.name), ["Stalking Leonin"], JSON.stringify(finalPreconDeck.coverage));
assert.deepEqual(finalPreconDeck.coverage.unsupported_cards[0].gaps, ["HouseRule:secret_linked_opponent_reveal_all"], JSON.stringify(finalPreconDeck.coverage));
console.log("Verified Three Dog supported and Stalking Leonin playable repeated-choice house rule disclosed.");
console.log("Exact new browser engine and reviewed data recognize every targeted card.");
