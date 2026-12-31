import { isTauri } from "../services/platform";

/** Android browser soundtracks are game audio, not seekable media players.
 * Leave the existing iOS/Safari and desktop/Tauri streaming pipeline intact:
 * buffering whole tracks is deliberately not extended to memory-sensitive iOS. */
export function usesBufferedMobileMusic(): boolean {
  if (isTauri() || typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /Android/i.test(ua);
}

/** Shared structural contract with the desktop HTMLAudioElement. */
export interface MusicPlayback {
  readonly paused: boolean;
  readonly ended: boolean;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: "ended", listener: () => void): void;
}

// decodeAudioData itself is not abortable. Serialize soundtrack decodes so a
// rapid route/theme change never starts several full-track decodes at once.
// Stale work is rejected before/after decoding; no decoded-track cache.
export const MUSIC_SAMPLE_RATE = 24000;
export const MAX_ENCODED_MUSIC_BYTES = 6 * 1024 * 1024;
export const MAX_DECODED_MUSIC_BYTES = 48 * 1024 * 1024;

function capacityError(): DOMException {
  return new DOMException("Soundtrack exceeds the Android game-audio memory budget", "QuotaExceededError");
}

let decodeTail: Promise<void> = Promise.resolve();
function decodeOne(input: ArrayBuffer, allowed: () => boolean): Promise<AudioBuffer> {
  const result = decodeTail.then(async () => {
    if (!allowed()) throw new DOMException("Playback no longer requested", "AbortError");
    // Decode music at a deliberately bounded 24 kHz in an offline context
    // (which opens no output device). Background music is resampled by the
    // shared live context, leaving card SFX and their quality untouched.
    const decoder = new OfflineAudioContext(1, 1, MUSIC_SAMPLE_RATE);
    const decoded = await decoder.decodeAudioData(input);
    if (!allowed()) throw new DOMException("Playback no longer requested", "AbortError");
    if (decoded.sampleRate !== MUSIC_SAMPLE_RATE ||
        decoded.length * decoded.numberOfChannels * 4 > MAX_DECODED_MUSIC_BYTES) throw capacityError();
    return decoded;
  });
  decodeTail = result.then(() => undefined, () => undefined);
  return result;
}

/**
 * A single soundtrack voice using the existing Web Audio music gain bus.
 * This deliberately does not construct an HTMLMediaElement, register a Media
 * Session or advertise a seekable timeline. The phone OS still owns its
 * notification policy. A pause (hidden/muted) stops and disconnects the voice
 * immediately, cancels pending fetches and releases its decoded buffer; only
 * the playback offset is kept for a legal foreground resume.
 */
export class BufferedMusic implements MusicPlayback {
  private source: AudioBufferSourceNode | null = null;
  private offset = 0;
  private startedAt = 0;
  private startedOffset = 0;
  private finished = false;
  private disposed = false;
  private pending: Promise<void> | null = null;
  private controller: AbortController | null = null;
  private generation = 0;
  private readonly endedListeners = new Set<() => void>();

  constructor(
    private readonly ctx: AudioContext,
    private readonly output: GainNode,
    private readonly url: string,
    private readonly mayPlay: () => boolean,
  ) {}

  get paused(): boolean { return this.source === null; }
  get ended(): boolean { return this.finished; }

  addEventListener(type: "ended", listener: () => void): void {
    if (type === "ended") this.endedListeners.add(listener);
  }

  play(): Promise<void> {
    if (this.disposed || this.finished || !this.mayPlay() || this.ctx.state !== "running") {
      return Promise.reject(new DOMException("Playback not available", "InvalidStateError"));
    }
    if (this.source) return Promise.resolve();
    if (this.pending) return this.pending;
    const gen = ++this.generation;
    const controller = new AbortController();
    this.controller = controller;
    const allowed = () =>
      !this.disposed && !this.finished && !controller.signal.aborted &&
      this.generation === gen && this.mayPlay() && this.ctx.state === "running";
    const work = this.loadAndStart(controller.signal, allowed);
    this.pending = work;
    void work.finally(() => {
      if (this.generation === gen) {
        this.pending = null;
        this.controller = null;
      }
    }).catch(() => {});
    return work;
  }

  private async loadAndStart(signal: AbortSignal, allowed: () => boolean): Promise<void> {
    const response = await fetch(this.url, { signal });
    if (!allowed()) throw new DOMException("Playback no longer requested", "AbortError");
    if (!response.ok) throw new Error(`Music request failed: HTTP ${response.status}`);
    const contentLength = Number(response.headers?.get("content-length"));
    if (contentLength > MAX_ENCODED_MUSIC_BYTES) throw capacityError();
    const input = await response.arrayBuffer();
    if (!allowed()) throw new DOMException("Playback no longer requested", "AbortError");
    if (input.byteLength > MAX_ENCODED_MUSIC_BYTES) throw capacityError();
    const buffer = await decodeOne(input, allowed);
    if (!allowed()) throw new DOMException("Playback no longer requested", "AbortError");

    // A near-end pause can have an offset rounded onto the very last frame.
    // Start from zero only when that track already finished completely.
    const offset = this.offset < buffer.duration ? this.offset : 0;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.output);
    source.onended = () => {
      if (this.source !== source) return;
      this.source = null;
      this.finished = true;
      source.onended = null;
      source.disconnect();
      for (const listener of this.endedListeners) listener();
    };
    this.source = source;
    this.startedAt = this.ctx.currentTime;
    this.startedOffset = offset;
    try {
      source.start(0, offset);
    } catch (error) {
      this.source = null;
      source.onended = null;
      source.disconnect();
      throw error;
    }
  }

  pause(): void {
    this.generation++;
    this.controller?.abort();
    this.controller = null;
    this.pending = null;
    const source = this.source;
    this.source = null;
    if (!source) return;
    this.offset = this.startedOffset + Math.max(0, this.ctx.currentTime - this.startedAt);
    source.onended = null;
    try { source.stop(); } catch { /* natural end may have won the race */ }
    source.disconnect();
  }

  dispose(): void {
    this.disposed = true;
    this.pause();
    this.endedListeners.clear();
  }
}
