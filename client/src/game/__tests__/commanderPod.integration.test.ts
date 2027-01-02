/**
 * Commander Table: play a deterministic, genuine four-seat match against the
 * actual browser engine using four distinct legal Commander decks. This does
 * not mock rules, game state, legal actions, or the AI decision service.
 *
 * Requires engine_wasm_bg.wasm and the card-data.json used by the deployment.
 * From client/: pnpm exec vitest run --config vitest.integration.config.ts
 * --coverage.enabled=false src/game/__tests__/commanderPod.integration.test.ts
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import init, {
  clear_game_state,
  evaluate_deck_compatibility_js,
  get_ai_action_proposal,
  get_game_state,
  get_legal_actions_for_viewer_js,
  initialize_game,
  load_card_database,
  submit_action,
  submit_ai_action_proposal,
} from "@wasm/engine";
import type { AiActionProposal, GameAction, GameState, ObjectId } from "../../adapter/types";
import { FORMAT_DEFAULTS } from "../../stores/multiplayerStore";

const wasmPath = resolve(__dirname, "../../wasm/engine_wasm_bg.wasm");
const dataPath = resolve(__dirname, "../../../public/card-data.json");

const commanders = [
  ["Isamaru, Hound of Konda", "Plains"],
  ["Krenko, Mob Boss", "Mountain"],
  ["Talrand, Sky Summoner", "Island"],
  ["Ayara, First of Locthwain", "Swamp"],
] as const;
const decks = commanders.map(([commander, land]) => ({
  commander: [commander],
  main_deck: [...Array<string>(98).fill(land), "Sol Ring"],
  sideboard: [],
}));

type PodState = GameState & {
  command_zone: ObjectId[];
  commander_cast_count: Record<string, number>;
};
const state = (): PodState => get_game_state().state;
function submit(actor: number, action: GameAction) {
  const result = submit_action(actor, action);
  expect(result.status).toBe("applied");
  return result;
}

describe.skipIf(!existsSync(wasmPath) || !existsSync(dataPath))("Commander Table real four-seat pod", () => {
  beforeAll(async () => {
    await init({ module_or_path: await WebAssembly.compile(await readFile(wasmPath)) });
    load_card_database(await readFile(dataPath));
  }, 300_000);

  it("validates legal decks, starts at 40 life, takes the free mulligan and plays nine turns", () => {
    try {
      for (const deck of decks) {
        const verdict = evaluate_deck_compatibility_js({
          ...deck,
          selected_format: "Commander",
          selected_match_type: "Bo1",
          player_count: 4,
          summary_only: false,
        });
        expect(verdict.selected_format_compatible).toBe(true);
        expect(verdict.coverage.supported_unique).toBe(verdict.coverage.total_unique);
      }
      initialize_game({
        player: decks[0],
        opponent: decks[1],
        ai_decks: decks.slice(2),
        ai_difficulties: ["Medium", "Medium", "Medium"],
      }, 42, FORMAT_DEFAULTS.Commander, { match_type: "Bo1" }, 4, 0);

      const start = state();
      expect(start.players.map((p) => p.life)).toEqual([40, 40, 40, 40]);
      expect(start.players.every((p) => p.hand.length === 7 && p.library.length === 92)).toBe(true);
      expect(start.command_zone.map((id) => start.objects[id].name)).toEqual(commanders.map(([name]) => name));
      const humanCommander = start.command_zone[0];
      expect(start.waiting_for.type).toBe("MulliganDecision");

      submit(0, { type: "MulliganDecision", data: { choice: { type: "Mulligan" } } });
      for (let other = 1; other < 4; other++) {
        submit(other, { type: "MulliganDecision", data: { choice: { type: "Keep" } } });
      }
      const redraw = state();
      expect(redraw.waiting_for.type).toBe("MulliganDecision");
      if (redraw.waiting_for.type !== "MulliganDecision") throw new Error("Expected second mulligan decision");
      expect(redraw.waiting_for.data.pending.find((entry) => entry.player === 0)?.mulligan_count).toBe(1);
      expect(redraw.players[0].hand.length).toBe(7);
      submit(0, { type: "MulliganDecision", data: { choice: { type: "Keep" } } });
      expect(state().players[0].hand.length).toBe(7);

      const activeSeats = new Set<number>();
      const actors = new Set<number>();
      let humanLandPlays = 0;
      for (let step = 0; step < 300; step++) {
        const game = state();
        activeSeats.add(game.active_player);
        if (game.turn_number >= 9) break;
        const prompt = game.waiting_for as { type: string; data?: { player?: number; pending?: Array<{player: number}> } };
        const actor = prompt.data?.player ?? prompt.data?.pending?.[0]?.player;
        if (actor == null) throw new Error(`No decision owner for ${prompt.type}`);
        actors.add(actor);
        if (actor === 0 && prompt.type === "Priority") {
          const actions = get_legal_actions_for_viewer_js(0).actions as GameAction[];
          const land = actions.find((action) => action.type === "PlayLand");
          const commander = actions.find((action) =>
            action.type === "CastSpell" && game.objects[action.data.object_id]?.zone === "Command",
          );
          const action = land ?? commander ?? actions.find((row) => row.type === "PassPriority");
          expect(action).toBeDefined();
          if (!action) throw new Error("No offered human action");
          submit(actor, action);
          if (land) humanLandPlays++;
        } else {
          const proposal = get_ai_action_proposal("Medium", actor) as AiActionProposal | null;
          expect(proposal?.token).toBeTruthy();
          if (!proposal) throw new Error(`No AI proposal for seat ${actor}`);
          expect(submit_ai_action_proposal(proposal.token, proposal.actor, proposal.action).status).toBe("applied");
        }
      }
      const final = state();
      expect([...activeSeats].sort()).toEqual([0, 1, 2, 3]);
      expect([...actors].sort()).toEqual([0, 1, 2, 3]);
      expect(final.turn_number).toBeGreaterThanOrEqual(9);
      expect(humanLandPlays).toBeGreaterThanOrEqual(2);
      expect(final.commander_cast_count[humanCommander]).toBe(1);
      expect(final.objects[humanCommander].zone).toBe("Battlefield");
      for (const seat of [1, 2, 3]) {
        expect(final.battlefield.some((id) => final.objects[id].controller === seat)).toBe(true);
      }
    } finally {
      clear_game_state();
    }
  }, 300_000);
});
