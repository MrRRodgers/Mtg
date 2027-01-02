import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameObject, KeywordView } from "../../../adapter/types.ts";
import { useCardImage } from "../../../hooks/useCardImage.ts";
import { useGameStore } from "../../../stores/gameStore.ts";
import { useUiStore } from "../../../stores/uiStore.ts";
import { buildGameObject, buildObjectMap } from "../../../test/factories/gameObjectFactory.ts";
import { buildGameState } from "../../../test/factories/gameStateFactory.ts";
import { buildKeywordViews } from "../../../test/factories/keywordViews.ts";
import { CardPreview } from "../CardPreview.tsx";

vi.mock("../../../hooks/useCardImage.ts", () => ({
  useCardBackImage: vi.fn(() => ({ src: "card-back.png", isLoading: false })),
  useCardImage: vi.fn(),
}));
vi.mock("../../../hooks/useEngineCardData.ts", () => ({
  useEngineCardData: () => null, useCardParseDetails: () => null, useCardRulings: () => [],
}));
vi.mock("../../../hooks/useIsMobile.ts", () => ({ useIsMobile: () => true }));

const id = 101;
const host = buildGameObject({
  id, card_id: 1, zone: "Battlefield", name: "Serra Angel",
  keywords: ["Flying", "Vigilance", "Deathtouch"],
  // Deliberate stale raw object-only row: never use it to fabricate a chip.
  counters: { shield: 99 },
});
const flying: KeywordView = { keyword: "Flying", origin: { kind: "printed" } };
const death: KeywordView = { keyword: "Deathtouch", origin: { kind: "granted", source_name: "Basilisk Collar" } };
const protection: KeywordView = { keyword: { Protection: { Color: "Red" } }, origin: { kind: "granted", source_name: "Mother of Runes" } };
const previewOnly: KeywordView = { keyword: "Flash", origin: { kind: "printed" } };
const inspect = (obj: GameObject, rows: KeywordView[], extra: KeywordView[] = []) => {
  useGameStore.setState({
    gameId: "preview-rail-game", gameMode: "ai",
    gameState: buildGameState({
      objects: buildObjectMap(obj),
      battlefield: obj.zone === "Battlefield" ? [obj.id] : [],
      derived: {
        ...buildKeywordViews({ [obj.id]: rows }, { [obj.id]: extra }),
        battlefield_statuses: { [obj.id]: [{ kind: "ring_bearer" }] },
        counter_display: { [obj.id]: { pills: [{ counter: "shield", count: 1 }, { counter: "P1P1", count: 5 }] } },
      },
    }),
    spellCosts: {},
  });
  useUiStore.setState({ inspectedObjectId: obj.id });
};

beforeEach(() => {
  vi.mocked(useCardImage).mockImplementation(() => ({ src: "angel.png", isLoading: false, isRotated: false, isFlip: false }));
});
afterEach(() => {
  cleanup();
  useGameStore.setState({ gameId: null, gameMode: null, gameState: null, spellCosts: {} });
  useUiStore.getState().dismissPreview();
  useUiStore.setState({ inspectedObjectId: null });
});

describe("mobile live battlefield preview", () => {
  it("shows public keyword glyphs, grants, counters and status in one rail, and updates without another hold", () => {
    inspect(host, [flying, death, protection], [previewOnly]);
    const dismiss = vi.fn();
    const { container } = render(<CardPreview cardName="Serra Angel" objectId={id} onDismiss={dismiss} />);
    const rail = () => container.querySelector<HTMLElement>("[data-card-preview-status-rail]")!;
    const keyword = (name: string) => rail().querySelector(`[data-preview-keyword="${name}"]`);
    expect(rail()).not.toBeNull();
    expect(keyword("Flying")).toContainElement(keyword("Flying")!.querySelector('[data-marker-shape="circle"]'));
    expect(keyword("Deathtouch")).toContainElement(keyword("Deathtouch")!.querySelector('[data-marker-shape="diamond"]'));
    expect(keyword("Deathtouch")).toHaveTextContent("Basilisk Collar");
    expect(keyword("Protection from red")).toHaveTextContent("Mother of Runes");
    expect(keyword("Flash")).not.toBeNull();
    expect(keyword("Vigilance")).toBeNull();
    expect(rail().querySelectorAll("[data-preview-counter]")).toHaveLength(2);
    expect(rail()).toHaveTextContent("shield ×1");
    expect(rail()).not.toHaveTextContent("×99");
    expect(rail()).toHaveTextContent("Ring-bearer");
    expect(within(rail()).queryByRole("button")).toBeNull();
    expect(screen.getByAltText("Serra Angel").parentElement).not.toContainElement(rail());
    fireEvent.pointerDown(rail());
    expect(dismiss).not.toHaveBeenCalled();

    // Live replacement derived projection removes the expired protection and
    // gear grant, and adds another grant. No stale icon remains.
    act(() => inspect(host, [flying, { keyword: "Haste", origin: { kind: "granted" } }]));
    expect(keyword("Haste")).not.toBeNull();
    expect(keyword("Deathtouch")).toBeNull();
    expect(keyword("Protection from red")).toBeNull();
    expect(keyword("Flash")).toBeNull();
    act(() => inspect({ ...host, zone: "Graveyard" }, [flying]));
    expect(container.querySelector("[data-card-preview-status-rail]")).toBeNull();
  });

  it("does not read a face-down card's hidden printed keywords or raw stale fields", () => {
    const hidden = { ...host, name: "", face_down: true, keywords: ["Flying" as const] };
    inspect(hidden, [{ keyword: "Menace", origin: { kind: "granted" } }]);
    const { container } = render(<CardPreview cardName="Face-down card" objectId={id} />);
    expect(container.querySelector('[data-preview-keyword="Menace"]')).not.toBeNull();
    expect(container.querySelector('[data-preview-keyword="Flying"]')).toBeNull();
  });
  it("does not attach current-state chips to a catalog or another zone", () => {
    inspect({ ...host, zone: "Hand" }, [flying]);
    const { container, rerender } = render(<CardPreview cardName="Serra Angel" objectId={id} />);
    expect(container.querySelector("[data-card-preview-status-rail]")).toBeNull();
    rerender(<CardPreview cardName="Serra Angel" objectId={null} />);
    expect(container.querySelector("[data-card-preview-status-rail]")).toBeNull();
  });
});
