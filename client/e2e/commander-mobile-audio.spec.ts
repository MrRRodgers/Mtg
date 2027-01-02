/// <reference lib="dom" />
import { devices, expect, test, type Page } from "@playwright/test";
import { openScene, savedGame } from "./phoneLayoutState";

test.use({ ...devices["Pixel 7"], serviceWorkers: "block" });

type AudioEvidence = {
  decoded: string[];
  starts: { url: string; running: boolean; duration: number; peak: number; ended: boolean }[];
  contexts: string[];
};

async function installAudioObserver(page: Page) {
  await page.addInitScript(() => {
    const evidence: AudioEvidence = { decoded: [], starts: [], contexts: [] };
    (window as Window & { audioEvidence?: AudioEvidence }).audioEvidence = evidence;
    const inputUrls = new WeakMap<ArrayBuffer, string>();
    const bufferUrls = new WeakMap<AudioBuffer, string>();
    const arrayBuffer = Response.prototype.arrayBuffer;
    Response.prototype.arrayBuffer = async function () {
      const result = await arrayBuffer.call(this);
      if (this.url.includes("/audio/sfx/")) inputUrls.set(result, this.url);
      return result;
    };
    const decode = AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData = function (input, success, failure) {
      const url = inputUrls.get(input);
      return decode.call(this, input, success, failure).then((buffer) => {
        if (url) {
          bufferUrls.set(buffer, url);
          evidence.decoded.push(url);
          evidence.contexts.push(this.state);
        }
        return buffer;
      });
    };
    const resume = AudioContext.prototype.resume;
    AudioContext.prototype.resume = function () {
      const context = this;
      return resume.call(context).then(() => { evidence.contexts.push(context.state); });
    };
    const suspend = AudioContext.prototype.suspend;
    AudioContext.prototype.suspend = function () {
      const context = this;
      return suspend.call(context).then(() => { evidence.contexts.push(context.state); });
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      const buffer = this.buffer;
      const url = buffer && bufferUrls.get(buffer);
      if (buffer && url) {
        let peak = 0;
        for (const sample of buffer.getChannelData(0)) peak = Math.max(peak, Math.abs(sample));
        const entry = { url, running: this.context.state === "running", duration: buffer.duration, peak, ended: false };
        evidence.starts.push(entry);
        this.addEventListener("ended", () => { entry.ended = true; }, { once: true });
      }
      return start.apply(this, args);
    };
  });
}

const readEvidence = (page: Page): Promise<AudioEvidence> => page.evaluate(
  () => (window as unknown as Window & { audioEvidence: AudioEvidence }).audioEvidence,
);

async function stopUnrelatedMedia(page: Page, failSfx = () => false) {
  await page.context().route("**/*", (route) => {
    const url = route.request().url();
    // No external music/audio, artwork or feed retrieval is needed to prove
    // sound effects. Only the actual bundled SFX files are decoded.
    if (url.includes("/audio/music/") || /planeswalker-(?:menu|battle|deck|lobby|victory|defeat).*\.m4a/.test(url)) return route.abort();
    if (!url.startsWith("http://127.0.0.1:4178/")) return route.abort();
    if (url.includes("/audio/sfx/") && failSfx()) return route.fulfill({ status: 503, body: "temporary test outage" });
    return route.continue();
  });
}

test("Android packaged /Mtg/ audio decodes and plays the actual LandPlayed sound after mute and unmute", async ({ page }) => {
  await stopUnrelatedMedia(page);
  await installAudioObserver(page);
  const requested: string[] = [];
  page.on("request", r => { if (r.url().includes("/audio/sfx/")) requested.push(r.url()); });
  // Real packaged menu -> stock Load Game State UI -> four-seat engine board;
  // only the deterministic card state is seeded. No audio API is stubbed.
  await openScene(page, "board", 4, "split", {
    masterVolume: 100, sfxVolume: 70, masterMuted: false, sfxMuted: false, musicMuted: true,
  });
  await expect.poll(async () => (await readEvidence(page)).decoded.length, { timeout: 20000 }).toBeGreaterThanOrEqual(14);
  expect(requested.length).toBeGreaterThan(0);
  expect(requested.every(url => new URL(url).pathname.startsWith("/Mtg/audio/sfx/"))).toBe(true);

  const menu = page.getByRole("button", { name: "Game menu", exact: true });
  if (await menu.getAttribute("aria-expanded") !== "true") await menu.tap();
  const mute = page.getByRole("button", { name: "Mute", exact: true });
  await expect(mute).toBeVisible();
  await expect(mute).not.toHaveAttribute("aria-describedby", /.+/);
  await mute.tap();
  const unmute = page.getByRole("button", { name: "Unmute", exact: true });
  await expect(unmute).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("phase-preferences")!).state.masterMuted)).toBe(true);
  await unmute.tap();
  await expect(mute).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("phase-preferences")!).state.masterMuted)).toBe(false);
  await expect.poll(async () => (await readEvidence(page)).decoded.length).toBeGreaterThanOrEqual(28);
  if (await menu.getAttribute("aria-expanded") === "true") await menu.tap();
  await page.getByRole("button", { name: /^View full hand/ }).first().tap();
  const land = page.locator('[data-drawer-card][data-object-id="904"]');
  await expect(land).toBeVisible();
  await land.tap();
  await expect.poll(async () => (await savedGame(page)).objects[904]?.zone, { timeout: 30000 }).toBe("Battlefield");
  // Exact game's decoded LandPlayed buffer, nonzero PCM and a running clock.
  // Calling start then observing ended demonstrates real playback, not merely
  // successful HTTP or a mock play() invocation.
  await expect.poll(async () => (await readEvidence(page)).starts.some(
    e => e.url.endsWith("/sfx_land_play_001.m4a") && e.running && e.duration > 0 && e.peak > 0 && e.ended,
  ), { timeout: 30000 }).toBe(true);
});

test("Android initial SFX outage boots, then the real volume control retries without changing saved mute", async ({ page }) => {
  let failing = true;
  await stopUnrelatedMedia(page, () => failing);
  await installAudioObserver(page);
  await page.addInitScript(() => {
    localStorage.setItem("phase-preferences", JSON.stringify({ version: 42, state: {
      masterVolume: 100, sfxVolume: 70, masterMuted: false, sfxMuted: false, musicMuted: true,
    } }));
  });
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Commander Table" })).toBeVisible({ timeout: 60000 });
  const retry = page.getByRole("button", { name: "Retry audio", exact: true });
  await expect(retry).toBeVisible({ timeout: 30000 });
  expect((await readEvidence(page)).decoded).toEqual([]);
  failing = false;
  await retry.tap();
  const mute = page.getByRole("button", { name: "Mute", exact: true });
  await expect(mute).toBeVisible({ timeout: 30000 });
  await expect(mute).not.toHaveAttribute("aria-describedby", /.+/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("phase-preferences")!).state.masterMuted)).toBe(false);
  await expect.poll(async () => (await readEvidence(page)).decoded.length).toBeGreaterThanOrEqual(14);
  await expect.poll(async () => (await readEvidence(page)).contexts).toContain("running");
});

test("Android lifecycle pauses real audio when leaving and resumes only in foreground without changing preferences", async ({ page }) => {
  await stopUnrelatedMedia(page);
  await installAudioObserver(page);
  await openScene(page, "board", 4, "split", {
    masterVolume: 73, sfxVolume: 42, musicMuted: true, masterMuted: false, sfxMuted: false,
  });
  await expect.poll(async () => (await readEvidence(page)).decoded.length, { timeout: 20000 }).toBeGreaterThanOrEqual(14);
  const hand = page.getByRole("button", { name: /^View full hand/ }).first();
  await hand.tap();
  const land = page.locator('[data-drawer-card][data-object-id="904"]');
  await expect(land).toBeVisible();
  const before = (await readEvidence(page)).starts.length;
  // Android's pagehide may arrive before the hidden visibility callback.
  // Keep the UI available to drive a deterministic action while the lifecycle
  // gate itself says away; this tests the real manager, not a mock audio API.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await expect.poll(async () => (await readEvidence(page)).contexts).toContain("suspended");
  await land.tap();
  await expect.poll(async () => (await savedGame(page)).objects[904]?.zone, { timeout: 30000 }).toBe("Battlefield");
  await page.waitForTimeout(1000);
  expect((await readEvidence(page)).starts.length).toBe(before);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  // A legitimate touch also supplies the allowed browser gesture.
  if (!(await page.locator('[data-drawer-card][data-object-id="900"]').isVisible())) await hand.tap();
  await expect.poll(async () => (await readEvidence(page)).contexts.at(-1)).toBe("running");
  expect((await readEvidence(page)).starts.length).toBe(before); // no deferred hidden land sound
  const bolt = page.locator('[data-drawer-card][data-object-id="900"]');
  await expect(bolt).toBeVisible();
  await bolt.tap();
  await expect.poll(async () => (await readEvidence(page)).starts.some(
    e => e.url.endsWith("/sfx_spell_cast_001.m4a") && e.running && e.duration > 0 && e.peak > 0 && e.ended,
  ), { timeout: 30000 }).toBe(true);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("phase-preferences")!).state)).toMatchObject({
    masterVolume: 73, sfxVolume: 42, musicMuted: true, masterMuted: false, sfxMuted: false,
  });
});
