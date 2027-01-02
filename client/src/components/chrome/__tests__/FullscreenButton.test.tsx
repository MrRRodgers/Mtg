import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getCurrentWindowMock, isDesktopTauriMock, isTauriMock } = vi.hoisted(() => ({
  getCurrentWindowMock: vi.fn(),
  isDesktopTauriMock: vi.fn(),
  isTauriMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: getCurrentWindowMock }));
vi.mock("../../../services/platform", () => ({
  isDesktopTauri: isDesktopTauriMock,
  isTauri: isTauriMock,
}));

import { FullscreenButton } from "../FullscreenButton";

beforeEach(() => {
  vi.clearAllMocks();
  isDesktopTauriMock.mockReturnValue(false);
  isTauriMock.mockReturnValue(false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("FullscreenButton Tauri synchronization", () => {
  it("renders nothing and installs no fullscreen wiring on mobile Tauri", () => {
    isTauriMock.mockReturnValue(true);
    const addEventListener = vi.spyOn(document, "addEventListener");

    const view = render(<FullscreenButton variant="chrome" />);

    expect(view.container).toBeEmptyDOMElement();
    expect(addEventListener).not.toHaveBeenCalledWith("fullscreenchange", expect.any(Function));
    expect(getCurrentWindowMock).not.toHaveBeenCalled();
  });

  it("retains browser fullscreen wiring on plain web", () => {
    const addEventListener = vi.spyOn(document, "addEventListener");

    const view = render(<FullscreenButton variant="chrome" />);

    expect(view.getByRole("button")).toBeInTheDocument();
    expect(addEventListener).toHaveBeenCalledWith("fullscreenchange", expect.any(Function));
    expect(getCurrentWindowMock).not.toHaveBeenCalled();
  });

  it("serializes browser fullscreen toggles and re-syncs after an external exit on pageshow", async () => {
    let fullscreen: Element | null = null;
    const stateDescriptor = Object.getOwnPropertyDescriptor(document, "fullscreenElement");
    const enterDescriptor = Object.getOwnPropertyDescriptor(document.documentElement, "requestFullscreen");
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fullscreen });
    let finish!: () => void;
    const enter = vi.fn(() => new Promise<void>((resolve) => { finish = () => { fullscreen = document.documentElement; resolve(); }; }));
    Object.defineProperty(document.documentElement, "requestFullscreen", { configurable: true, value: enter });
    const { getByRole } = render(<FullscreenButton variant="game" />);
    const button = getByRole("button");
    fireEvent.click(button);
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(enter).toHaveBeenCalledOnce();
    await act(async () => finish());
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute("aria-label", "Exit fullscreen");
    fullscreen = null; // Native/OS exit while the tab was backgrounded.
    act(() => window.dispatchEvent(new Event("pageshow")));
    expect(button).toHaveAttribute("aria-label", "Enter fullscreen");
    if (stateDescriptor) Object.defineProperty(document, "fullscreenElement", stateDescriptor);
    else Reflect.deleteProperty(document, "fullscreenElement");
    if (enterDescriptor) Object.defineProperty(document.documentElement, "requestFullscreen", enterDescriptor);
    else Reflect.deleteProperty(document.documentElement, "requestFullscreen");
  });

  it("unlistens when onResized resolves after unmount and absorbs rejected resize sync", async () => {
    let resolveListener: ((unlisten: () => void) => void) | undefined;
    let onResize: (() => void) | undefined;
    const unlisten = vi.fn();
    const isFullscreen = vi.fn()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error("window closed"));
    getCurrentWindowMock.mockReturnValue({
      isFullscreen,
      onResized: vi.fn((listener: () => void) => {
        onResize = listener;
        return new Promise((resolve) => { resolveListener = resolve; });
      }),
    });
    isDesktopTauriMock.mockReturnValue(true);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const view = render(<FullscreenButton variant="chrome" />);
    await act(async () => {});
    view.unmount();
    await act(async () => { resolveListener?.(unlisten); });
    expect(unlisten).toHaveBeenCalledOnce();

    await act(async () => { onResize?.(); });
    expect(warn).toHaveBeenCalledWith(
      "[phase.rs] Could not synchronize Tauri fullscreen state.",
      expect.any(Error),
    );
  });
});
