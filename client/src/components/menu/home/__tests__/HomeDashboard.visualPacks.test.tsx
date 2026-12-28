import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

import {
  ACTIVE_DECK_KEY,
  RANDOM_DECK_SELECTION,
  STORAGE_KEY_PREFIX,
} from "../../../../constants/storage";
import { HomeDashboard } from "../HomeDashboard";
import { evaluateDeckCompatibility } from "../../../../services/deckCompatibility";

const { useCardImage, cardStatus, memoryConstrained } = vi.hoisted(() => {
  Object.defineProperty(globalThis, "__COVERAGE_SUMMARY_URL__", {
    configurable: true,
    value: "/coverage-summary.json",
  });
  return { useCardImage: vi.fn(), cardStatus: { value: "ready" }, memoryConstrained: vi.fn(() => false) };
});

vi.mock("../../../../hooks/useCardImage", () => ({ useCardImage }));
vi.mock("../../../../hooks/useResumables", () => ({
  useResumables: () => ({
    match: null,
    matchSummary: null,
    retainedResult: null,
    quickDraft: null,
    pod: null,
    resumeMatch: vi.fn(),
    viewRetainedResult: vi.fn(),
  }),
}));
vi.mock("../../../../stores/cardDataStore", () => ({
  useCardDataStore: (selector: (state: { status: string }) => unknown) => selector({ status: cardStatus.value }),
}));
vi.mock("../../../../utils/device", () => ({ isMemoryConstrainedDevice: memoryConstrained }));
vi.mock("../../../../services/deckCompatibility", () => ({
  evaluateDeckCompatibility: vi.fn().mockResolvedValue({
    color_identity: ["U"],
    color_distribution: [],
  }),
}));

function SetupProbe() {
  const { search } = useLocation();
  return <div data-testid="setup-query">{search}</div>;
}

function renderDashboard() {
  return render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<HomeDashboard />} />
        <Route path="/setup" element={<SetupProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("HomeDashboard visual packs", () => {
  beforeEach(() => {
    localStorage.clear();
    cardStatus.value = "ready";
    memoryConstrained.mockReturnValue(false);
    vi.mocked(evaluateDeckCompatibility).mockClear();
    useCardImage.mockReset();
    useCardImage.mockReturnValue({ src: null, isLoading: false });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it.each([
    ["Play Commander vs AI", "?format=Commander&players=4"],
    ["Import from Moxfield", "?format=Commander&players=4&import=moxfield"],
  ])("routes %s to a four-player Commander setup", async (label, query) => {
    renderDashboard();
    fireEvent.click(await screen.findByRole("button", { name: label }));
    expect(await screen.findByTestId("setup-query")).toHaveTextContent(query);
  });

  it("allows mobile users to enter setup from cold home without loading card rules for decoration", async () => {
    cardStatus.value = "idle";
    memoryConstrained.mockReturnValue(true);
    localStorage.setItem(ACTIVE_DECK_KEY, "Saved Deck");
    localStorage.setItem(`${STORAGE_KEY_PREFIX}Saved Deck`, JSON.stringify({ main: [{ name: "Opt", count: 4 }], sideboard: [] }));
    renderDashboard();
    expect(await screen.findByText("Saved Deck")).toBeInTheDocument();
    expect(evaluateDeckCompatibility).not.toHaveBeenCalled();
    const play = screen.getByRole("button", { name: "Play Commander vs AI" });
    expect(play).toBeEnabled();
    fireEvent.click(play);
    expect(await screen.findByTestId("setup-query")).toHaveTextContent("?format=Commander&players=4");
  });

  it("passes a saved representative printing and advances its installed source", async () => {
    const advanceFailedSource = vi.fn();
    useCardImage.mockReturnValue({
      src: "visual-pack://installed/home-cover",
      isLoading: false,
      advanceFailedSource,
    });
    localStorage.setItem(ACTIVE_DECK_KEY, "Printed Deck");
    localStorage.setItem(`${STORAGE_KEY_PREFIX}Printed Deck`, JSON.stringify({
      main: [{
        name: "Opt",
        count: 4,
        sourcePrinting: { setCode: "DAR", collectorNumber: "60" },
      }],
      sideboard: [],
    }));

    renderDashboard();

    expect(await screen.findByText("Printed Deck")).toBeInTheDocument();
    expect(useCardImage).toHaveBeenCalledWith("Opt", {
      size: "art_crop",
      sourcePrinting: { setCode: "DAR", collectorNumber: "60" },
    });
    const cover = document.querySelector('img[src="visual-pack://installed/home-cover"]');
    expect(cover).not.toBeNull();
    fireEvent.error(cover!);
    expect(advanceFailedSource).toHaveBeenCalledWith("visual-pack://installed/home-cover");
  });

  it("does not fabricate printing identity for random selection", async () => {
    localStorage.setItem(ACTIVE_DECK_KEY, RANDOM_DECK_SELECTION);

    renderDashboard();

    expect(await screen.findByText("Random Deck")).toBeInTheDocument();
    expect(useCardImage).toHaveBeenCalledWith("", {
      size: "art_crop",
      sourcePrinting: undefined,
    });
  });
});
