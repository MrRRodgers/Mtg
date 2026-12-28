import type { GameState } from "../adapter/types";
import { captureSavedDeck, ensureDeckMatchRecordId, getDeckMeta, isRandomDeckSelection, type SavedDeckSnapshot } from "../constants/storage";
import { isGameVictory } from "../viewmodel/gameResult";
import { withSavedDeckLibraryOrSkip } from "./savedDeckTransaction";

// This ledger is intentionally device-local, outside the portable/cloud profile.
// Each game owns a separate key, so different tabs cannot lose each other's
// result by replacing a shared aggregate. No history is inferred for old saves.
const MATCH_KEY_PREFIX = "phase-solo-deck-match:";
export const DECK_RECORD_CHANGED = "phase:deck-record-changed";
export type DeckMatchOutcome = "win" | "loss" | "draw";
type MatchRecord = { deckId: string; outcome: DeckMatchOutcome | null };
export type DeckMatchRecord = { wins: number; losses: number; draws: number; winRate: number | null };

function readRecord(key: string): MatchRecord | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const r = value as MatchRecord;
    return typeof r.deckId === "string" && [null, "win", "loss", "draw"].includes(r.outcome) ? r : null;
  } catch { return null; }
}

function writeRecord(key: string, value: MatchRecord): void {
  localStorage.setItem(key, JSON.stringify(value));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(DECK_RECORD_CHANGED));
}

/** Bind the actual deck used, not whichever deck happens to be selected later.
 *  Failure to write statistics must never stop a game from starting. */
export async function bindSoloDeckMatch(gameId: string, deck: string | SavedDeckSnapshot | null): Promise<void> {
  if (!gameId || !deck) return;
  const deckName = typeof deck === "string" ? deck : deck.name;
  if (isRandomDeckSelection(deckName)) return;
  try {
    const key = MATCH_KEY_PREFIX + gameId;
    const snapshot = typeof deck === "string" ? captureSavedDeck(deckName) : deck;
    if (snapshot.raw === null || readRecord(key)?.outcome) return;
    const result = await withSavedDeckLibraryOrSkip((txn) => ensureDeckMatchRecordId(txn, snapshot), "run-unguarded");
    if (result.status === "committed" && result.value && !readRecord(key)?.outcome) {
      writeRecord(key, { deckId: result.value, outcome: null });
    }
  } catch (error) { console.warn("Could not bind local deck match record", error); }
}

/** Idempotent by the actual game ID. Explicit concessions count as losses,
 *  even when three bots would otherwise continue their game after we leave. */
export function recordSoloDeckOutcome(gameId: string, outcome: DeckMatchOutcome | null): void {
  try {
    const key = MATCH_KEY_PREFIX + gameId;
    const existing = readRecord(key);
    if (!existing || existing.outcome === outcome) return;
    writeRecord(key, { ...existing, outcome });
  } catch (error) { console.warn("Could not save local deck match record", error); }
}

/** A player eliminated in a Commander pod has lost even if the other
 *  seats keep playing. A genuine undo back to an alive, nonterminal state
 *  removes the prior provisional result, rather than double-counting. */
export function observeSoloDeckMatch(gameId: string, state: GameState): void {
  const local = state.players.find((p) => p.id === 0);
  if (!local) return;
  const terminal = state.waiting_for;
  if (terminal.type === "GameOver") {
    const winner = terminal.data.winner;
    recordSoloDeckOutcome(gameId, winner === null ? (local.is_eliminated ? "loss" : "draw") : isGameVictory(winner, 0, state.derived) ? "win" : "loss");
  } else if (local.is_eliminated) {
    recordSoloDeckOutcome(gameId, "loss");
  } else {
    recordSoloDeckOutcome(gameId, null);
  }
}

/** A renamed deck retains its stable identity; deleting/reimporting one does
 *  not accidentally inherit records from an unrelated former deck. */
export function getDeckMatchRecord(deckName: string): DeckMatchRecord {
  let wins = 0, losses = 0, draws = 0;
  try {
    const id = getDeckMeta(deckName)?.matchRecordId;
    if (id) for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(MATCH_KEY_PREFIX)) continue;
      const match = readRecord(key);
      if (match?.deckId !== id) continue;
      if (match.outcome === "win") wins++;
      else if (match.outcome === "loss") losses++;
      else if (match.outcome === "draw") draws++;
    }
  } catch { /* storage unavailable: display an empty record */ }
  const completed = wins + losses + draws;
  return { wins, losses, draws, winRate: completed ? Math.round(100 * wins / completed) : null };
}
