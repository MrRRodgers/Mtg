import { afterEach, describe, expect, it, vi } from "vitest";
import { isMemoryConstrainedDevice } from "../device";

afterEach(() => vi.restoreAllMocks());

describe("memory-constrained browser detection", () => {
  it.each([
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 15; Tablet) AppleWebKit/537.36 Chrome/140.0 Safari/537.36",
  ])("uses conservative rendering and a single engine on Android: %s", (ua) => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);
    expect(isMemoryConstrainedDevice()).toBe(true);
  });
});
