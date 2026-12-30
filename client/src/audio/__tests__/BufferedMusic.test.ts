import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BufferedMusic, usesBufferedMobileMusic } from "../BufferedMusic";

const url = "/Mtg/audio/music/planeswalker-menu-main.m4a";
const bytes = new ArrayBuffer(8);
const decoded = { duration: 30 } as AudioBuffer;

function fakeContext() {
  const sources: Array<{
    buffer: AudioBuffer | null;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }> = [];
  const mock = {
    state: "running",
    currentTime: 0,
    decodeAudioData: vi.fn().mockResolvedValue(decoded),
    createBufferSource: vi.fn(() => {
      const source = {
        buffer: null as AudioBuffer | null, start: vi.fn(), stop: vi.fn(),
        connect: vi.fn(), disconnect: vi.fn(), onended: null as (() => void) | null,
      };
      sources.push(source);
      return source;
    }),
  };
  return { mock, sources, context: mock as unknown as AudioContext };
}
const gain = {} as GainNode;
const response = () => ({ ok: true, arrayBuffer: async () => bytes }) as Response;

describe("mobile buffered soundtrack voice", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response()));
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["Android", "Mozilla/5.0 (Linux; Android 14) Mobile Safari/537.36", 1, true],
    ["iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 1, true],
    ["iPad desktop UA", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)", 5, true],
    ["desktop", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)", 0, false],
  ])("selects the intended host: %s", (_name, userAgent, maxTouchPoints, expected) => {
    vi.stubGlobal("navigator", { userAgent, maxTouchPoints });
    expect(usesBufferedMobileMusic()).toBe(expected);
  });

  it("deduplicates play, stops and releases on pause, then resumes at the saved offset", async () => {
    const { mock, sources, context } = fakeContext();
    const voice = new BufferedMusic(context, gain, url, () => true);
    const ended = vi.fn();
    voice.addEventListener("ended", ended);
    const first = voice.play();
    expect(voice.play()).toBe(first);
    await first;
    expect(sources).toHaveLength(1);
    expect(sources[0].buffer).toBe(decoded);
    expect(sources[0].connect).toHaveBeenCalledWith(gain);
    expect(sources[0].start).toHaveBeenCalledWith(0, 0);
    expect(voice.paused).toBe(false);
    mock.currentTime = 5;
    voice.pause();
    expect(sources[0].onended).toBeNull();
    expect(sources[0].stop).toHaveBeenCalledOnce();
    expect(sources[0].disconnect).toHaveBeenCalledOnce();
    expect(ended).not.toHaveBeenCalled();
    expect(voice.paused).toBe(true);
    mock.currentTime = 10;
    await voice.play();
    expect(sources).toHaveLength(2);
    expect(sources[1].start).toHaveBeenCalledWith(0, 5);
    expect(mock.decodeAudioData).toHaveBeenCalledTimes(2);
    sources[1].onended?.();
    expect(voice.ended).toBe(true);
    expect(voice.paused).toBe(true);
    expect(ended).toHaveBeenCalledOnce();
    expect(sources[1].disconnect).toHaveBeenCalledOnce();
  });

  it("does not open a buffer after its pending fetch is cancelled", async () => {
    const { mock, context, sources } = fakeContext();
    let resolve!: (r: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>((res) => { resolve = res; }));
    const voice = new BufferedMusic(context, gain, url, () => true);
    const pending = voice.play();
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    const signal = vi.mocked(fetch).mock.calls[0][1]?.signal;
    voice.pause();
    expect(signal?.aborted).toBe(true);
    resolve(response());
    await rejected;
    expect(mock.decodeAudioData).not.toHaveBeenCalled();
    expect(sources).toHaveLength(0);
  });

  it("never starts a stale decoded buffer when disposed or foreground permission changed", async () => {
    const { mock, context, sources } = fakeContext();
    let finishDecode!: (b: AudioBuffer) => void;
    mock.decodeAudioData.mockImplementationOnce(() => new Promise<AudioBuffer>((resolve) => { finishDecode = resolve; }));
    let mayPlay = true;
    const voice = new BufferedMusic(context, gain, url, () => mayPlay);
    const pending = voice.play();
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(mock.decodeAudioData).toHaveBeenCalledOnce());
    mayPlay = false;
    voice.dispose();
    finishDecode(decoded);
    await rejected;
    expect(sources).toHaveLength(0);
    mayPlay = true;
    await expect(voice.play()).rejects.toMatchObject({ name: "InvalidStateError" });
  });

  it("does not fetch when the audio device or foreground gesture has not unlocked playback", async () => {
    const { mock, context } = fakeContext();
    mock.state = "suspended";
    const voice = new BufferedMusic(context, gain, url, () => true);
    await expect(voice.play()).rejects.toMatchObject({ name: "InvalidStateError" });
    expect(fetch).not.toHaveBeenCalled();
  });
});
