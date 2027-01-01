import { usePreferencesStore } from "../stores/preferencesStore";
import { isTauri } from "./platform";

// Shared across the menu and game controls: navigation can replace a button
// before the browser's native window transition has settled.
let browserTransition = false;

export async function setBrowserFullscreen(enter: boolean): Promise<void> {
  if (browserTransition || !document.documentElement || document.hidden) return;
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
  }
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
