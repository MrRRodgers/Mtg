import "fake-indexeddb/auto";
import { createStore, get, set } from "idb-keyval";
import { expect, it, vi } from "vitest";
import { getGameStore } from "../gamePersistenceStore";

it("reopens after an asynchronous IndexedDB open refusal rather than caching it forever", async () => {
  const id = "safari-db-open-retry";
  const independentStore = createStore("phase-game-state", "phase-game-state");
  await set(id, "saved checkpoint", independentStore);
  const refusal = new DOMException("Temporary storage refusal", "InvalidStateError");
  const open = vi.spyOn(indexedDB, "open").mockImplementationOnce(() => {
    // Model the asynchronous IDBOpenDBRequest error, not a synchronous throw.
    // The pinned idb-keyval library retains this rejected opening promise.
    const request = { error: refusal, onerror: null as (() => void) | null };
    queueMicrotask(() => request.onerror?.());
    return request as unknown as IDBOpenDBRequest;
  });
  try {
    const store = getGameStore();
    await expect(get(id, store)).rejects.toBe(refusal);
    await expect(get(id, store)).resolves.toBe("saved checkpoint");
    expect(open).toHaveBeenCalledTimes(2);
  } finally { open.mockRestore(); }
});

it("does not replay an admitted failed transaction or needlessly change its connection", async () => {
  const store = getGameStore();
  const open = vi.spyOn(indexedDB, "open");
  let attempts = 0;
  const failure = new Error("operation failed after transaction opened");
  try {
    await expect(store("readwrite", () => { attempts++; throw failure; })).rejects.toBe(failure);
    expect(attempts).toBe(1);
    await expect(get("safari-db-open-retry", store)).resolves.toBe("saved checkpoint");
    expect(open).not.toHaveBeenCalled();
  } finally { open.mockRestore(); }
});
