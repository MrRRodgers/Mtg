/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test";
import { openScene } from "./phoneLayoutState";

type Entry = {
  url: string;
  duration: number;
  offset: number;
  running: boolean;
  nonzero: boolean;
  sampleRate: number;
  decodedBytes: number;
  stopped: boolean;
};
type Evidence = { mediaElements: string[]; mediaPlays: string[]; mediaPauses: string[]; starts: Entry[]; contexts: string[]; maxActive: number; };

async function observe(page: Page) {
  await page.addInitScript(() => {
    const evidence: Evidence = { mediaElements: [], mediaPlays: [], mediaPauses: [], starts: [], contexts: [], maxActive: 0 };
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
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (input, success, failure) {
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
    const mediaPause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.pause = function () {
      if (isMusic(this.src)) evidence.mediaPauses.push(this.src);
      return mediaPause.call(this);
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
        const entry: Entry = { url, duration: buffer.duration, offset: args[1] ?? 0, running: this.context.state === "running", nonzero, sampleRate: buffer.sampleRate, decodedBytes: buffer.length * buffer.numberOfChannels * 4, stopped: false };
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
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === "http://127.0.0.1:4178") return route.continue();
    // The iPhone control keeps the existing streaming pipeline. Redirect
    // its known built-in CDN track request to the identical bundled local
    // file (including the requested byte range), without fetching music
    // from any remote server.
    if (url.origin === "https://data.phase-rs.dev" &&
        /^\/audio\/planeswalker-(menu|battle|deck|lobby|victory|defeat)[a-z0-9-]*\.m4a$/.test(url.pathname)) {
      const filename = url.pathname.split("/").pop();
      const response = await route.fetch({ url: `http://127.0.0.1:4178/Mtg/audio/music/${filename}` });
      return route.fulfill({ response, headers: { ...response.headers(), "access-control-allow-origin": "*" } });
    }
    return route.abort();
  });
}

test("Android foreground music is game audio and iPhone keeps its existing streaming lifecycle", async ({ page, browserName }) => {
  await onlyPackagedMedia(page);
  await observe(page);
  await openScene(page, "board", 4, "split", {
    masterVolume: 73, sfxVolume: 42, musicVolume: 30, musicMuted: false, masterMuted: false, sfxMuted: false,
  });
  const menu = page.getByRole("button", { name: "Game menu", exact: true });
  // A genuine touch supplies an unlock on platforms enforcing user activation.
  if (await menu.getAttribute("aria-expanded") !== "true") await menu.tap();

  if (process.env.COMMANDER_AUDIO_EXPECT_OLD === "1" || browserName === "webkit") {
    await expect.poll(async () => (await read(page)).mediaElements.some(url => url.includes("planeswalker-battle")), { timeout: 30000 }).toBe(true);
    await expect.poll(async () => (await read(page)).mediaPlays.some(url => url.includes("planeswalker-battle")), { timeout: 30000 }).toBe(true);
    expect((await read(page)).starts).toHaveLength(0);
    const beforePause = (await read(page)).mediaPauses.length;
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await expect.poll(async () => (await read(page)).mediaPauses.length).toBeGreaterThan(beforePause);
    await expect.poll(async () => (await read(page)).contexts.at(-1)).toBe("suspended");
    const plays = (await read(page)).mediaPlays.length;
    await page.waitForTimeout(400);
    expect((await read(page)).mediaPlays.length).toBe(plays);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await menu.tap();
    await expect.poll(async () => (await read(page)).mediaPlays.length, { timeout: 30000 }).toBeGreaterThan(plays);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("phase-preferences")!).state)).toMatchObject({
      masterVolume: 73, sfxVolume: 42, musicVolume: 30, musicMuted: false, masterMuted: false, sfxMuted: false,
    });
    console.log(browserName === "webkit" ? "iPhone streaming route preserved, including pagehide/pageshow" : "Old H witness: soundtrack constructed and played a seekable HTML media element");
    return;
  }

  await expect.poll(async () => Boolean(activeBattle(await read(page))), { timeout: 35000 }).toBe(true);
  const first = activeBattle(await read(page))!;
  expect(new URL(first.url).pathname.startsWith("/Mtg/audio/music/")).toBe(true);
  expect(first.sampleRate).toBe(24000);
  expect(first.decodedBytes).toBeGreaterThan(0);
  expect(first.decodedBytes).toBeLessThanOrEqual(48 * 1024 * 1024);
  console.log("Android decoded soundtrack metrics", JSON.stringify(first));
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
  expect(end.starts.every(x => x.sampleRate === 24000 && x.decodedBytes <= 48 * 1024 * 1024)).toBe(true);
  console.log("Android soundtrack lifecycle maximum decoded bytes", Math.max(...end.starts.map(x => x.decodedBytes)), "max active voices", end.maxActive);
  // A site should not advertise metadata or a media playback status. The OS
  // notification UI itself is outside Playwright's emulation.
  const session = await page.evaluate(() => navigator.mediaSession ? {
    metadata: navigator.mediaSession.metadata, playbackState: navigator.mediaSession.playbackState,
  } : null);
  if (session) expect(session).toEqual({ metadata: null, playbackState: "none" });
});

test("all shipped Android soundtrack buffers fit the single-voice memory budget", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium" || process.env.COMMANDER_AUDIO_EXPECT_OLD === "1",
    "Android-only memory diagnostic; iPhone keeps streaming");
  await onlyPackagedMedia(page);
  await page.addInitScript(() => {
    localStorage.setItem("phase-preferences", JSON.stringify({ version: 42, state: { masterMuted: true } }));
  });
  await page.goto("./");
  const metrics = await page.evaluate(async () => {
    const names = [
      "menu-main", "menu-alt", "deck-builder", "deck-builder-alt", "lobby-waiting",
      "battle-early-1", "battle-early-2", "battle-mid-1", "battle-mid-2", "battle-mid-3",
      "battle-late-1", "battle-late-2", "battle-any-1", "victory", "defeat",
    ];
    const rows: { name: string; encoded: number; decoded: number; rate: number; duration: number; channels: number }[] = [];
    for (const name of names) {
      // Each buffer lives only in this iteration; no retained PCM/cache and
      // no audio device output. Record numeric format metadata only.
      const response = await fetch(`/Mtg/audio/music/planeswalker-${name}.m4a`);
      if (!response.ok) throw new Error(`Missing packaged track ${name}`);
      const input = await response.arrayBuffer();
      const encoded = input.byteLength;
      const decoder = new OfflineAudioContext(1, 1, 24000);
      const buffer = await decoder.decodeAudioData(input);
      rows.push({ name, encoded, decoded: buffer.length * buffer.numberOfChannels * 4,
        rate: buffer.sampleRate, duration: buffer.duration, channels: buffer.numberOfChannels });
    }
    return rows;
  });
  expect(metrics).toHaveLength(15);
  expect(metrics.every(row => row.rate === 24000 && row.encoded <= 6 * 1024 * 1024 &&
    row.decoded > 0 && row.decoded <= 48 * 1024 * 1024)).toBe(true);
  console.log("ACTUAL PACKAGED ANDROID SOUNDTRACK BUFFER METADATA", JSON.stringify(metrics));
  console.log("MAXIMUM ACTUAL DECODED ANDROID TRACK", JSON.stringify([...metrics].sort((a,b) => b.decoded - a.decoded)[0]));
});

test("Android custom soundtrack retains existing streaming and never buffers arbitrary tracks", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium" || process.env.COMMANDER_AUDIO_EXPECT_OLD === "1",
    "Android custom-theme preservation check");
  await onlyPackagedMedia(page);
  await observe(page);
  // A custom manifest using the provided local music as a stand-in. The
  // custom path must remain streaming, so no arbitrary full-track decode.
  const url = "http://127.0.0.1:4178/Mtg/review-custom-audio-theme.json";
  const track = "/Mtg/audio/music/planeswalker-battle-early-1.m4a";
  await page.route(url, route => route.fulfill({ json: {
    id: "review-custom", name: "Review custom", version: 1, sfx: [],
    music: {
      menu: [{ id: "custom-menu", url: track }],
      battlefield: [{ id: "custom-battle", url: track }],
    },
  } }));
  await openScene(page, "board", 4, "split", {
    masterVolume: 73, sfxVolume: 42, musicVolume: 30, musicMuted: false, masterMuted: false, sfxMuted: false,
    audioThemeId: "review-custom", customThemeUrls: [{ id: "review-custom", url }],
  });
  const menu = page.getByRole("button", { name: "Game menu", exact: true });
  if (await menu.getAttribute("aria-expanded") !== "true") await menu.tap();
  await expect.poll(async () => (await read(page)).mediaElements.some(x => x.endsWith(track)), { timeout: 35000 }).toBe(true);
  await expect.poll(async () => (await read(page)).mediaPlays.some(x => x.endsWith(track)), { timeout: 35000 }).toBe(true);
  expect((await read(page)).starts.filter(x => !x.stopped)).toEqual([]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("phase-preferences")!).state.audioThemeId)).toBe("review-custom");
});
