/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test";
import { openScene } from "./phoneLayoutState";

type Entry = {
  url: string;
  duration: number;
  offset: number;
  running: boolean;
  nonzero: boolean;
  stopped: boolean;
};
type Evidence = { mediaElements: string[]; mediaPlays: string[]; starts: Entry[]; contexts: string[]; maxActive: number; };

async function observe(page: Page) {
  await page.addInitScript(() => {
    const evidence: Evidence = { mediaElements: [], mediaPlays: [], starts: [], contexts: [], maxActive: 0 };
    (window as unknown as { musicEvidence: Evidence }).musicEvidence = evidence;
    const inputUrls = new WeakMap<ArrayBuffer, string>();
    const bufferUrls = new WeakMap<AudioBuffer, string>();
    const sourceEntries = new WeakMap<AudioBufferSourceNode, Entry>();
    const isMusic = (url: string) => /\/audio\/music\//.test(url) || /planeswalker-(menu|battle|deck|lobby|victory|defeat).*\.m4a/.test(url);
    const originalArrayBuffer = Response.prototype.arrayBuffer;
    Response.prototype.arrayBuffer = async function() {
      const result = await originalArrayBuffer.call(this);
      if (isMusic(this.url)) inputUrls.set(result, this.url);
      return result;
    };
    const decode = AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData = function (input, success, failure) {
      const url = inputUrls.get(input);
      return decode.call(this, input, success, failure).then((buffer) => {
        if (url) bufferUrls.set(buffer, url);
        return buffer;
      });
    };
    const mediaSource = AudioContext.prototype.createMediaElementSource;
    AudioContext.prototype.createMediaElementSource = function (element) {
      if (isMusic(element.src)) evidence.mediaElements.push(element.src);
      return mediaSource.call(this, element);
    };
    const mediaPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (isMusic(this.src)) evidence.mediaPlays.push(this.src);
      return mediaPlay.call(this);
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      const buffer = this.buffer;
      const url = buffer && bufferUrls.get(buffer);
      const result = start.apply(this, args);
      if (buffer && url) {
        // Sample only enough frames to prove the original packaged buffer
        // isn't silent; don't copy or render the soundtrack.
        const channel = buffer.getChannelData(0);
        const stride = Math.max(1, Math.floor(channel.length / 2048));
        let nonzero = false;
        for (let i = 0; i < channel.length; i += stride) if (Math.abs(channel[i]) > 1e-6) { nonzero = true; break; }
        const entry: Entry = { url, duration: buffer.duration, offset: args[1] ?? 0, running: this.context.state === "running", nonzero, stopped: false };
        evidence.starts.push(entry);
        sourceEntries.set(this, entry);
        evidence.maxActive = Math.max(evidence.maxActive, evidence.starts.filter(e => !e.stopped).length);
        this.addEventListener("ended", () => { entry.stopped = true; }, { once: true });
      }
      return result;
    };
    const stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop = function (...args: Parameters<typeof stop>) {
      const entry = sourceEntries.get(this);
      if (entry) entry.stopped = true;
      return stop.apply(this, args);
    };
    const resume = AudioContext.prototype.resume;
    AudioContext.prototype.resume = function () {
      const ctx = this;
      return resume.call(ctx).then(() => { evidence.contexts.push(ctx.state); });
    };
    const suspend = AudioContext.prototype.suspend;
    AudioContext.prototype.suspend = function () {
      const ctx = this;
      return suspend.call(ctx).then(() => { evidence.contexts.push(ctx.state); });
    };
  });
}

const read = (page: Page): Promise<Evidence> => page.evaluate(() => (window as unknown as { musicEvidence: Evidence }).musicEvidence);
const activeBattle = (e: Evidence) => [...e.starts].reverse().find(x => x.url.includes("planeswalker-battle") && !x.stopped && x.running && x.nonzero && x.duration > 0);

async function onlyPackagedMedia(page: Page) {
  // Do not fetch third-party music or other external assets. The old control
  // package uses its actual bundled theme, and the fixed production-style
  // build must use the same-origin copies even if a CDN base is configured.
  await page.route("**/*", route => route.request().url().startsWith("http://127.0.0.1:4178/") ? route.continue() : route.abort());
}

test("mobile foreground music is real game audio, not a seekable media player", async ({ page }) => {
  await onlyPackagedMedia(page);
  await observe(page);
  await openScene(page, "board", 4, "split", {
    masterVolume: 73, sfxVolume: 42, musicVolume: 30, musicMuted: false, masterMuted: false, sfxMuted: false,
  });
  const menu = page.getByRole("button", { name: "Game menu", exact: true });
  // A genuine touch supplies an unlock on platforms enforcing user activation.
  if (await menu.getAttribute("aria-expanded") !== "true") await menu.tap();

  if (process.env.COMMANDER_AUDIO_EXPECT_OLD === "1") {
    await expect.poll(async () => (await read(page)).mediaElements.some(url => url.includes("planeswalker-battle")), { timeout: 30000 }).toBe(true);
    await expect.poll(async () => (await read(page)).mediaPlays.some(url => url.includes("planeswalker-battle")), { timeout: 30000 }).toBe(true);
    expect((await read(page)).starts).toHaveLength(0);
    console.log("Old H witness: soundtrack constructed and played a seekable HTML media element");
    return;
  }

  await expect.poll(async () => Boolean(activeBattle(await read(page))), { timeout: 35000 }).toBe(true);
  const first = activeBattle(await read(page))!;
  expect(new URL(first.url).pathname.startsWith("/Mtg/audio/music/")).toBe(true);
  expect((await read(page)).mediaElements).toEqual([]);
  expect((await read(page)).mediaPlays).toEqual([]);
  await page.waitForTimeout(250);

  // The actual manager receives lifecycle events, not mocked audio calls.
  // Pagehide covers both the immediate departure and BFCache path.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await expect.poll(async () => (await read(page)).starts.filter(x => !x.stopped).length).toBe(0);
  await expect.poll(async () => (await read(page)).contexts.at(-1)).toBe("suspended");
  const count = (await read(page)).starts.length;
  await page.waitForTimeout(500);
  expect((await read(page)).starts.length).toBe(count);

  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await menu.tap();
  await expect.poll(async () => (await read(page)).starts.length, { timeout: 35000 }).toBeGreaterThan(count);
  await expect.poll(async () => Boolean(activeBattle(await read(page))), { timeout: 35000 }).toBe(true);
  expect(activeBattle(await read(page))!.url).toBe(first.url);
  expect(activeBattle(await read(page))!.offset).toBeGreaterThan(0);

  // The existing mute button stops actual music without changing saved volume.
  if (await menu.getAttribute("aria-expanded") !== "true") await menu.tap();
  await page.getByRole("button", { name: "Mute", exact: true }).tap();
  await expect.poll(async () => (await read(page)).starts.filter(x => !x.stopped).length).toBe(0);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("phase-preferences")!).state.masterMuted)).toBe(true);
  const mutedCount = (await read(page)).starts.length;
  await page.waitForTimeout(400);
  expect((await read(page)).starts.length).toBe(mutedCount);
  await page.getByRole("button", { name: "Unmute", exact: true }).tap();
  await expect.poll(async () => Boolean(activeBattle(await read(page))), { timeout: 35000 }).toBe(true);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("phase-preferences")!).state)).toMatchObject({
    masterVolume: 73, sfxVolume: 42, musicVolume: 30, musicMuted: false, masterMuted: false, sfxMuted: false,
  });

  // The board's soundtrack retires on navigation; the foreground menu can
  // play its own different track but must not keep a battle source playing.
  if (await menu.getAttribute("aria-expanded") !== "true") await menu.tap();
  await page.getByRole("button", { name: /^main menu$/i }).tap();
  await expect(page.getByRole("heading", { name: "Commander Table" })).toBeVisible({ timeout: 30000 });
  await expect.poll(async () => Boolean(activeBattle(await read(page)))).toBe(false);
  await expect.poll(async () => (await read(page)).starts.some(x => x.url.includes("planeswalker-menu") && !x.stopped && x.running && x.nonzero), { timeout: 35000 }).toBe(true);
  const end = await read(page);
  expect(end.mediaElements).toEqual([]);
  expect(end.mediaPlays).toEqual([]);
  expect(end.maxActive).toBe(1);
  // A site should not advertise metadata or a media playback status. The OS
  // notification UI itself is outside Playwright's emulation.
  const session = await page.evaluate(() => navigator.mediaSession ? {
    metadata: navigator.mediaSession.metadata, playbackState: navigator.mediaSession.playbackState,
  } : null);
  if (session) expect(session).toEqual({ metadata: null, playbackState: "none" });
});
