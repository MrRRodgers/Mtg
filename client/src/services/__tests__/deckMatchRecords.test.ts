import { beforeEach, describe, expect, it } from "vitest";
import { DECK_METADATA_KEY, STORAGE_KEY_PREFIX, captureSavedDeck, deleteDeck, moveSavedDeck, writeSavedDeckData } from "../../constants/storage";
import { withSavedDeckLibrary } from "../savedDeckTransaction";
import { bindSoloDeckMatch, getDeckMatchRecord, observeSoloDeckMatch, recordSoloDeckOutcome } from "../deckMatchRecords";
import { buildGameState, buildPlayers, buildPriorityWaitingFor } from "../../test/factories/gameStateFactory";

const deck = JSON.stringify({ main: [{ name: "Island", count: 99 }], sideboard: [] });
function save(name: string) { localStorage.setItem(STORAGE_KEY_PREFIX + name, deck); }
function board(winner: number | null) {
  return buildGameState({ players: buildPlayers([0, 1, 2, 3]), waiting_for: { type: "GameOver", data: { winner } } });
}

beforeEach(() => { localStorage.clear(); });

describe("local solo Commander deck records", () => {
  it("records completed four-player matches once, starts separate decks at zero, and preserves draws", async () => {
    save("Jaws"); save("Pirates");
    await bindSoloDeckMatch("game-a", "Jaws");
    observeSoloDeckMatch("game-a", board(0));
    // Reloads, rerenders or a repeated game-over event do not double count.
    observeSoloDeckMatch("game-a", board(0));
    await bindSoloDeckMatch("game-b", "Jaws");
    observeSoloDeckMatch("game-b", board(2));
    await bindSoloDeckMatch("game-c", "Jaws");
    observeSoloDeckMatch("game-c", board(null));
    await bindSoloDeckMatch("game-d", "Pirates");
    observeSoloDeckMatch("game-d", board(3));
    expect(getDeckMatchRecord("Jaws")).toEqual({ wins: 1, losses: 1, draws: 1, winRate: 33 });
    expect(getDeckMatchRecord("Pirates")).toEqual({ wins: 0, losses: 1, draws: 0, winRate: 0 });
  });

  it("does not count unbound or abandoned games; records an actual concession", async () => {
    save("Jaws");
    await bindSoloDeckMatch("abandoned", "Jaws");
    observeSoloDeckMatch("old-save", board(0));
    expect(getDeckMatchRecord("Jaws").winRate).toBeNull();
    await bindSoloDeckMatch("conceded", "Jaws");
    recordSoloDeckOutcome("conceded", "loss");
    recordSoloDeckOutcome("conceded", "loss");
    expect(getDeckMatchRecord("Jaws")).toEqual({ wins: 0, losses: 1, draws: 0, winRate: 0 });
  });

  it("records human elimination before the other bots finish and removes it on undo", async () => {
    save("Jaws");
    await bindSoloDeckMatch("game", "Jaws");
    const players = buildPlayers([0, 1, 2, 3]);
    observeSoloDeckMatch("game", buildGameState({ players: players.map((p) => p.id === 0 ? { ...p, is_eliminated: true } : p), waiting_for: buildPriorityWaitingFor() }));
    expect(getDeckMatchRecord("Jaws").losses).toBe(1);
    observeSoloDeckMatch("game", buildGameState({ players: players.map((p) => p.id === 0 ? { ...p, is_eliminated: true } : p), waiting_for: { type: "GameOver", data: { winner: null } } }));
    expect(getDeckMatchRecord("Jaws").losses).toBe(1);
    observeSoloDeckMatch("game", buildGameState({ players, waiting_for: buildPriorityWaitingFor() }));
    expect(getDeckMatchRecord("Jaws").losses).toBe(0);
  });

  it("does not misattribute a match to a replacement deck while setup is in flight", async () => {
    save("Jaws");
    const selected = captureSavedDeck("Jaws");
    localStorage.setItem(STORAGE_KEY_PREFIX + "Jaws", JSON.stringify({ main: [{ name: "Mountain", count: 99 }], sideboard: [] }));
    await bindSoloDeckMatch("stale-selection", selected);
    observeSoloDeckMatch("stale-selection", board(0));
    expect(getDeckMatchRecord("Jaws").wins).toBe(0);
  });
  it("follows rename but does not assign old history to a deleted-and-reimported deck", async () => {
    save("Jaws");
    await bindSoloDeckMatch("win", "Jaws");
    observeSoloDeckMatch("win", board(0));
    await withSavedDeckLibrary((txn) => {
      moveSavedDeck(txn, "Jaws", "Shark");
      writeSavedDeckData(txn, "Shark", deck);
    });
    expect(getDeckMatchRecord("Shark").wins).toBe(1);
    expect(getDeckMatchRecord("Jaws").wins).toBe(0);
    await withSavedDeckLibrary((txn) => deleteDeck(txn, captureSavedDeck("Shark")));
    save("Shark");
    await bindSoloDeckMatch("new", "Shark");
    expect(getDeckMatchRecord("Shark").wins).toBe(0);
    expect(JSON.parse(localStorage.getItem(DECK_METADATA_KEY)!).Shark.matchRecordId).toBeTruthy();
  });
});
