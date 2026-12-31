import type { GameState } from "../adapter/types";
import type { GameMode } from "../stores/gameStore";
import { observeSoloDeckMatch } from "./deckMatchRecords";
import { loadActiveGame, needsDiscard, retireCompletedLocalGame } from "./gamePersistence";
import { isTerminalPersistedState } from "./gamePersistenceStore";

/** Observe only committed boards. Keep the terminal board live for final-board
 * review/export; retire just its resumable storage after recording the result.
 * Native / online terminal sessions retain their own acknowledgement protocol.
 * A BetweenGames Bo3 state is not a completed match. */
export function observeCommittedLocalMatch(gameId: string, gameMode: GameMode | null, state: GameState): void {
  if (gameMode === "ai" || gameMode === "native-ai") observeSoloDeckMatch(gameId, state);
  if ((gameMode !== "ai" && gameMode !== "local") || !isTerminalPersistedState(state)) return;
  const active = loadActiveGame();
  if (active?.id !== gameId || active.nativeSession || needsDiscard(gameId)) return;
  void retireCompletedLocalGame(gameId);
}
