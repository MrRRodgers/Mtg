import type { StepEffect } from "../animation/types";
import { usePreferencesStore } from "../stores/preferencesStore";
import { useAudioHealthStore } from "../stores/audioHealthStore";

import { fetchWithCache } from "./audioCache";
import { BufferedMusic, usesBufferedMobileMusic, type MusicPlayback } from "./BufferedMusic";
import { PLANESWALKER_THEME } from "./planeswalkerTheme";
import { findManifest, resolveTheme } from "./themeRegistry";
import type {
  AudioContextName,
  AudioThemeManifest,
  GamePhaseTag,
  ResolvedTheme,
  ThemeTrack,
} from "./types";

/** Fisher-Yates shuffle (in-place). */
function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const DEFAULT_PHASE_BREAKPOINTS = { mid: 5, late: 10 };

/**
 * How much of the active theme's SFX is playable — what the buffer map holds,
 * which is the same thing `playSfx` reads.
 *
 * - `skipped` — nothing to say: audio is off, there is no context, or the theme
 *   declares no SFX. Not a statement about whether the host can play sound.
 * - `none` — nothing decoded. On a host with a working media pipeline that does
 *   not happen, so it is the pipeline reporting itself broken.
 * - `partial` / `loaded` — some or all decoded; sound works either way.
 */
export type SfxPreloadResult = "skipped" | "none" | "partial" | "loaded";

/** UI announcements are independent of engine GameEvent sound mappings. */
export type AudioCue = "priority";
export type ContestCue = "tick" | "go" | "win" | "lose" | "neutral";

const CUE_NOTES: Record<AudioCue, readonly { frequency: number; offset: number }[]> = {
  priority: [
    { frequency: 659.25, offset: 0 },
    { frequency: 880, offset: 0.11 },
  ],
};

// Existing contest beeps share the same gated SFX bus rather than
// creating an independent device/context that can outlive the page.
const CONTEST_NOTES: Record<ContestCue, readonly { frequency: number; offset: number; duration: number }[]> = {
  tick: [{ frequency: 440, offset: 0, duration: 0.08 }],
  go: [{ frequency: 880, offset: 0, duration: 0.25 }],
  win: [{ frequency: 523, offset: 0, duration: 0.12 }, { frequency: 659, offset: 0.12, duration: 0.12 }, { frequency: 784, offset: 0.24, duration: 0.25 }],
  lose: [{ frequency: 392, offset: 0, duration: 0.15 }, { frequency: 330, offset: 0.15, duration: 0.15 }, { frequency: 262, offset: 0.3, duration: 0.3 }],
  neutral: [{ frequency: 440, offset: 0, duration: 0.12 }, { frequency: 440, offset: 0.18, duration: 0.12 }],
};

class AudioManager {
  private ctx: AudioContext | null = null;
  private sfxBuffers = new Map<string, AudioBuffer>();
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private currentAudio: MusicPlayback | null = null;
  private trackOrder: ThemeTrack[] = [];
  private trackIndex = 0;
  private isWarmedUp = false;
  private disabled = false;
  private deviceOpenArmed = false;
  private crossfadeInProgress = false;
  /** Incremented on every context/theme change to invalidate stale timeouts. */
  private generation = 0;
  /** Separate element for victory/defeat stingers, so setContext can stop them. */
  private stingerAudio: MusicPlayback | null = null;
  private lifecycleInstalled = false;
  private pageAway = false;
  private frozen = false;
  private backgrounded = false;
  private lifecycleGeneration = 0;
  private needsForegroundRecovery = false;
  private musicWanted = false;
  private readonly fadingAudio = new Set<MusicPlayback>();
  private mobileMusicSilent = false;
  private readonly musicTimers = new Set<ReturnType<typeof setTimeout>>();
  private readonly activeSfx = new Map<AudioScheduledSourceNode, () => void>();


  // Theme & context state
  private activeTheme: ResolvedTheme = resolveTheme(PLANESWALKER_THEME);
  private activeContext: AudioContextName = "menu";
  private battlefieldPhase: GamePhaseTag = "early";

  /**
   * Permanently skip audio for this session: `warmUp()` becomes a no-op so no
   * device-open path can run (every other device touch already guards on a
   * null `ctx`). Boot sets this for either fault it can detect — the shell
   * reporting the OS audio server wedged (WebKitGTK opens the device
   * synchronously on the page main thread, so opening it then would freeze
   * the page), or the platform's media pipeline failing to decode any sound
   * within the boot deadline, which leaves every later pipeline just as dead.
   * The second case latches after `warmUp()` has already built a context, so
   * `disable()` does not itself imply a null `ctx`; the invariant is that once
   * disabled, `ctx` stays null after any `dispose()`/`restart()` cycle, and an
   * `isWarmedUp`-based fast path must never bypass the `disabled` check.
   *
   * Because the context can outlive the latch — and can outlive it with
   * buffers already decoded — the flag guards every method that OPENS a media
   * pipeline, FEEDS one, or RESUMES one: `warmUp()` (the device),
   * `preloadSfx()` (a decode), `playTrack()`/`playStinger()` (a media element
   * source), `playSfx()` (a buffer source), `playCue()` (oscillators, and a direct `ctx.resume()`),
   * `startMusic()` (the rotation entry point), and `ensurePlayback()` (a direct
   * `ctx.resume()`). A new method in any of those categories must join the
   * set. Pure parameter automation on nodes that already exist — gain ramps,
   * `dispose()`'s teardown — is inert on a dead context and stays unguarded.
   *
   * `setContext()` is deliberately NOT guarded: it is the teardown path as well
   * as the start path, so an early return would strand music that was already
   * playing when the latch fired, leaving a "disabled" manager audible. It
   * reaches playback only through `startMusic()`/`playTrack()`, both of which
   * check, so the pipeline stays shut while its `stopMusic()` half keeps
   * working.
   *
   * Asynchronous continuations RECHECK rather than inheriting their caller's
   * guard: an entry check is stale by the time a callback runs, so
   * `playTrack()`'s `ended` handler and its `play()`-rejection path each latch
   * on `disabled` and the generation before touching the context again, and
   * `loadBuffer()` rechecks `disabled` plus the captured context and theme
   * across both of its awaits. Every `await` and every callback in this file
   * that afterwards touches the context is covered by that rule; a new one
   * must recheck too, choosing the invalidation signal that matches what it
   * produces (generation for music rotation, theme identity for SFX buffers,
   * context/gain identity plus the caller's `AbortSignal` for UI cues).
   */
  disable(): void {
    this.disabled = true;
    if (this.usesBufferedTheme() || this.currentAudio instanceof BufferedMusic) {
      this.currentAudio?.pause();
      this.stopStinger();
      this.cancelMusicTimers();
      this.stopTransientSfx();
    }
  }

  get isDisabled(): boolean {
    return this.disabled;
  }

  /**
   * Allow device-open. Until the boot gate has a verdict, every warmUp()
   * caller — gesture handlers, VolumeControl restart/ensurePlayback, future
   * callers — is a no-op, so no UI path (e.g. Tab+Enter through the splash
   * overlay, which blocks pointers but is not a focus trap) can open the
   * device before audioDeviceSafe() resolves. ensurePreload() arms this
   * right after the verdict, on every platform.
   */
  armDeviceOpen(): void {
    this.deviceOpenArmed = true;
    this.installLifecycle();
  }

  /** Create AudioContext and gain nodes. Apply saved volume preferences. */
  warmUp(): void {
    if (this.disabled || !this.deviceOpenArmed || this.isWarmedUp || this.outputBlocked()) return;
    this.ctx = new AudioContext();
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain();
    this.musicGain.connect(this.ctx.destination);

    this.applySavedGains();
    this.mobileMusicSilent = this.computeEffectiveMusicGain(usePreferencesStore.getState()) <= 0;
    this.isWarmedUp = true;
  }

  // ---------------------------------------------------------------------------
  // Theme loading
  // ---------------------------------------------------------------------------

  /**
   * Load a theme manifest: resolve it, clear old SFX buffers, and begin
   * background preload of SFX assets (does not block on external fetches).
   */
  async loadTheme(manifest: AudioThemeManifest): Promise<void> {
    this.activeTheme = resolveTheme(manifest);
    this.sfxBuffers.clear();
    // Fire background preload — do not await
    this.preloadSfx();
    // Restart music with the new theme's tracks if currently playing
    if (this.currentAudio) {
      this.setContext(this.activeContext, true);
    }
  }

  // ---------------------------------------------------------------------------
  // SFX
  // ---------------------------------------------------------------------------

  /**
   * How much of the active theme is playable right now.
   *
   * Reads the buffer map rather than the outcome of a preload pass, because
   * the map is what `playSfx` reads and because a caller may need an answer
   * while a pass is still in flight: `preloadSfx` cannot resolve until every
   * file settles, but the files that already decoded are playable the moment
   * they land. The boot deadline depends on that distinction — one file that
   * never settles must not cost the user every other sound (issue #6744).
   *
   * Sharing one classifier with `preloadSfx` is what keeps "what boot decided"
   * and "what is actually playable" from drifting apart.
   */
  sfxAvailability(): SfxPreloadResult {
    if (this.disabled || !this.ctx) return "skipped";
    const entries = Object.entries(this.activeTheme.sfxMap);
    const urls = [...new Set(entries.map(([, url]) => url))];
    if (urls.length === 0) return "skipped";

    const loaded = urls.filter((url) =>
      entries.some(([eventType, u]) => u === url && this.sfxBuffers.has(eventType)),
    ).length;
    if (loaded === 0) return "none";
    return loaded === urls.length ? "loaded" : "partial";
  }

  /**
   * Preload all unique SFX files into AudioBuffers (background, non-blocking).
   *
   * `loadBuffer` swallows per-file failures on purpose — one unreachable sound
   * must not take the rest down — so the result is read off the buffer map
   * afterwards. A pass where *nothing* decoded is not a partial failure; it is
   * the platform telling us it cannot play sound at all, and the boot gate has
   * to be able to tell those apart.
   */
  async preloadSfx(): Promise<SfxPreloadResult> {
    if (this.disabled || !this.ctx) return "skipped";
    const entries = Object.entries(this.activeTheme.sfxMap);
    const urls = [...new Set(entries.map(([, url]) => url))];
    if (urls.length === 0) return "skipped";

    await Promise.all(
      urls.map((url) => {
        // Find the eventType(s) that map to this URL
        const eventTypes = entries
          .filter(([_, u]) => u === url)
          .map(([et]) => et);
        return this.loadBuffer(url, eventTypes);
      }),
    );

    return this.sfxAvailability();
  }

  /** Play a single SFX by GameEvent type. */
  playSfx(eventType: string, volume = 1.0): void {
    // `disabled` can latch after warm-up with buffers already decoded, so the
    // ctx/gain guards below do not cover it: starting a source node on a
    // latched-off host would push audio at a stack we just declared dead.
    if (this.disabled || this.outputBlocked() || !this.ctx || this.ctx.state !== "running" || !this.sfxGain) return;

    const buffer = this.sfxBuffers.get(eventType);
    if (!buffer) {
      console.debug(`[SFX] No buffer for "${eventType}" (loaded: ${[...this.sfxBuffers.keys()].join(", ")})`);
      return;
    }

    const prefs = usePreferencesStore.getState();
    if (this.computeEffectiveSfxGain(prefs) <= 0) return;

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;

    const level = volume * (this.activeTheme.sfxVolumes[eventType] ?? 1);
    let envelope: GainNode | undefined;
    if (level !== 1.0) {
      const gain = this.ctx.createGain();
      envelope = gain;
      gain.gain.value = level;
      source.connect(gain);
      gain.connect(this.sfxGain);
    } else {
      source.connect(this.sfxGain);
    }

    this.trackSfx(source, envelope);
    source.start();
  }

  /**
   * Synthesize a brief UI cue through the same volume bus as game SFX. A cue
   * deferred behind a suspended context is dropped if `signal` aborts first.
   */
  playCue(cue: AudioCue, signal?: AbortSignal): void {
    this.playNotes(CUE_NOTES[cue], signal);
  }

  playContestCue(cue: ContestCue): void {
    this.playNotes(CONTEST_NOTES[cue]);
  }

  private playNotes(notes: readonly { frequency: number; offset: number; duration?: number }[], signal?: AbortSignal): void {
    if (this.disabled || this.outputBlocked() || !this.ctx || !this.sfxGain || signal?.aborted) return;
    if (this.computeEffectiveSfxGain(usePreferencesStore.getState()) <= 0) return;

    const ctx = this.ctx;
    const sfxGain = this.sfxGain;
    // A blocked foreground recovery is not permission to queue fresh beeps
    // behind the next gesture. Prior cues are already invalidated by life.
    if (this.needsForegroundRecovery && ctx.state !== "running") return;
    const life = this.lifecycleGeneration;
    const play = () => {
      // A resume can settle after disable, teardown, a volume change, or the
      // caller no longer wanting the cue.
      if (this.disabled || this.outputBlocked() || this.lifecycleGeneration !== life || this.ctx !== ctx || this.sfxGain !== sfxGain) return;
      if (signal?.aborted) return;
      if (ctx.state === "closed") return;
      if (this.computeEffectiveSfxGain(usePreferencesStore.getState()) <= 0) return;

      const now = ctx.currentTime;
      for (const { frequency, offset, duration } of notes) {
        const start = now + offset;
        const end = start + (duration ?? 0.24);
        const oscillator = ctx.createOscillator();
        const envelope = ctx.createGain();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, start);
        if (duration === undefined) {
          envelope.gain.setValueAtTime(0, start);
          envelope.gain.linearRampToValueAtTime(0.13, start + 0.012);
          envelope.gain.linearRampToValueAtTime(0, end);
        } else {
          // Preserve the existing contest note envelope and durations.
          envelope.gain.setValueAtTime(0.15, start);
          envelope.gain.exponentialRampToValueAtTime(0.0001, end);
        }
        oscillator.connect(envelope);
        envelope.connect(sfxGain);
        this.trackSfx(oscillator, envelope);
        oscillator.start(start);
        oscillator.stop(end);
      }
    };

    if (ctx.state !== "running") {
      // Suspended by autoplay policy, or interrupted (iOS/Safari); the cue is
      // best-effort either way.
      void ctx.resume().then(play).catch(() => {});
    } else {
      play();
    }
  }

  /**
   * Play SFX for an animation step, consolidating same-type effects
   * into a single slightly louder sound.
   * With `scheduleDraw`, each draw's launch delay goes to the caller, which
   * plays it on the flight clock; without, the draws consolidate like the rest.
   */
  playSfxForStep(
    effects: readonly StepEffect[],
    scheduleDraw?: (delayMs: number) => void,
  ): void {
    if (this.outputBlocked()) return;
    let draws = 0;
    const typeCounts = new Map<string, number>();
    for (const effect of effects) {
      if (effect.displayOnly) continue;
      const { event } = effect;
      // A hit that was prevented in full still plays, but hurts nothing.
      if ((event.type === "DamageDealt" && event.data.amount === 0)
          || (event.type === "GroupedDamageFlurry" && event.data.total_damage === 0)) continue;
      if (effect.drawSound || event.type === "CardDrawn") {
        if (scheduleDraw) scheduleDraw(effect.drawFlight?.delayMs ?? 0);
        else draws++;
        continue;
      }
      const sfxKey = this.resolveSfxKey(event);
      typeCounts.set(sfxKey, (typeCounts.get(sfxKey) ?? 0) + 1);
    }

    for (const [type, count] of typeCounts) this.playConsolidated(type, count);
    this.playDraws(draws);
  }

  /** The sound of `count` cards drawn at the same moment. */
  playDraws(count: number): void {
    if (count > 0) this.playConsolidated("CardDrawn", count);
  }

  private playConsolidated(type: string, count: number): void {
    if (!this.activeTheme.sfxMap[type]) return;
    this.playSfx(type, count > 1 ? Math.min(1.0 + count * 0.15, 1.5) : 1.0);
  }

  // ---------------------------------------------------------------------------
  // Context management
  // ---------------------------------------------------------------------------

  /**
   * Switch audio context (e.g., "menu" → "battlefield").
   * If `force` is true, restarts music even if the context hasn't changed
   * (used by ensurePlayback and reconnection).
   */
  setContext(context: AudioContextName, force = false): void {
    if (context === this.activeContext && !force) {
      // Same context — only restart if music isn't playing
      if (this.currentAudio) return;
    }

    this.activeContext = context;
    this.generation++;
    this.stopStinger();
    if (this.outputBlocked()) {
      this.stopMusic(0);
      this.musicWanted = true;
      return;
    }

    if (this.usesBufferedTheme() || this.currentAudio instanceof BufferedMusic) {
      // A mobile soundtrack owns at most one decoded track. Retire the
      // previous route immediately rather than overlapping two full buffers.
      this.stopMusic(0);
      this.cancelMusicTimers();
      this.crossfadeInProgress = false;
      this.resetMusicGain();
      this.startMusic();
      return;
    }

    if (this.currentAudio) {
      // Crossfade: fade out old track, then fade in new track after overlap
      const fadeDuration = 1.5;
      const gen = this.generation;
      this.stopMusic(fadeDuration);
      this.musicWanted = true;
      this.scheduleMusic(() => {
        // Bail if context changed again during fade
        if (this.generation !== gen) return;
        this.resetMusicGain();
        this.fadeInMusic();
      }, fadeDuration * 500); // Start new track at 50% through fade-out for overlap
    } else {
      this.resetMusicGain();
      this.startMusic();
    }
  }

  /**
   * Update the battlefield music phase. Triggers a track switch only when
   * the phase actually changes and the theme has phase-tagged tracks.
   */
  setBattlefieldPhase(phase: GamePhaseTag): void {
    if (phase === this.battlefieldPhase) return;

    // Record the phase immediately so it's never lost, even if a fade is
    // already in flight. nextTrackIndex re-filters against battlefieldPhase,
    // so the next natural rotation will pick up the new phase's tracks.
    this.battlefieldPhase = phase;

    if (this.crossfadeInProgress) return;

    // Only rebuild track list if we're currently in battlefield context
    if (this.activeContext !== "battlefield") return;

    // Check if the current track still matches the new phase
    const currentTrack = this.trackOrder[this.trackIndex];
    if (currentTrack && (currentTrack.phase === "any" || currentTrack.phase === phase)) {
      return; // Current track is fine for the new phase
    }

    // Rebuild and restart with phase-appropriate tracks
    if (this.currentAudio instanceof BufferedMusic) {
      this.generation++;
      this.stopMusic(0);
      this.resetMusicGain();
      this.startMusic();
      return;
    }
    if (this.currentAudio) {
      this.crossfadeInProgress = true;
      this.generation++;
      const gen = this.generation;
      this.stopMusic(this.outputBlocked() ? 0 : 2.5);
      this.musicWanted = true;
      if (this.outputBlocked()) {
        this.crossfadeInProgress = false;
        return;
      }
      this.scheduleMusic(() => {
        this.crossfadeInProgress = false;
        // Another generation-bumping call (setContext, playStinger, etc.)
        // interrupted us — restore gain so music isn't left silenced, then
        // let the interrupting caller drive playback.
        if (this.generation !== gen) {
          this.resetMusicGain();
          return;
        }
        this.resetMusicGain();
        this.startMusic();
      }, 2500);
    }
  }

  /** Get the phase breakpoints from the active theme (or defaults). */
  getPhaseBreakpoints(): { mid: number; late: number } {
    return (
      this.activeTheme.manifest.phaseBreakpoints ?? DEFAULT_PHASE_BREAKPOINTS
    );
  }

  // ---------------------------------------------------------------------------
  // Stingers
  // ---------------------------------------------------------------------------

  /**
   * Play a one-shot victory or defeat stinger. Uses a separate Audio element
   * to avoid triggering the track rotation `ended` handler.
   * Falls back to stopMusic(2.0) if the theme has no stinger tracks.
   */
  playStinger(context: "victory" | "defeat"): void {
    const tracks = this.activeTheme.musicByContext[context];
    if (tracks.length === 0) {
      this.stopMusic(2.0);
      return;
    }

    // Invalidate any in-flight crossfade/ended timeouts before stopping music
    this.generation++;
    // Stop current music immediately
    this.stopMusic(0);

    if (this.disabled || this.outputBlocked() || !this.ctx || !this.musicGain ||
        this.computeEffectiveMusicGain(usePreferencesStore.getState()) <= 0) return;

    // Reset music gain — cancelScheduledValues first so .value assignment
    // takes effect (WebAudio spec: automation overrides direct .value writes)
    const now = this.ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    const prefs = usePreferencesStore.getState();
    this.musicGain.gain.setValueAtTime(
      this.computeEffectiveMusicGain(prefs),
      now,
    );

    // Stop any previously playing stinger
    this.stopStinger();

    // Separate one-shot voice, not part of the track rotation.
    const track = tracks[Math.floor(Math.random() * tracks.length)];
    const life = this.lifecycleGeneration;
    const gen = this.generation;
    const ctx = this.ctx;
    const allowed = () => !this.disabled && !this.outputBlocked() &&
      this.lifecycleGeneration === life && this.generation === gen &&
      this.ctx === ctx && this.stingerAudio === audio &&
      this.computeEffectiveMusicGain(usePreferencesStore.getState()) > 0;
    const audio: MusicPlayback = this.createMusicPlayback(track.url, allowed);
    this.stingerAudio = audio;
    audio.addEventListener("ended", () => {
      if (this.stingerAudio === audio) {
        this.releaseMusic(audio);
        this.stingerAudio = null;
      }
    });

    audio.play().then(() => {
      if (!allowed()) this.releaseMusic(audio);
    }).catch(() => {
      /* stinger playback failed — silent fallback */
    });
  }

  // ---------------------------------------------------------------------------
  // Music playback
  // ---------------------------------------------------------------------------

  /** Start music playback with shuffled track rotation for the active context. */
  startMusic(): void {
    this.musicWanted = true;
    if (this.disabled || this.outputBlocked() || !this.ctx || !this.musicGain) return;

    const prefs = usePreferencesStore.getState();
    if (this.computeEffectiveMusicGain(prefs) <= 0) return;

    let tracks = this.activeTheme.musicByContext[this.activeContext];

    // For battlefield context, filter by current phase
    if (this.activeContext === "battlefield") {
      const phaseFiltered = tracks.filter(
        (t) => t.phase === "any" || t.phase === this.battlefieldPhase,
      );
      if (phaseFiltered.length > 0) {
        tracks = phaseFiltered;
      }
      // If no tracks match the phase, use all tracks as fallback
    }

    if (tracks.length === 0) return;

    this.trackOrder = shuffle([...tracks]);
    this.trackIndex = 0;
    this.playTrack();
  }

  /** Start music with a fade-in from silence. */
  fadeInMusic(duration = 1.5): void {
    if (this.outputBlocked() || !this.ctx || !this.musicGain) return;

    const prefs = usePreferencesStore.getState();
    const targetVolume = this.computeEffectiveMusicGain(prefs);

    // Start from silence
    const now = this.ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(0, now);
    this.musicGain.gain.linearRampToValueAtTime(targetVolume, now + duration);

    this.startMusic();
  }

  /** Stop music with optional fade-out. */
  stopMusic(fadeOut = 2.0): void {
    this.musicWanted = false;
    if (!this.ctx || !this.musicGain || !this.currentAudio) return;

    const audio = this.currentAudio;
    this.currentAudio = null;

    if (fadeOut <= 0 || this.outputBlocked() || audio instanceof BufferedMusic) {
      // Immediate stop — no deferred pause that can race with new playback
      this.releaseMusic(audio);
    } else {
      const now = this.ctx.currentTime;
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setValueAtTime(this.musicGain.gain.value, now);
      this.musicGain.gain.linearRampToValueAtTime(0, now + fadeOut);

      this.fadingAudio.add(audio);
      this.scheduleMusic(() => {
        this.releaseMusic(audio);
        this.fadingAudio.delete(audio);
      }, fadeOut * 1000);
    }
  }

  /**
   * Resume audio playback after a user gesture (e.g. unmute button click).
   * Warms up the AudioContext if needed, resumes it if suspended,
   * and ensures music is playing for the current context.
   *
   * Returns early while disabled rather than relying on its callees' guards:
   * `resume()` below acts on `ctx` directly, and the boot deadline can latch
   * with that context still live, so a gesture handler would otherwise walk
   * straight back into the media path boot just declared dead.
   */
  ensurePlayback(): void {
    if (this.disabled || this.outputBlocked()) return;
    this.resumeOnGesture();
    void this.preloadSfx();

    if (!this.currentAudio) {
      this.setContext(this.activeContext, true);
    }
  }

  /** Open/resume the context synchronously in the trusted gesture handler.
   * No await (including manifest/cache lookups) may precede the unlock.
   * A blocked context remains retryable on the next explicit gesture.
   */
  resumeOnGesture(): void {
    if (this.disabled || this.outputBlocked()) return;
    this.warmUp();
    this.resumeContext();
    if (this.needsForegroundRecovery) this.resumeForegroundMusic();
  }

  /** Read current preferences and update gain node values. */
  updateVolumes(): void {
    if (!this.sfxGain || !this.musicGain || !this.ctx) return;

    const now = this.ctx.currentTime;

    this.sfxGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.cancelScheduledValues(now);
    this.applySavedGains();
    // Explicit automation, not just .value: a previously scheduled ramp can
    // otherwise override the hidden-page silence on some audio clocks.
    this.sfxGain.gain.setValueAtTime(this.sfxGain.gain.value, now);
    this.musicGain.gain.setValueAtTime(this.musicGain.gain.value, now);
    if (this.usesBufferedTheme() || this.currentAudio instanceof BufferedMusic) {
      const prefs = usePreferencesStore.getState();
      const silent = this.computeEffectiveMusicGain(prefs) <= 0;
      const wasSilent = this.mobileMusicSilent;
      this.mobileMusicSilent = silent;
      if (silent) {
        this.currentAudio?.pause();
        this.stopStinger();
        this.cancelMusicTimers();
        this.needsForegroundRecovery = true;
      } else if (wasSilent && !this.outputBlocked() && !this.disabled) {
        this.resumeContext();
        this.resumeForegroundMusic();
      }
      if (this.computeEffectiveSfxGain(prefs) <= 0) this.stopTransientSfx();
    }
  }

  /** Stop music, close AudioContext. */
  dispose(): void {
    this.generation++;
    this.lifecycleGeneration++;
    this.crossfadeInProgress = false;
    this.musicWanted = false;
    this.needsForegroundRecovery = this.outputBlocked();
    this.cancelMusicTimers();
    this.stopTransientSfx();
    this.stopStinger();
    if (this.currentAudio) {
      this.releaseMusic(this.currentAudio);
      this.currentAudio = null;
    }
    if (this.ctx) {
      this.ctx.close();
      this.ctx = null;
    }
    this.sfxGain = null;
    this.musicGain = null;
    this.sfxBuffers.clear();
    this.isWarmedUp = false;
  }

  /**
   * Tear down and fully rebuild the AudioContext, reload the theme,
   * and restart playback. Use this to recover from iOS/iPadOS audio
   * suspension where resume() alone doesn't work.
   */
  async restart(): Promise<void> {
    const context = this.activeContext;
    const phase = this.battlefieldPhase;
    this.dispose();
    this.resumeOnGesture();
    try {
      const prefs = usePreferencesStore.getState();
      const manifest = await findManifest(
        prefs.audioThemeId,
        prefs.customThemeUrls,
      );
      await this.loadTheme(manifest);
    } catch {
      await this.loadTheme(PLANESWALKER_THEME);
    }
    this.activeContext = context;
    this.battlefieldPhase = phase;
    this.setContext(context, true);
  }

  /** Return a human-readable diagnostic string for the debug panel. */
  diagnostics(): string {
    const ctxState = this.disabled ? "disabled" : (this.ctx?.state ?? "none");
    const playing = this.currentAudio ? !this.currentAudio.paused : false;
    return `ctx=${ctxState} music=${playing ? "playing" : "stopped"} context=${this.activeContext}`;
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private visiblePage(): boolean {
    return !this.pageAway && !this.frozen &&
      (typeof document === "undefined" || !document.hidden);
  }

  private outputBlocked(): boolean {
    return this.backgrounded || !this.visiblePage();
  }

  /** Installed only after the native device safety verdict, once per app. */
  private installLifecycle(): void {
    if (this.lifecycleInstalled || typeof document === "undefined") return;
    this.lifecycleInstalled = true;
    document.addEventListener("visibilitychange", this.syncLifecycle);
    document.addEventListener("freeze", () => { this.frozen = true; this.syncLifecycle(); });
    document.addEventListener("resume", () => { this.frozen = false; this.syncLifecycle(); });
    window.addEventListener("pagehide", () => { this.pageAway = true; this.syncLifecycle(); });
    window.addEventListener("pageshow", () => { this.pageAway = false; this.frozen = false; this.syncLifecycle(); });
    // If Chromium's autoplay policy denies an automatic foreground resume,
    // the next genuine interaction can unlock it synchronously, without
    // reloading the whole audio theme or altering preferences.
    const gesture = (event: Event) => {
      if (event.isTrusted && !this.outputBlocked() &&
          this.needsForegroundRecovery) this.resumeOnGesture();
    };
    for (const name of ["pointerdown", "pointerup", "touchstart", "touchend", "click", "keydown"]) {
      document.addEventListener(name, gesture, true);
    }
    this.syncLifecycle();
  }

  private syncLifecycle = (): void => {
    const hidden = !this.visiblePage();
    if (hidden === this.backgrounded) return;
    this.backgrounded = hidden;
    this.lifecycleGeneration++;
    this.needsForegroundRecovery = true;
    if (hidden) {
      // Immediate media-element pause, including any detached fade-out.
      // Stop (don't merely suspend) scheduled SFX and synthesized notes so
      // their tails cannot resume in a burst on the next foreground frame.
      this.currentAudio?.pause();
      this.stopStinger();
      this.cancelMusicTimers();
      this.crossfadeInProgress = false;
      this.stopTransientSfx();
      this.updateVolumes();
      const ctx = this.ctx;
      if (!this.disabled && ctx && ctx.state !== "closed" && typeof ctx.suspend === "function") {
        void ctx.suspend().then(() => {
          // A quick app switch can return before the suspend promise settles.
          if (this.ctx === ctx && !this.outputBlocked() && !this.disabled) this.resumeContext();
        }).catch(() => {});
      }
      return;
    }
    this.updateVolumes();
    this.resumeContext();
    this.resumeForegroundMusic();
  };

  private resumeContext(): void {
    const ctx = this.ctx;
    if (this.disabled || this.outputBlocked() || !ctx || ctx.state === "closed") return;
    const prefs = usePreferencesStore.getState();
    if (this.computeEffectiveMusicGain(prefs) <= 0 && this.computeEffectiveSfxGain(prefs) <= 0) return;
    if (ctx.state !== "running") {
      const life = this.lifecycleGeneration;
      void ctx.resume().then(() => {
        if (this.ctx !== ctx || this.outputBlocked() || this.lifecycleGeneration !== life) return;
        if (ctx.state === "running" && (!this.musicWanted || this.computeEffectiveMusicGain(usePreferencesStore.getState()) <= 0)) {
          this.needsForegroundRecovery = false;
        }
      }).catch(() => {});
    } else if (!this.musicWanted || this.computeEffectiveMusicGain(prefs) <= 0) {
      this.needsForegroundRecovery = false;
    }
  }

  private resumeForegroundMusic(): void {
    if (this.disabled || this.outputBlocked() || !this.ctx || !this.musicWanted ||
        this.computeEffectiveMusicGain(usePreferencesStore.getState()) <= 0) return;
    if (this.currentAudio && !this.currentAudio.ended) {
      this.tryPlayMusic(this.currentAudio, this.generation);
    } else {
      this.currentAudio = null;
      this.startMusic();
    }
  }

  private tryPlayMusic(audio: MusicPlayback, gen: number): void {
    const life = this.lifecycleGeneration;
    const ctx = this.ctx;
    const allowed = () => !this.disabled && !this.outputBlocked() &&
      this.lifecycleGeneration === life && this.generation === gen &&
      this.currentAudio === audio && this.ctx === ctx &&
      this.computeEffectiveMusicGain(usePreferencesStore.getState()) > 0;
    if (!allowed()) return;
    audio.play().then(() => {
      // A play promise may finish after pagehide, even after pause().
      if (this.outputBlocked() || this.currentAudio !== audio || this.disabled ||
          this.computeEffectiveMusicGain(usePreferencesStore.getState()) <= 0) audio.pause();
      else if (allowed() && ctx?.state === "running") this.needsForegroundRecovery = false;
    }).catch((error) => {
      if (!allowed()) return;
      if (audio instanceof BufferedMusic && error instanceof DOMException && error.name === "QuotaExceededError") {
        // Never fall back to an HTML player (which brings back the phone
        // notification), and do not repeatedly decode an over-budget track.
        console.warn("[Music] Track skipped on Android:", error.message);
        this.stopMusic(0);
        return;
      }
      // Keep the track positioned for a real gesture; don't enqueue a retry
      // across a visibility change. The ordinary foreground autoplay retry
      // remains possible while this exact request is still current.
      this.needsForegroundRecovery = true;
      if (ctx?.state === "suspended") {
        void ctx.resume().then(() => {
          if (!allowed()) return;
          void audio.play().then(() => {
            if (this.outputBlocked() || this.currentAudio !== audio || this.disabled ||
                this.computeEffectiveMusicGain(usePreferencesStore.getState()) <= 0) audio.pause();
            else if (allowed() && ctx.state === "running") this.needsForegroundRecovery = false;
          }).catch(() => {});
        }).catch(() => {});
      }
    });
  }

  private scheduleMusic(callback: () => void, delayMs: number): void {
    const life = this.lifecycleGeneration;
    const timer = setTimeout(() => {
      this.musicTimers.delete(timer);
      if (this.outputBlocked() || this.lifecycleGeneration !== life) return;
      callback();
    }, delayMs);
    this.musicTimers.add(timer);
  }

  private cancelMusicTimers(): void {
    for (const timer of this.musicTimers) clearTimeout(timer);
    this.musicTimers.clear();
    for (const audio of this.fadingAudio) this.releaseMusic(audio);
    this.fadingAudio.clear();
  }

  private trackSfx(source: AudioScheduledSourceNode, envelope?: GainNode): void {
    const cleanup = () => {
      if (!this.activeSfx.delete(source)) return;
      try { source.disconnect(); } catch { /* audio best effort */ }
      try { envelope?.disconnect(); } catch { /* audio best effort */ }
    };
    this.activeSfx.set(source, cleanup);
    source.onended = cleanup;
  }

  private stopTransientSfx(): void {
    for (const [source, cleanup] of this.activeSfx) {
      try { source.stop(); } catch { /* it may have already ended */ }
      cleanup();
    }
  }

  private stopStinger(): void {
    if (this.stingerAudio) {
      this.releaseMusic(this.stingerAudio);
      this.stingerAudio = null;
    }
  }

  /**
   * Map a GameEvent to an SFX key. Splits LifeChanged into LifeGained/LifeLost
   * so the theme can assign distinct sounds for healing vs damage.
   */
  private resolveSfxKey(event: { type: string; data?: unknown }): string {
    if (event.type === "GroupedDamageFlurry") return "DamageDealt";
    if (event.type === "LifeChanged") {
      const data = event.data as { amount: number } | undefined;
      if (data && data.amount > 0) return "LifeGained";
      return "LifeLost";
    }
    return event.type;
  }

  /** Decode one file into the buffer map. Failures are logged, not thrown —
   *  `sfxAvailability()` reads the map to find out what survived.
   *
   *  Bytes are in flight across two awaits, so the entry guard is stale twice
   *  over: `disable()` can latch, `dispose()`/`restart()` can swap the context,
   *  and `loadTheme()` can clear the buffer map for a different theme, all
   *  while this load is waiting. The context and theme are captured up front
   *  and rechecked before opening the decode and again before committing, so a
   *  slow fetch cannot reopen a pipeline boot declared unusable, decode against
   *  a replaced context, or repopulate a map that was cleared for another
   *  theme.
   *
   *  Deliberately NOT gated on `generation`: that tracks music-rotation
   *  identity and is bumped by `setContext`/`playStinger`/`setBattlefieldPhase`,
   *  so gating SFX on it would throw away good buffers every time the player
   *  moves between menu and battlefield. `loadTheme()` conversely may not bump
   *  it at all, so it does not even capture the invalidation that matters here.
   */
  private async loadBuffer(url: string, eventTypes: string[]): Promise<void> {
    const ctx = this.ctx;
    const theme = this.activeTheme;
    if (this.disabled || !ctx) return;
    /** Whether this load still belongs to the audio stack it started on. */
    const stillCurrent = () =>
      !this.disabled && this.ctx === ctx && this.activeTheme === theme;
    try {
      const isLocal = url.startsWith("/");
      let arrayBuffer: ArrayBuffer;

      if (isLocal) {
        const response = await fetch(url);
        arrayBuffer = await response.arrayBuffer();
      } else {
        // External URL — use cache
        const filename = url.split("/").pop() ?? url;
        arrayBuffer = await fetchWithCache(
          url,
          this.activeTheme.manifest.id,
          "sfx",
          filename,
        );
      }

      if (!stillCurrent()) return;
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      // The decode is itself a wait, so recheck before publishing the buffer.
      if (!stillCurrent()) return;
      // Key by every eventType that maps to this URL
      for (const et of eventTypes) {
        this.sfxBuffers.set(et, audioBuffer);
      }
      // An actual playable buffer is the authority for recovery. Clear the
      // browser-only failure status as soon as one succeeds, even if a
      // sibling decode hangs. Never clear a native system failure here.
      const health = useAudioHealthStore.getState();
      if (health.unavailable === "web-media-unavailable") {
        health.setUnavailable(null);
      }
      console.debug(`[SFX] Loaded ${url} → [${eventTypes.join(", ")}]`);
    } catch (err) {
      console.warn(`[SFX] Failed to load: ${url}`, err);
    }
  }

  /** Only the known, packaged built-in soundtrack has a measured memory
   * budget. Custom manifests retain their existing streaming playback (and
   * browser notification behavior), regardless of track length or encoding. */
  private usesBufferedTheme(): boolean {
    return usesBufferedMobileMusic() && this.activeTheme.manifest === PLANESWALKER_THEME;
  }

  /** Desktop/Tauri/iOS and custom music keep their existing media pipeline.
   * Android's built-in theme uses Web Audio without a seekable element. */
  private createMusicPlayback(url: string, allowed: () => boolean): MusicPlayback {
    const ctx = this.ctx!;
    const gain = this.musicGain!;
    if (this.usesBufferedTheme()) {
      // The reviewed built-in tracks are all known packaged files. Never
      // buffer an arbitrary custom or external track, and never fall back
      // to an HTML player for the built-in Android soundtrack.
      const name = url.split("/").pop();
      const known = Object.values(PLANESWALKER_THEME.music).some((tracks) =>
        tracks?.some((track) => track.url === name));
      const musicUrl = known ? `${import.meta.env.BASE_URL}audio/music/${name}` : "";
      return new BufferedMusic(ctx, gain, musicUrl, () => known && allowed());
    }
    const audio = new Audio(url);
    audio.crossOrigin = "anonymous";
    const source = ctx.createMediaElementSource(audio);
    source.connect(gain);
    return audio;
  }

  private releaseMusic(audio: MusicPlayback): void {
    if (audio instanceof BufferedMusic) audio.dispose();
    else {
      audio.pause();
      // Retiring a prior custom media element when switching into the
      // built-in Android theme also removes its source/timeline. The active
      // custom theme itself retains its established streaming behavior.
      if (this.usesBufferedTheme() && audio instanceof HTMLMediaElement) {
        audio.removeAttribute("src");
        audio.load();
      }
    }
  }

  private playTrack(): void {
    if (this.disabled || this.outputBlocked() || !this.ctx || !this.musicGain ||
        this.computeEffectiveMusicGain(usePreferencesStore.getState()) <= 0) return;

    const track = this.trackOrder[this.trackIndex];
    if (!track) return;

    // Capture generation so a stale fetch/decode cannot start after a route,
    // theme, mute, or context replacement. The browser voice checks this
    // independently across each asynchronous boundary.
    const gen = this.generation;
    const ctx = this.ctx;
    const allowed = () => !this.disabled && !this.outputBlocked() &&
      this.generation === gen && this.ctx === ctx && this.currentAudio === audio &&
      this.computeEffectiveMusicGain(usePreferencesStore.getState()) > 0;
    if (this.currentAudio instanceof BufferedMusic) this.releaseMusic(this.currentAudio);
    const audio: MusicPlayback = this.createMusicPlayback(track.url, allowed);
    this.currentAudio = audio;
    audio.addEventListener("ended", () => {
      if (this.disabled || this.outputBlocked() || this.generation !== gen || this.currentAudio !== audio) return;
      this.crossfadeTo(this.nextTrackIndex());
    });

    this.tryPlayMusic(audio, gen);
  }

  private crossfadeTo(nextIndex: number, duration = 2.5): void {
    if (this.disabled || this.outputBlocked() || !this.ctx || !this.musicGain) return;

    if (this.currentAudio instanceof BufferedMusic) {
      if (this.currentAudio) this.releaseMusic(this.currentAudio);
      this.currentAudio = null;
      this.trackIndex = nextIndex;
      this.resetMusicGain();
      this.playTrack();
      return;
    }

    this.crossfadeInProgress = true;

    const now = this.ctx.currentTime;
    const prefs = usePreferencesStore.getState();
    const targetVolume = this.computeEffectiveMusicGain(prefs);

    // Fade out current
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(this.musicGain.gain.value, now);
    this.musicGain.gain.linearRampToValueAtTime(0, now + duration);

    const oldAudio = this.currentAudio;
    const gen = this.generation;

    this.scheduleMusic(() => {
      oldAudio?.pause();
      this.crossfadeInProgress = false;

      // Bail if a context change occurred during the crossfade
      if (this.generation !== gen) return;

      this.trackIndex = nextIndex;
      this.playTrack();

      // Fade in new
      if (this.musicGain && this.ctx) {
        const fadeInNow = this.ctx.currentTime;
        this.musicGain.gain.cancelScheduledValues(fadeInNow);
        this.musicGain.gain.setValueAtTime(0, fadeInNow);
        this.musicGain.gain.linearRampToValueAtTime(
          targetVolume,
          fadeInNow + duration,
        );
      }
    }, duration * 1000);
  }

  private nextTrackIndex(): number {
    const next = this.trackIndex + 1;
    if (next >= this.trackOrder.length) {
      // Re-shuffle from current context tracks
      const tracks = this.activeTheme.musicByContext[this.activeContext];
      if (this.activeContext === "battlefield") {
        const phaseFiltered = tracks.filter(
          (t) => t.phase === "any" || t.phase === this.battlefieldPhase,
        );
        this.trackOrder = shuffle(
          phaseFiltered.length > 0 ? [...phaseFiltered] : [...tracks],
        );
      } else {
        this.trackOrder = shuffle([...tracks]);
      }
      return 0;
    }
    return next;
  }

  private computeEffectiveSfxGain(
    prefs: ReturnType<typeof usePreferencesStore.getState>,
  ): number {
    if (prefs.masterMuted || prefs.sfxMuted) return 0;
    return (prefs.masterVolume / 100) * (prefs.sfxVolume / 100);
  }

  private computeEffectiveMusicGain(
    prefs: ReturnType<typeof usePreferencesStore.getState>,
  ): number {
    if (prefs.masterMuted || prefs.musicMuted) return 0;
    return (prefs.masterVolume / 100) * (prefs.musicVolume / 100);
  }

  /** Cancel any in-flight gain automation and restore music gain to target volume. */
  private resetMusicGain(): void {
    if (!this.musicGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    const prefs = usePreferencesStore.getState();
    this.musicGain.gain.setValueAtTime(
      this.outputBlocked() ? 0 : this.computeEffectiveMusicGain(prefs),
      now,
    );
  }

  private applySavedGains(): void {
    if (!this.sfxGain || !this.musicGain) return;
    const prefs = usePreferencesStore.getState();
    this.sfxGain.gain.value = this.outputBlocked() ? 0 : this.computeEffectiveSfxGain(prefs);
    this.musicGain.gain.value = this.outputBlocked() ? 0 : this.computeEffectiveMusicGain(prefs);
  }
}

export const audioManager = new AudioManager();

/**
 * Attach one-shot interaction listeners to warm up AudioContext (iOS/iPadOS)
 * and load the user's selected audio theme.
 */
export function initAudioOnInteraction(): void {
  const handler = async () => {
    // Remove listeners immediately to prevent double-fire (safe in StrictMode)
    document.removeEventListener("click", handler);
    document.removeEventListener("touchstart", handler);
    document.removeEventListener("keydown", handler);

    audioManager.resumeOnGesture();
    try {
      const prefs = usePreferencesStore.getState();
      const manifest = await findManifest(
        prefs.audioThemeId,
        prefs.customThemeUrls,
      );
      await audioManager.loadTheme(manifest);
    } catch (err) {
      console.warn("Failed to load audio theme, falling back to Planeswalker:", err);
      await audioManager.loadTheme(PLANESWALKER_THEME);
    }
    // useAudioContext may have already fired before warmUp completed,
    // so re-apply the current context to start music playback.
    audioManager.ensurePlayback();
  };
  document.addEventListener("click", handler);
  document.addEventListener("touchstart", handler);
  document.addEventListener("keydown", handler);
}

// Subscribe to preferences changes for real-time volume updates
usePreferencesStore.subscribe(() => audioManager.updateVolumes());
