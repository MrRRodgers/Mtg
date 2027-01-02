import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePreferencesStore } from "../../stores/preferencesStore";
import { installAndroidFullscreenLifecycle, requestMatchFullscreen, setBrowserFullscreen } from "../matchFullscreen";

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

describe("Android fullscreen background release", () => {
  let hidden = false;
  let stop = () => {};
  const ua = () => Object.getOwnPropertyDescriptor(navigator, "userAgent");
  let originalUA: PropertyDescriptor | undefined;
  function setHidden(value: boolean) {
    hidden = value;
    document.dispatchEvent(new Event("visibilitychange"));
  }
  async function settle() {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  }
  beforeEach(() => {
    originalUA = ua();
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Android Chrome" });
    hidden = false;
    stub(document, "hidden", { get: () => hidden });
    stop = installAndroidFullscreenLifecycle();
  });
  afterEach(() => {
    stop();
    if (originalUA) Object.defineProperty(navigator, "userAgent", originalUA);
    else Reflect.deleteProperty(navigator, "userAgent");
  });
  it("leaves only app-root fullscreen on background, without reentering on return", async () => {
    await setBrowserFullscreen(true);
    setHidden(true);
    document.dispatchEvent(new Event("freeze"));
    await settle();
    expect(exit).toHaveBeenCalledOnce();
    expect(fullscreen).toBeNull();
    setHidden(false);
    window.dispatchEvent(new Event("pageshow"));
    await settle();
    expect(request).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledOnce();
    await setBrowserFullscreen(true);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("retries once after the hidden-document exit is refused", async () => {
    await setBrowserFullscreen(true);
    exit.mockRejectedValueOnce(new Error("Hidden document"));
    setHidden(true);
    await settle();
    expect(exit).toHaveBeenCalledOnce();
    expect(fullscreen).toBe(document.documentElement);
    setHidden(false);
    document.dispatchEvent(new Event("resume"));
    window.dispatchEvent(new Event("pageshow"));
    await settle();
    expect(exit).toHaveBeenCalledTimes(2);
    expect(fullscreen).toBeNull();
    expect(request).toHaveBeenCalledOnce();
  });
  it("handles an entry still settling as the document becomes hidden", async () => {
    let finish!: () => void;
    request.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finish = () => { fullscreen = document.documentElement; resolve(); };
    }));
    const entering = setBrowserFullscreen(true);
    setHidden(true);
    finish();
    await entering;
    await settle();
    expect(exit).toHaveBeenCalledOnce();
    expect(fullscreen).toBeNull();
  });
  it("handles a foreground return while the hidden exit is still settling", async () => {
    await setBrowserFullscreen(true);
    let deny!: (error: Error) => void;
    exit.mockImplementationOnce(() => new Promise<void>((_, reject) => { deny = reject; }));
    setHidden(true);
    setHidden(false);
    deny(new Error("hidden exit failed"));
    await settle();
    expect(exit).toHaveBeenCalledTimes(2);
    expect(fullscreen).toBeNull();
  });
  it("does not exit fullscreen for media or a desktop browser", async () => {
    fullscreen = document.createElement("video");
    setHidden(true);
    setHidden(false);
    await settle();
    expect(exit).not.toHaveBeenCalled();
    stop();
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Desktop Chrome" });
    stop = installAndroidFullscreenLifecycle();
    fullscreen = document.documentElement;
    setHidden(true);
    setHidden(false);
    expect(exit).not.toHaveBeenCalled();
  });
});
