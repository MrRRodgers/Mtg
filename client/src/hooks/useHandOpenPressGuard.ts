import { useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent } from "react";

const OPEN_CONTROL = "[data-hand-open-control]";
const HAND_CARD = "[data-hand-card], [data-card-hover], [data-companion-fan-card], [data-zone-fan-card]";

type Press = { pointerId: number; opener: Element | null; dismissedWindow: boolean; ended: boolean; cancelled: boolean };

// A backdrop or compact preview can disappear on pointerdown, before the
// browser dispatches that contact's compatibility click on the exposed hand.
// Record the original press in window capture (before any document outside-
// dismissal handler), not from the click's potentially retargeted element.
export function useHandOpenPressGuard(enabled: boolean) {
  const press = useRef<Press | null>(null);
  useEffect(() => {
    if (!enabled) { press.current = null; return; }

    const down = (event: PointerEvent) => {
      if (event.pointerType !== "touch" && event.pointerType !== "pen") {
        // Mouse and keyboard remain independent input paths.
        press.current = null;
        return;
      }
      if (!event.isPrimary) return;
      const target = event.target instanceof Element ? event.target : null;
      const opener = target?.closest(OPEN_CONTROL) ?? null;
      // A compact, click-through preview (or popover) can be dismissed by a
      // press that actually starts on the hand's empty padding. That press
      // belongs to the dismissal, not the drawer. A direct card/badge press is
      // still intentional and follows the normal hand/drag rules.
      const blankHand = opener?.hasAttribute("data-player-hand")
        && !target?.closest(HAND_CARD);
      const dismissedWindow = Boolean(blankHand && Array.from(document.querySelectorAll<HTMLElement>(
        '[data-card-preview], [role="dialog"][aria-modal="true"], [role="menu"]',
      )).some(el => !el.closest('[inert], [aria-hidden="true"]')
        && getComputedStyle(el).visibility !== "hidden"
        && getComputedStyle(el).display !== "none"));
      press.current = { pointerId: event.pointerId, opener, dismissedWindow, ended: false, cancelled: false };
    };
    const up = (event: PointerEvent) => {
      if (press.current?.pointerId === event.pointerId) press.current.ended = true;
    };
    const cancel = (event: PointerEvent) => {
      if (press.current?.pointerId === event.pointerId) press.current.cancelled = true;
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      press.current = null;
    };
  }, [enabled]);

  return useCallback((event: ReactMouseEvent): boolean => {
    const current = press.current;
    // Keyboard/assistive activation does not have a pointer gesture. Native
    // touch clicks normally have detail=1; a PointerEvent can also identify
    // touch explicitly even if the platform reports detail=0.
    const pointerType = (event.nativeEvent as PointerEvent).pointerType;
    if (!enabled || !current || (event.detail === 0 && pointerType !== "touch" && pointerType !== "pen")) return true;
    const allowed = current.ended && !current.cancelled && !current.dismissedWindow
      && current.opener != null && current.opener === event.currentTarget.closest(OPEN_CONTROL);
    if (!allowed) {
      // A card handler may bubble to the fan's container. Neither may open
      // from this same outside/dismissal/cancelled contact.
      event.stopPropagation();
      event.preventDefault();
    }
    return allowed;
  }, [enabled]);
}
