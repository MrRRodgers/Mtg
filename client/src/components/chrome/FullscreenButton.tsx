import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { isDesktopTauri, isTauri } from "../../services/platform";
import { setBrowserFullscreen } from "../../services/matchFullscreen";

function EnterFullscreenIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className ?? "w-5 h-5"}>
      <path d="M3.75 3A.75.75 0 0 0 3 3.75v2.5a.75.75 0 0 0 1.5 0V4.5h1.75a.75.75 0 0 0 0-1.5h-2.5ZM13.75 3a.75.75 0 0 0 0 1.5h1.75v1.75a.75.75 0 0 0 1.5 0v-2.5a.75.75 0 0 0-.75-.75h-2.5ZM3 13.75a.75.75 0 0 1 1.5 0v1.75h1.75a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75v-2.5ZM16.5 13.75a.75.75 0 0 0-1.5 0v1.75h-1.75a.75.75 0 0 0 0 1.5h2.5a.75.75 0 0 0 .75-.75v-2.5Z" />
    </svg>
  );
}

function ExitFullscreenIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className ?? "w-5 h-5"}>
      <path d="M3.28 2.22a.75.75 0 0 0-1.06 1.06L5.44 6.5H3.75a.75.75 0 0 0 0 1.5h3.5a.75.75 0 0 0 .75-.75v-3.5a.75.75 0 0 0-1.5 0v1.69L3.28 2.22ZM16.72 2.22a.75.75 0 0 1 1.06 1.06L14.56 6.5h1.69a.75.75 0 0 1 0 1.5h-3.5a.75.75 0 0 1-.75-.75v-3.5a.75.75 0 0 1 1.5 0v1.69l3.22-3.22ZM3.28 17.78a.75.75 0 0 1-1.06-1.06L5.44 13.5H3.75a.75.75 0 0 1 0-1.5h3.5a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-1.69l-3.22 3.22ZM16.72 17.78a.75.75 0 0 0 1.06-1.06L14.56 13.5h1.69a.75.75 0 0 0 0-1.5h-3.5a.75.75 0 0 0-.75.75v3.5a.75.75 0 0 0 1.5 0v-1.69l3.22 3.22Z" />
    </svg>
  );
}

interface FullscreenButtonProps {
  variant: "chrome" | "game" | "targeting";
}

export function FullscreenButton({ variant }: FullscreenButtonProps) {
  const { t } = useTranslation();
  const [isFullscreen, setIsFullscreen] = useState(!!document.fullscreenElement);
  const [pending, setPending] = useState(false);
  const transition = useRef(false);
  const desktopTauri = isDesktopTauri();
  const unknownOrMobileTauri = isTauri() && !desktopTauri;

  useEffect(() => {
    if (desktopTauri) {
      let active = true;
      let unlisten: (() => void) | undefined;

      void (async () => {
        try {
          const { getCurrentWindow } = await import("@tauri-apps/api/window");
          const appWindow = getCurrentWindow();
          const syncFullscreen = async () => {
            try {
              const fullscreen = await appWindow.isFullscreen();
              if (active) setIsFullscreen(fullscreen);
            } catch (error) {
              console.warn("[phase.rs] Could not synchronize Tauri fullscreen state.", error);
            }
          };

          await syncFullscreen();
          const removeResizeListener = await appWindow.onResized(() => {
            void syncFullscreen();
          });
          if (active) {
            unlisten = removeResizeListener;
          } else {
            removeResizeListener();
          }
        } catch (error) {
          console.warn("[phase.rs] Could not synchronize Tauri fullscreen state.", error);
        }
      })();

      return () => {
        active = false;
        unlisten?.();
      };
    }

    if (unknownOrMobileTauri) return;

    function onChange() {
      setIsFullscreen(!!document.fullscreenElement);
    }
    // Android may leave fullscreen through the system Back button, or
    // resume a page after Chrome hid its window. Re-read browser truth rather
    // than retaining an icon/state from the previous viewport.
    const onVisible = () => { if (!document.hidden) onChange(); };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onChange);
    };
  }, [desktopTauri, unknownOrMobileTauri]);

  const toggle = useCallback(async () => {
    // Don't overlap requestFullscreen/exitFullscreen while Android is still
    // changing the native window surface. A second tap must not issue a
    // contradictory transition before Chrome settles the first.
    if (transition.current) return;
    transition.current = true;
    setPending(true);
    try {
      if (desktopTauri) {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const appWindow = getCurrentWindow();
        const nextFullscreen = !(await appWindow.isFullscreen());
        await appWindow.setFullscreen(nextFullscreen);
        setIsFullscreen(nextFullscreen);
        return;
      }

      if (unknownOrMobileTauri) return;

      await setBrowserFullscreen(!document.fullscreenElement);
    } catch (error) {
      console.warn("[phase.rs] Could not toggle fullscreen.", error);
    } finally {
      if (!desktopTauri && !unknownOrMobileTauri) setIsFullscreen(!!document.fullscreenElement);
      transition.current = false;
      setPending(false);
    }
  }, [desktopTauri, unknownOrMobileTauri]);

  const Icon = isFullscreen ? ExitFullscreenIcon : EnterFullscreenIcon;
  const label = isFullscreen ? t("fullscreen.exit") : t("fullscreen.enter");

  if (unknownOrMobileTauri) return null;

  if (variant === "targeting") {
    // The nonmodal targeting banner shares the painted board surface. Give
    // fullscreen a real 44px button inside the banner, not a tap-through
    // overlay or a hit test that could select the card beneath the control.
    if (desktopTauri || typeof document.documentElement.requestFullscreen !== "function"
      || document.fullscreenEnabled === false) return null;
    return (
      <button
        type="button"
        data-targeting-fullscreen=""
        onPointerDown={(event) => event.stopPropagation()}
        onPointerUp={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          void toggle();
        }}
        disabled={pending}
        className="pointer-events-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-white/20 bg-gray-900 text-gray-200 touch-manipulation hover:bg-gray-800"
        aria-label={label}
        title={label}
      >
        <Icon className="h-5 w-5" />
      </button>
    );
  }

  if (variant === "game") {
    return (
      <button
        onClick={() => void toggle()}
        disabled={pending}
        className="flex h-7 w-7 items-center justify-center rounded-md bg-white/6 text-gray-400 transition-colors hover:bg-white/10 hover:text-gray-200"
        aria-label={label}
        title={label}
      >
        <Icon className="h-4 w-4" />
      </button>
    );
  }

  return (
    <button
      onClick={() => void toggle()}
      disabled={pending}
      className="flex min-h-9 min-w-9 items-center justify-center rounded-[12px] border border-white/12 bg-black/18 text-white/46 backdrop-blur-sm transition-colors hover:text-white/72"
      aria-label={label}
      title={label}
    >
      <Icon />
    </button>
  );
}
