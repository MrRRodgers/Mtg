import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePreferencesStore } from "../../stores/preferencesStore";
import { requestMatchFullscreen, setBrowserFullscreen } from "../matchFullscreen";

vi.mock("../platform", () => ({ isTauri: () => false }));
let fullscreen: Element | null = null;
let enabled = true;
let request: ReturnType<typeof vi.fn>;
let exit: ReturnType<typeof vi.fn>;
const descriptors = new Map<string, PropertyDescriptor | undefined>();
function stub(target: object, key: string, descriptor: PropertyDescriptor) {
  descriptors.set(key, Object.getOwnPropertyDescriptor(target, key));
  Object.defineProperty(target, key, { configurable: true, ...descriptor });
}

beforeEach(() => {
  fullscreen = null; enabled = true;
  usePreferencesStore.getState().setAutoMatchFullscreen(false);
  request = vi.fn(async () => { fullscreen = document.documentElement; });
  exit = vi.fn(async () => { fullscreen = null; });
  stub(document, "fullscreenElement", { get: () => fullscreen });
  stub(document, "fullscreenEnabled", { get: () => enabled });
  stub(document.documentElement, "requestFullscreen", { value: request });
  stub(document, "exitFullscreen", { value: exit });
});
afterEach(async () => {
  await Promise.resolve();
  usePreferencesStore.getState().setAutoMatchFullscreen(false);
  for (const [key, descriptor] of descriptors) {
    const target = key === "requestFullscreen" ? document.documentElement : document;
    if (descriptor) Object.defineProperty(target, key, descriptor);
    else Reflect.deleteProperty(target, key);
  }
  descriptors.clear();
});

describe("match fullscreen gesture", () => {
  it("defaults off; a later explicit start/resume can enable it", async () => {
    requestMatchFullscreen();
    expect(request).not.toHaveBeenCalled();
    usePreferencesStore.getState().setAutoMatchFullscreen(true);
    requestMatchFullscreen();
    expect(request).toHaveBeenCalledOnce();
    await Promise.resolve();
    await setBrowserFullscreen(false);
    expect(exit).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event("pageshow"));
    document.dispatchEvent(new Event("fullscreenchange"));
    expect(request).toHaveBeenCalledOnce();
    requestMatchFullscreen();
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("does not overlap the auto entry with manual exit or another request", async () => {
    let finish!: () => void;
    request.mockImplementation(() => new Promise<void>((resolve) => { finish = () => { fullscreen = document.documentElement; resolve(); }; }));
    usePreferencesStore.getState().setAutoMatchFullscreen(true);
    requestMatchFullscreen();
    requestMatchFullscreen();
    await setBrowserFullscreen(false);
    expect(request).toHaveBeenCalledOnce();
    expect(exit).not.toHaveBeenCalled();
    finish();
    await Promise.resolve();
    await setBrowserFullscreen(false);
    expect(exit).toHaveBeenCalledOnce();
  });
  it("unsupported browsers and rejected requests do not block navigation", async () => {
    usePreferencesStore.getState().setAutoMatchFullscreen(true);
    enabled = false;
    requestMatchFullscreen();
    expect(request).not.toHaveBeenCalled();
    enabled = true;
    request.mockRejectedValueOnce(new Error("denied"));
    expect(() => requestMatchFullscreen()).not.toThrow();
    await Promise.resolve(); await Promise.resolve();
    requestMatchFullscreen();
    expect(request).toHaveBeenCalledTimes(2);
  });
});
