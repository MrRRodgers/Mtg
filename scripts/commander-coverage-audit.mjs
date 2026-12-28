/**
 * Audit exact packaged Commander coverage. This is not a gameplay test and
 * must never be treated as a claim that each supported card resolves perfectly.
 * No player saves are read. Deck frequency is the bundled public deck sample.
 * Usage: node <script> <engine JS> <WASM> <data JSON> <report JSON>
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [js, wasm, db, output] = process.argv.slice(2);
assert(js && wasm && db && output, "Provide all audit inputs");
const bytes = fs.readFileSync(db);
const records = JSON.parse(bytes);
const engine = await import(pathToFileURL(resolve(js)).href);
await engine.default({ module_or_path: await WebAssembly.compile(fs.readFileSync(wasm)) });
assert(engine.load_card_database(bytes) > 36_000, "Audit requires the full real database");
const frequency = new Map();
let deckCount = 0;
for (const feed of ["mtggoldfish-commander", "topdeck-cedh"]) {
  const decks = JSON.parse(fs.readFileSync("client/public/feeds/" + feed + ".json")).decks;
  for (const deck of decks) {
    deckCount++;
    const names = new Set([...deck.main, ...(deck.commander ?? [])].map(x => typeof x === "string" ? x : x.name));
    for (const n of names) frequency.set(n, (frequency.get(n) ?? 0) + 1);
  }
}
function audit(names) {
  const result = engine.evaluate_deck_compatibility_js({
    main_deck: names, sideboard: [], commander: [], player_count: 4, summary_only: false
  });
  assert.equal(result.coverage.total_unique, result.coverage.supported_unique + result.coverage.unsupported_cards.length);
  return {total: result.coverage.total_unique, supported: result.coverage.supported_unique,
    unsupported: result.coverage.unsupported_cards, unknown: result.unknown_cards};
}
// Coverage is computed independently of deck legality. These are batches of
// catalog entries, not playable decks. Distinct input names can share a canonical
// multi-face card key; report per-batch counts rather than a unique-card claim.
const names = [...new Set(Object.values(records).filter(c => c.legalities?.commander === "legal").map(c => c.name))].sort();
const sample = audit([...frequency.keys()]);
const catalog = {total:0,supported:0,unsupported:[],unknown:[]};
for (let i=0; i<names.length; i+=600) {
  const batch = audit(names.slice(i,i+600));
  catalog.total += batch.total; catalog.supported += batch.supported;
  catalog.unsupported.push(...batch.unsupported); catalog.unknown.push(...batch.unknown);
  if(i%6000===0) console.log("catalog batch progress", i, catalog.total, catalog.supported);
}
const grouped = new Map();
for (const card of catalog.unsupported) for (const gap of new Set(card.gaps)) {
  const entry = grouped.get(gap) ?? {count:0, examples:[]};
  entry.count++;
  if (entry.examples.length < 5) entry.examples.push(card.name);
  grouped.set(gap,entry);
}
const priorities = sample.unsupported.map(c => ({name:c.name, uses:frequency.get(c.name)??0,gaps:c.gaps})).sort((a,b)=>b.uses-a.uses||a.name.localeCompare(b.name));
const gapGroups = [...grouped].sort((a,b)=>b[1].count-a[1].count);
const report={deckCount, sample, catalog, submittedNames:names.length, frequency:Object.fromEntries(frequency), priorities, gapGroups};
fs.writeFileSync(output, JSON.stringify(report,null,2));
console.log(JSON.stringify({deckCount, sample:{total:sample.total,supported:sample.supported,unknown:sample.unknown.length}, catalog:{submittedNames:names.length,total:catalog.total,supported:catalog.supported,unknown:catalog.unknown.length}, priorities:priorities.slice(0,30), topGroups:gapGroups.slice(0,20)},null,2));
