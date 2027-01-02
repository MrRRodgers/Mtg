import { usePreferencesStore } from "../stores/preferencesStore";
import { isTauri } from "./platform";

// Shared across the menu and game controls: navigation can replace a button
// before the browser's native window transition has settled.
let browserTransition = false;
let lifecycleTransitionSettled: (() => void) | undefined;

async function transitionFullscreen(enter: boolean, allowHiddenExit = false): Promise<void> {
  if (browserTransition || !document.documentElement || (document.hidden && (enter || !allowHiddenExit))) return;
  if (enter === !!document.fullscreenElement) return;
  if (enter && (document.fullscreenEnabled === false ||
      typeof document.documentElement.requestFullscreen !== "function")) return;
  if (!enter && typeof document.exitFullscreen !== "function") return;
  browserTransition = true;
  try {
    // Do not await anything before this call: the click is the activation.
    if (enter) await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  } finally {
    browserTransition = false;
    if (enter) lifecycleTransitionSettled?.();
  }
}

export function setBrowserFullscreen(enter: boolean): Promise<void> {
  return transitionFullscreen(enter);
}

/** Android Chrome can return from an app switch with a stale fullscreen
 * compositor surface. Release our document-root fullscreen before suspension,
 * and retry on foreground if Chrome refused the hidden-page exit. This is a
 * best-effort mitigation, not a reload or a game-state change. Only a later
 * explicit gesture can enter fullscreen again. */
export function installAndroidFullscreenLifecycle(): () => void {
  if (isTauri() || !/Android/i.test(navigator.userAgent)) return () => {};
  let away = false;
  let foregroundRetry = false;
  let exitInFlight = false;
  let installed = true;
  const isOurFullscreen = () => document.fullscreenElement === document.documentElement;
  function exitIfNeeded() {
    if (!installed || exitInFlight || browserTransition || !isOurFullscreen()) return;
    exitInFlight = true;
    void transitionFullscreen(false, true)
      .catch(() => { /* Chrome can deny a fullscreen exit while suspended. */ })
      .finally(() => {
        exitInFlight = false;
        // Foreground may arrive while the hidden-page exit is still settling.
        if (!away && foregroundRetry) {
          foregroundRetry = false;
          exitIfNeeded();
        }
      });
  }
  function onAway() {
    if (away) return;
    away = true;
    foregroundRetry = isOurFullscreen() || browserTransition;
    exitIfNeeded();
  }
  function onReturn() {
    if (document.hidden || !away) return;
    away = false;
    if (!exitInFlight && !browserTransition && foregroundRetry) {
      foregroundRetry = false;
      exitIfNeeded();
    }
  }
  const visibility = () => document.hidden ? onAway() : onReturn();
  const changed = () => {
    if (away) {
      if (isOurFullscreen()) { foregroundRetry = true; exitIfNeeded(); }
    } else if (foregroundRetry && !document.hidden && !browserTransition && !exitInFlight) {
      foregroundRetry = false;
      exitIfNeeded();
    }
  };
  lifecycleTransitionSettled = changed;
  document.addEventListener("visibilitychange", visibility);
  document.addEventListener("freeze", onAway);
  document.addEventListener("resume", onReturn);
  document.addEventListener("fullscreenchange", changed);
  window.addEventListener("pagehide", onAway);
  window.addEventListener("pageshow", onReturn);
  return () => {
    installed = false;
    if (lifecycleTransitionSettled === changed) lifecycleTransitionSettled = undefined;
    document.removeEventListener("visibilitychange", visibility);
    document.removeEventListener("freeze", onAway);
    document.removeEventListener("resume", onReturn);
    document.removeEventListener("fullscreenchange", changed);
    window.removeEventListener("pagehide", onAway);
    window.removeEventListener("pageshow", onReturn);
  };
}

/** Best effort only; must be called directly in a user-initiated start/resume
 * handler. Never call on mount, reload, focus, fullscreenchange, or phase change. */
export function requestMatchFullscreen(): void {
  if (!usePreferencesStore.getState().autoMatchFullscreen || isTauri()) return;
  void setBrowserFullscreen(true).catch(() => {
    // Browser may refuse fullscreen. Starting/resuming the game must not depend
    // on the window transition, and no retry should force it after manual exit.
  });
}
