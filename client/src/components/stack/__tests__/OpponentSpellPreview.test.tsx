import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpponentSpellPreview, OPPONENT_SPELL_PREVIEW_MS, publicOpponentCast } from "../OpponentSpellPreview.tsx";
import { useGameStore } from "../../../stores/gameStore.ts";
import { usePreferencesStore } from "../../../stores/preferencesStore.ts";
import { useUiStore } from "../../../stores/uiStore.ts";
import type { GameEvent, GameState } from "../../../adapter/types.ts";
import { buildGameState } from "../../../test/factories/gameStateFactory.ts";
import { gameObjectFactory } from "../../../test/factories/gameObjectFactory.ts";

vi.mock("../../../hooks/useCardImage.ts", () => ({ useCardImage: () => ({ src: null, isLoading: false }) }));
vi.mock("../../../hooks/useEngineCardData.ts", () => ({ useEngineCardData: () => ({ oracle_text: "Flying" }) }));
const decision = vi.hoisted(() => ({ act: false }));
vi.mock("../../../hooks/usePlayerId.ts", () => ({ getCanActForWaitingState: () => decision.act }));

const card = gameObjectFactory.creature().named("Air Elemental").withId(40).ownedBy(1).params({
  zone: "Stack", card_id: 40, display_visible_to_viewer: true, face_down: false, incarnation: 1,
}).build();
const cast: GameEvent = { type: "SpellCast", data: { controller: 1, object_id: 40, card_id: 40, cast_incarnation: 1 } };
const priority = { type: "Priority", data: { player: 0 } } as const;
const board = (stack: boolean): GameState => buildGameState({
  objects: { 40: { ...card, zone: stack ? "Stack" : "Battlefield" } },
  stack: stack ? [{ id: 40, source_id: 40, controller: 1, kind: { type: "Spell", data: { card_id: 40 } } }] : [],
  waiting_for: priority,
});
const change = (partial: Partial<ReturnType<typeof useGameStore.getState>>) => act(() => useGameStore.setState(partial));
const castNow = () => change({ gameState: board(true), waitingFor: priority, presentedEvents: new Set([cast]) });
const resolveNow = () => change({ gameState: board(false), waitingFor: priority, presentedEvents: null });
const notice = () => screen.queryByTestId("opponent-spell-preview");
beforeEach(() => {
  vi.useFakeTimers();
  useGameStore.getState().reset();
  useGameStore.setState({ gameMode: "ai", aiSeatIds: [1], gameState: board(false), waitingFor: priority });
  usePreferencesStore.setState({ pauseToReadOpponentCards: false, animationSpeedMultiplier: 1, pacingMultipliers: { effects: 1, combat: 1, banners: 1 } });
  useUiStore.setState({ inspectedObjectId: null, inspectedCardName: null, mobileHandOpen: false, mobileHandGesture: null, gameMenuOpen: false, boardChoiceLayerActive: false, pendingAbilityChoice: null, cardGestureHoldOwners: new Set() });
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  decision.act = false;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("retained public opponent spell", () => {
  it("does not mimic a live stack, but lingers afterward for 2.8 seconds", () => {
    render(<OpponentSpellPreview />);
    castNow();
    expect(notice()).toBeNull();
    resolveNow();
    expect(notice()).toHaveTextContent("Air Elemental");
    expect(notice()).toHaveTextContent("Flying");
    act(() => vi.advanceTimersByTime(OPPONENT_SPELL_PREVIEW_MS - 10));
    expect(notice()).not.toBeNull();
    act(() => vi.advanceTimersByTime(10));
    expect(notice()).toBeNull();
  });
  it("Skip dismisses without changing any legal or authoritative state and does not reopen", () => {
    render(<OpponentSpellPreview />);
    castNow(); resolveNow();
    const before = useGameStore.getState();
    fireEvent.click(screen.getByRole("button", { name: "Skip opponent card preview" }));
    expect(notice()).toBeNull();
    expect(useGameStore.getState()).toBe(before);
    change({ gameState: board(false) });
    expect(notice()).toBeNull();
  });
  it("retains and queues public cards until explicit dismissal, yielding to local decisions", () => {
    usePreferencesStore.setState({ pauseToReadOpponentCards: true });
    render(<OpponentSpellPreview />);
    castNow(); resolveNow();
    act(() => vi.advanceTimersByTime(30_000));
    expect(notice()).toBeVisible();
    const secondCard = { ...card, name: "Water Elemental" };
    const secondBoard = { ...board(true), objects: { 40: secondCard } };
    change({ gameState: secondBoard, presentedEvents: new Set([{ ...cast } as GameEvent]) });
    expect(notice()).toHaveTextContent("Air Elemental");
    resolveNow();
    expect(notice()).toHaveTextContent("Air Elemental");
    decision.act = true;
    change({ waitingFor: { type: "DeclareAttackers", data: { player: 0, valid_attacker_ids: [], valid_attack_targets: [] } } });
    expect(notice()).toBeNull();
    decision.act = false;
    resolveNow();
    expect(notice()).toHaveTextContent("Air Elemental");
    act(() => useUiStore.setState({ inspectedObjectId: 100 }));
    expect(notice()).toBeNull();
    act(() => useUiStore.setState({ inspectedObjectId: null }));
    expect(notice()).toHaveTextContent("Air Elemental");
    act(() => useUiStore.setState({ mobileHandOpen: true }));
    expect(notice()).toBeNull();
    act(() => useUiStore.setState({ mobileHandOpen: false }));
    expect(notice()).toHaveTextContent("Air Elemental");
    const before = useGameStore.getState();
    fireEvent.click(screen.getByTestId("opponent-preview-backdrop"));
    expect(notice()).toHaveTextContent("Water Elemental");
    fireEvent.click(screen.getByTestId("opponent-preview-backdrop"));
    expect(notice()).toBeNull();
    expect(useGameStore.getState()).toBe(before);
  });
  it("persists opt-in and leaves legacy and invalid preferences off", async () => {
    const store = usePreferencesStore;
    const initial = store.getState();
    const key = "phase-preferences";
    const previous = localStorage.getItem(key);
    try {
      expect(store.getInitialState().pauseToReadOpponentCards).toBe(false);
      store.getState().setPauseToReadOpponentCards(true);
      const saved = JSON.parse(localStorage.getItem(key)!);
      expect(saved.state.pauseToReadOpponentCards).toBe(true);
      store.setState(store.getInitialState());
      localStorage.setItem(key, JSON.stringify(saved));
      await store.persist.rehydrate();
      expect(store.getState().pauseToReadOpponentCards).toBe(true);
      localStorage.setItem(key, JSON.stringify({ version: 42, state: {} }));
      await store.persist.rehydrate();
      expect(store.getState().pauseToReadOpponentCards).toBe(false);
      localStorage.setItem(key, JSON.stringify({ version: 43, state: { pauseToReadOpponentCards: "true" } }));
      await store.persist.rehydrate();
      expect(store.getState().pauseToReadOpponentCards).toBe(false);
    } finally {
      store.setState(initial);
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    }
  });
  it("blocks hidden identities, copies, own casts, and other game modes", () => {
    const initial = useGameStore.getState();
    const publicState = board(true);
    for (const patch of [{ face_down: true }, { display_visible_to_viewer: false }, { zone: "Hand" }, { incarnation: 2 }]) {
      const game = { ...initial, gameState: { ...publicState, objects: { 40: { ...card, ...patch } } } } as typeof initial;
      expect(publicOpponentCast(game, cast)).toBeNull();
    }
    expect(publicOpponentCast({ ...initial, gameMode: "online", gameState: publicState }, cast)).toBeNull();
    expect(publicOpponentCast({ ...initial, gameState: publicState }, { ...cast, data: { ...cast.data, controller: 0 } } as GameEvent)).toBeNull();
    expect(publicOpponentCast({ ...initial, gameState: publicState }, { type: "SpellCopied", data: { card_id: 40, controller: 1, object_id: 40, original_id: 30 } })).toBeNull();
  });
  it("does not replay a cast that was already present on mount, unpresented history, or undo", () => {
    castNow();
    render(<OpponentSpellPreview />);
    resolveNow();
    expect(notice()).toBeNull();
    change({ gameState: board(true), announcedEvents: [cast], presentedEvents: null }); resolveNow();
    expect(notice()).toBeNull();
    const other = { ...cast } as GameEvent;
    change({ gameState: board(true), presentedEvents: new Set([other]) });
    change({ rewindCount: 1, gameState: board(false), presentedEvents: null });
    expect(notice()).toBeNull();
  });
  it("clears when a manual inspect or local choice needs the board, and obeys instant mode", () => {
    render(<OpponentSpellPreview />);
    castNow(); resolveNow();
    expect(notice()).not.toBeNull();
    act(() => useUiStore.setState({ inspectedObjectId: 100 }));
    expect(notice()).toBeNull();
    act(() => useUiStore.setState({ inspectedObjectId: null, inspectedCardName: null }));
    change({ gameState: board(true), presentedEvents: new Set([{ ...cast } as GameEvent]) });
    decision.act = true;
    change({ waitingFor: { type: "DeclareAttackers", data: { player: 0, valid_attacker_ids: [], valid_attack_targets: [] } } });
    resolveNow();
    expect(notice()).toBeNull();
    decision.act = false;
    act(() => usePreferencesStore.setState({ animationSpeedMultiplier: 0 }));
    change({ gameState: board(true), presentedEvents: new Set([{ ...cast } as GameEvent]) }); resolveNow();
    expect(notice()).toBeNull();
  });
});
