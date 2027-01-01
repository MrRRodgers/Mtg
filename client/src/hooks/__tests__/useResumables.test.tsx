import "fake-indexeddb/auto";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useResumables } from "../useResumables";
import { usePreferencesStore } from "../../stores/preferencesStore";
import * as gamePersistence from "../../services/gamePersistence";
import {
  clearOnlineSession,
  loadActiveGame,
  saveActiveGame,
  saveGame,
  saveCheckpoints,
  type ActiveGameMeta,
} from "../../services/gamePersistence";
import { gameStateFactory } from "../../test/factories/gameStateFactory";
import { saveWsSession, type WsSessionData } from "../../services/multiplayerSession";
import type { P2PSessionData } from "../../services/p2pSession";

const { loadP2PSession } = vi.hoisted(() => ({ loadP2PSession: vi.fn() }));

vi.mock("../../services/p2pSession", () => ({ loadP2PSession }));
vi.mock("../../services/nativeEngine", () => ({
  canAttemptNativeEngine: () => true,
  nativeEngineKeyForCurrentOrigin: () => ({ release: { version: "test" } }),
}));

const NATIVE_KEY = { game_code: "NATIV1", generation: 1 };

function nativeSession(terminalOnly = false): NonNullable<ActiveGameMeta["nativeSession"]> {
  return {
    gameCode: NATIVE_KEY.game_code,
    playerId: 0,
    playerToken: "native-token",
    fullKey: NATIVE_KEY,
    ...(terminalOnly ? { terminalOnly: true as const } : {}),
  };
}

function renderResumables() {
  return renderHook(
    () => ({ resumables: useResumables(), location: useLocation() }),
    { wrapper: ({ children }) => <MemoryRouter>{children}</MemoryRouter> },
  );
}

beforeEach(() => {
  localStorage.clear();
  loadP2PSession.mockReset();
});

afterEach(() => cleanup());

describe("useResumables — retained results", () => {
  it("offers a retained online result as a reopen action, never as a match", async () => {
    const session: WsSessionData = {
      gameCode: "ONLIN1",
      playerId: 1,
      playerToken: "token",
      fullKey: { game_code: "ONLIN1", generation: 2 },
      serverUrl: "wss://example.test/ws",
      timestamp: Date.now(),
      terminalOnly: true,
    };
    saveWsSession(session);
    saveActiveGame({ id: "online-finished", mode: "online", difficulty: "Medium" });

    const { result } = renderResumables();
    await waitFor(() => expect(result.current.resumables.retainedResult?.id).toBe("online-finished"));
    expect(result.current.resumables.match).toBeNull();

    act(() => result.current.resumables.viewRetainedResult());
    expect(result.current.location.pathname).toBe("/game/online-finished");
    expect(result.current.location.search).toBe("?mode=host");
  });

  it("removes the retained action once the acknowledgement clears the pointer", async () => {
    const session: WsSessionData = {
      gameCode: "ONLIN2",
      playerId: 1,
      playerToken: "token",
      fullKey: { game_code: "ONLIN2", generation: 2 },
      serverUrl: "wss://example.test/ws",
      timestamp: Date.now(),
      terminalOnly: true,
    };
    saveWsSession(session);
    saveActiveGame({ id: "online-acknowledged", mode: "online", difficulty: "Medium" });

    const { result } = renderResumables();
    await waitFor(() => expect(result.current.resumables.retainedResult?.id).toBe("online-acknowledged"));

    // The successful ACK releases the pointer through the production session owner.
    act(() => clearOnlineSession("online-acknowledged", session));
    await waitFor(() => expect(result.current.resumables.retainedResult).toBeNull());

    act(() => result.current.resumables.viewRetainedResult());
    expect(result.current.location.pathname).toBe("/");
  });

  it("offers a retained native result and routes back to its game", async () => {
    saveActiveGame({
      id: "native-finished",
      mode: "ai",
      difficulty: "Hard",
      aiSeats: [{ difficulty: "Hard" }, { difficulty: "Hard" }],
      nativeSession: nativeSession(true),
    });

    const { result } = renderResumables();
    await waitFor(() => expect(result.current.resumables.retainedResult?.id).toBe("native-finished"));
    expect(result.current.resumables.match).toBeNull();

    act(() => result.current.resumables.viewRetainedResult());
    expect(result.current.location.pathname).toBe("/game/native-finished");
    expect(result.current.location.search).toBe("?mode=ai&difficulty=Hard&players=3");
  });
});

describe("useResumables — resume route", () => {
  it("offers the newest durable turn checkpoint when only the primary is missing", async () => {
    const id = "ring-recovery";
    const oldest = gameStateFactory.build({ turn_number: 3 });
    const latest = gameStateFactory.build({ turn_number: 7 });
    await saveCheckpoints(id, [oldest, latest]);
    const pointer = { id, mode: "ai", difficulty: "Medium" } as const;
    saveActiveGame(pointer);
    const { result } = renderResumables();
    await waitFor(() => expect(result.current.resumables.matchSummary?.turn).toBe(7));
    expect(loadActiveGame()).toEqual(pointer);
    expect(result.current.resumables.match).toEqual(pointer);
  });

  it("does not erase a new local pointer while another tab is still saving its first checkpoint", async () => {
    const id = "delayed-other-tab-start";
    const pointer: ActiveGameMeta = { id, mode: "ai", difficulty: "Medium", aiSeats: [{ difficulty: "Medium" }] };
    const read = vi.spyOn(gamePersistence, "loadResumableLocalGame");
    try {
      const { result } = renderResumables();
      act(() => saveActiveGame(pointer));
      await waitFor(() => expect(read).toHaveBeenCalledWith(id));
      // Await the exact real IndexedDB lookup that observed the missing save.
      const index = read.mock.calls.findIndex(([key]) => key === id);
      await act(async () => { expect(await read.mock.results[index].value).toBeNull(); });
      expect(result.current.resumables.match).toBeNull();
      expect(loadActiveGame()?.id).toBe(id);
      await saveGame(id, gameStateFactory.build({ turn_number: 7 }));
      act(() => window.dispatchEvent(new Event("focus")));
      await waitFor(() => expect(result.current.resumables.matchSummary?.turn).toBe(7));
      expect(result.current.resumables.match?.id).toBe(id);
    } finally { read.mockRestore(); }
  });

  it("keeps Resume actionable when IndexedDB refuses both primary reads", async () => {
    const id = "retry-primary";
    await saveGame(id, gameStateFactory.build({ turn_number: 8 }));
    const pointer = { id, mode: "ai", difficulty: "Medium" } as const;
    saveActiveGame(pointer);
    const get = IDBObjectStore.prototype.get;
    const spy = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, key) {
      if (key === `phase-game:${id}`) throw new DOMException("Unavailable", "InvalidStateError");
      return get.call(this, key);
    });
    try {
      const { result } = renderResumables();
      await waitFor(() => expect(result.current.resumables.match?.id).toBe(id));
      expect(result.current.resumables.matchSummary).toBeNull();
      expect(loadActiveGame()).toEqual(pointer);
      spy.mockRestore();
      act(() => window.dispatchEvent(new Event("focus")));
      await waitFor(() => expect(result.current.resumables.matchSummary?.turn).toBe(8));
    } finally { spy.mockRestore(); }
  });

  it("requests optional fullscreen only from the explicit resume click", async () => {
    const descriptor = Object.getOwnPropertyDescriptor(document.documentElement, "requestFullscreen");
    const enter = vi.fn().mockRejectedValue(new Error("fullscreen denied"));
    Object.defineProperty(document.documentElement, "requestFullscreen", { configurable: true, value: enter });
    try {
      usePreferencesStore.getState().setAutoMatchFullscreen(true);
      await saveGame("fullscreen-resume", gameStateFactory.build());
      saveActiveGame({ id: "fullscreen-resume", mode: "ai", difficulty: "Medium" });
      const { result } = renderResumables();
      await waitFor(() => expect(result.current.resumables.match?.id).toBe("fullscreen-resume"));
      expect(enter).not.toHaveBeenCalled();
      act(() => result.current.resumables.resumeMatch());
      expect(enter).toHaveBeenCalledOnce();
      expect(result.current.location.pathname).toBe("/game/fullscreen-resume");
      expect(loadActiveGame()?.id).toBe("fullscreen-resume");
    } finally {
      usePreferencesStore.getState().setAutoMatchFullscreen(false);
      if (descriptor) Object.defineProperty(document.documentElement, "requestFullscreen", descriptor);
      else Reflect.deleteProperty(document.documentElement, "requestFullscreen");
    }
  });

  it("writes the stored pile and first-player choice back onto the game URL", async () => {
    await saveGame("setup-game", gameStateFactory.build());
    saveActiveGame({ id: "setup-game", mode: "ai", difficulty: "Medium", pile: "Pile A", first: "draw" });

    const { result } = renderResumables();
    await waitFor(() => expect(result.current.resumables.match?.id).toBe("setup-game"));

    act(() => result.current.resumables.resumeMatch());
    expect(result.current.location.search).toBe("?mode=ai&difficulty=Medium&first=draw&pile=Pile%20A");
  });
});

describe("useResumables — stale validation lookups", () => {
  async function startStaleLookup() {
    let resolveLookup!: (value: P2PSessionData | null) => void;
    loadP2PSession.mockImplementation(
      () => new Promise<P2PSessionData | null>((resolve) => { resolveLookup = resolve; }),
    );
    saveActiveGame({ id: "p2p-game", mode: "p2p-join", difficulty: "Medium", p2pRoomCode: "ABCDE" });
    const rendered = renderResumables();
    await waitFor(() => expect(loadP2PSession).toHaveBeenCalledOnce());

    const replacement: ActiveGameMeta = {
      id: "replacement",
      mode: "ai",
      difficulty: "Medium",
      nativeSession: nativeSession(),
    };
    // The storage notification starts a second validation, which finds this
    // replacement synchronously and publishes it.
    saveActiveGame(replacement);
    await waitFor(() => expect(rendered.result.current.resumables.match?.id).toBe("replacement"));
    return { ...rendered, replacement, resolveLookup: () => resolveLookup };
  }

  it("a missing lookup that settles late cannot clear the replacement pointer", async () => {
    const { result, replacement, resolveLookup } = await startStaleLookup();

    await act(async () => { resolveLookup()(null); });

    expect(loadActiveGame()).toEqual(replacement);
    expect(result.current.resumables.match?.id).toBe("replacement");
    expect(result.current.resumables.retainedResult).toBeNull();
  });

  it("a successful lookup that settles late cannot replace the newer match", async () => {
    const { result, replacement, resolveLookup } = await startStaleLookup();

    await act(async () => { resolveLookup()({} as P2PSessionData); });

    expect(loadActiveGame()).toEqual(replacement);
    expect(result.current.resumables.match?.id).toBe("replacement");
  });
});
