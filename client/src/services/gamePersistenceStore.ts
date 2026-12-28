import { createStore, type UseStore } from "idb-keyval";
import type { PersistedGameState } from "../adapter/types";

// Each realm opens its own connection to the same store. ActiveGameMeta stays
// in localStorage; the trusted envelope can exceed localStorage's quota.
let gameStore: UseStore | undefined;

// idb-keyval caches the opening promise, including a rejected open. Safari
// may temporarily refuse to open/enter a transaction. Retire only that failed
// connection so the next requested operation can reopen it, and never replay
// an operation whose transaction callback was already admitted.
const retryableGameStore: UseStore = async (mode, callback) => {
  const store = gameStore ??= createStore("phase-game-state", "phase-game-state");
  let admitted = false;
  try {
    return await store(mode, (objectStore) => {
      admitted = true;
      return callback(objectStore);
    });
  } catch (error) {
    if (!admitted && gameStore === store) gameStore = undefined;
    throw error;
  }
};

export function getGameStore(): UseStore {
  return retryableGameStore;
}

export function isTerminalPersistedState(state: PersistedGameState): boolean {
  const publicState = "state" in state ? state.state : state;
  return (
    publicState.match_phase === "Completed"
    || (!publicState.match_phase && publicState.waiting_for.type === "GameOver")
  );
}
