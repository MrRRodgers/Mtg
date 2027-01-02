import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import init, {
  clear_game_state, export_game_state_json, getFormatRegistry, get_legal_actions_for_viewer_js, initialize_game, local_game_position, submit_action,
} from "@wasm/engine";
import { INTEGRATION_CARDS_PATH } from "../../test/helpers/integrationCards";
import type { GameAction, LocalGamePosition, TrustedGameStateEnvelope } from "../types";
import { WasmAdapter } from "../wasm-adapter";

const RUNADI = "Runadi, Behemoth Caller";
const PLACEHOLDER_TAG = '{"$u64":"18446744073709551615"}';

let adapter: WasmAdapter;

/** One card of the fixture as raw text: parsing it here would round its large integers. */
async function readRawCard(name: string): Promise<string> {
  const key = name.toLowerCase();
  const text = await readFile(resolve(INTEGRATION_CARDS_PATH, `${key[0]}.jsonl`), "utf8");
  const prefix = `{"key":${JSON.stringify(key)},"card":`;
  const line = text.split("\n").find((record) => record.startsWith(prefix));
  if (!line) throw new Error(`${name} is not in the card fixture`);
  return `${JSON.stringify(key)}:${line.trimEnd().slice(prefix.length, -1)}`;
}

beforeAll(async () => {
  const bytes = await readFile(resolve(__dirname, "../../wasm/engine_wasm_bg.wasm"));
  await init({ module_or_path: await WebAssembly.compile(bytes) });
  const cards = `{${(await Promise.all(["Forest", RUNADI, "Mountain", "Island", "Plains", "Wastes", "Rograkh, Son of Rohgahh", "Isamaru, Hound of Konda", "Hope of Ghirapur", "Baral, Chief of Compliance", "Lightning Bolt", "Prodigal Sorcerer", "Grizzly Bears"].map(readRawCard))).join(",")}}`;
  vi.stubGlobal("Worker", undefined);
  vi.stubGlobal("fetch", async () => new Response(cards));
  adapter = new WasmAdapter();
  await adapter.initialize();
  await adapter.warmCardDatabase();
}, 300_000);

afterAll(() => {
  adapter?.dispose();
  clear_game_state();
  vi.unstubAllGlobals();
});

function snapshot(): TrustedGameStateEnvelope {
  return JSON.parse(export_game_state_json()) as TrustedGameStateEnvelope;
}

function act(action: GameAction, actor = 0) {
  expect(submit_action(actor, action).status, action.type).toBe("applied");
}

it("undoes a pass with a card that holds the triggering-spell placeholder in hand", async () => {
  const deck = { main_deck: Array<string>(60).fill("Forest"), sideboard: [], commander: [] };
  initialize_game({ player: deck, opponent: deck, ai_decks: [] }, 42, null, null, 2, 0);
  const keep: GameAction = { type: "MulliganDecision", data: { choice: { type: "Keep" } } };
  act(keep);
  act(keep, 1);
  act({ type: "Debug", data: { type: "SetPhase", data: { phase: "PreCombatMain", active_player: 0 } } });
  act({ type: "Debug", data: { type: "CreateCard", data: {
    card_name: RUNADI, owner: 0, zone: "Hand", run_etb: false, nonlegendary: false, creation_kind: "Card", count: 1,
  } } });
  const before = snapshot().state;
  const runadi = before.players[0].hand.find((id) => before.objects[id].name === RUNADI);
  if (runadi === undefined) throw new Error("Expected Runadi in hand");
  expect(before.waiting_for).toEqual({ type: "Priority", data: { player: 0 } });
  expect(before.stack).toHaveLength(0);
  expect(before.pending_replacement ?? null).toBeNull();

  const position = local_game_position() as LocalGamePosition;
  const receipt = await adapter.mutateLocal({
    command: { kind: "action", actor: 0, action: { type: "PassPriority" } },
    installation: position.installation,
    captureBefore: true,
  }, { admit: () => true, posted() {}, settled() {}, failed() {} });
  if (receipt.kind !== "completed" || !receipt.checkpoint) throw new Error("Expected an Undo checkpoint");
  expect(receipt.outcome.status).toBe("applied");
  expect(JSON.stringify(receipt.checkpoint.state)).toContain(PLACEHOLDER_TAG);
  expect(snapshot().state.waiting_for).not.toEqual(before.waiting_for);

  await expect(adapter.undoToCheckpoint(receipt.checkpoint)).resolves.toEqual({ status: "restored" });
  const restored = snapshot().state;
  expect(restored.waiting_for).toEqual(before.waiting_for);
  expect(restored.players[0].hand).toEqual(before.players[0].hand);
  const definitions = restored.objects[runadi].trigger_definitions;
  expect(JSON.stringify(definitions)).toContain(PLACEHOLDER_TAG);
  expect(definitions).toEqual(before.objects[runadi].trigger_definitions);
}, 60_000);

// A genuine four-player combat response, rather than a synthetic stack.
// The earlier Bolt and attack must survive undo of the mistaken tap cost.
it("undoes a tapped creature response before blockers without rewinding combat", async () => {
  const cfg = { ...getFormatRegistry().find((x: { format: string }) => x.format === "Commander").default_config, allow_debug_actions: true };
  const decks = [
    ["Baral, Chief of Compliance", "Island"], ["Rograkh, Son of Rohgahh", "Mountain"],
    ["Isamaru, Hound of Konda", "Plains"], ["Hope of Ghirapur", "Wastes"],
  ].map(([commander, land]) => ({ commander: [commander], main_deck: Array<string>(99).fill(land), sideboard: [] }));
  initialize_game({ player: decks[0], opponent: decks[1], ai_decks: decks.slice(2) }, 123, cfg, { match_type: "Bo1" }, 4, 0);
  for (let p = 0; p < 4; p++) act({ type: "MulliganDecision", data: { choice: { type: "Keep" } } }, p);
  const create = (card_name: string, owner: number, zone: "Battlefield" | "Hand" = "Battlefield") => {
    const existing = new Set(Object.keys(snapshot().state.objects));
    act({ type: "Debug", data: { type: "CreateCard", data: {
      card_name, owner, zone, run_etb: false, nonlegendary: false, creation_kind: "Card", count: 1,
    } } });
    const created = Object.values(snapshot().state.objects).find(o => !existing.has(String(o.id)));
    if (!created) throw new Error("Expected created object: " + card_name);
    return created.id;
  };
  const sorcerer = create("Prodigal Sorcerer", 0);
  const attacker = create("Grizzly Bears", 1);
  const bolt = create("Lightning Bolt", 1, "Hand");
  create("Mountain", 1);
  for (const object_id of [sorcerer, attacker]) act({ type: "Debug", data: { type: "SetSummoningSickness", data: { object_id, sick: false } } });
  act({ type: "Debug", data: { type: "SetPhase", data: { phase: "BeginCombat", active_player: 1 } } });
  for (let i = 0; i < 12; i++) {
    const q = snapshot().state.waiting_for;
    if (q.type !== "Priority") break;
    act({ type: "PassPriority" }, q.data.player);
  }
  expect(snapshot().state.waiting_for.type).toBe("DeclareAttackers");
  act({ type: "DeclareAttackers", data: { attacks: [[attacker, { type: "Player", data: 0 }]] } }, 1);
  const legal = (player: number): GameAction[] => get_legal_actions_for_viewer_js(player).actions;
  const cast = legal(1).find(a => a.type === "CastSpell" && a.data.object_id === bolt);
  if (!cast) throw new Error("Expected Lightning Bolt in combat priority window");
  act(cast, 1);
  while (snapshot().state.waiting_for.type === "TargetSelection") act({ type: "ChooseTarget", data: { target: { Player: 2 } } }, 1);
  for (let i = 0; i < 4; i++) {
    const q = snapshot().state.waiting_for;
    if (q.type !== "Priority" || q.data.player === 0) break;
    act({ type: "PassPriority" }, q.data.player);
  }
  const before = snapshot().state;
  expect(before.phase).toBe("DeclareAttackers");
  expect(before.waiting_for).toEqual({ type: "Priority", data: { player: 0 } });
  expect(before.stack.map(s => s.source_id)).toEqual([bolt]);
  expect(before.objects[sorcerer].tapped).toBe(false);
  const activation = legal(0).find(a => a.type === "ActivateAbility" && a.data.source_id === sorcerer);
  if (!activation) throw new Error("Expected legal creature response");
  const position = local_game_position() as LocalGamePosition;
  const receipt = await adapter.mutateLocal({
    command: { kind: "action", actor: 0, action: activation },
    installation: position.installation, captureBefore: true,
  }, { admit: () => true, posted() {}, settled() {}, failed() {} });
  if (receipt.kind !== "completed" || !receipt.checkpoint) throw new Error("Missing checkpoint for activation in response");
  expect(receipt.outcome.status).toBe("applied");
  while (snapshot().state.waiting_for.type === "TargetSelection") act({ type: "ChooseTarget", data: { target: { Player: 3 } } });
  expect(snapshot().state.objects[sorcerer].tapped).toBe(true);
  expect(snapshot().state.stack.map(s => s.source_id)).toEqual([bolt, sorcerer]);
  await expect(adapter.undoToCheckpoint(receipt.checkpoint)).resolves.toEqual({ status: "restored" });
  const restored = snapshot().state;
  expect(restored.turn_number).toBe(before.turn_number);
  expect(restored.phase).toBe(before.phase);
  expect(restored.stack).toEqual(before.stack);
  expect(restored.combat).toEqual(before.combat);
  expect(restored.waiting_for).toEqual(before.waiting_for);
  expect(restored.objects[sorcerer].tapped).toBe(false);
  // Drive the restored board forward to the real block declaration.
  for (let i = 0; i < 20; i++) {
    const q = snapshot().state.waiting_for;
    if (q.type !== "Priority") break;
    act({ type: "PassPriority" }, q.data.player);
  }
  const q = snapshot().state.waiting_for;
  expect(q.type).toBe("DeclareBlockers");
  if (q.type === "DeclareBlockers") expect(q.data.valid_blocker_ids).toContain(sorcerer);
}, 90_000);
