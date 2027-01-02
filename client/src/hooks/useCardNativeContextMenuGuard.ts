import { useEffect } from "react";

const cardSurfaceSelector = [
  "[data-card-native-surface]", "[data-card-preview]", "[data-preview-face]",
  "[data-card-hover]", "[data-permanent-card]", "[data-hand-card]",
  "[data-drawer-card]", "[data-zone-fan-card]", "[data-stack-entry]", "[data-marker-list]",
].join(",");
const nativeControlSelector = [
  "a[href]", "[role='link']", "input", "textarea", "select", "[role='textbox']",
  "[contenteditable]:not([contenteditable='false'])", ".select-text",
  "[data-card-preview-actions]", "[data-keeps-card-preview]",
].join(",");

type ContextEvent = MouseEvent & {
  pointerType?: string;
  sourceCapabilities?: { firesTouchEvents?: boolean } | null;
};

/** A card face inside a choice button is still a card. An explicit control
 * nested in a card/preview (Report, Flip, activate, a form, or a link) is not. */
function isCardContent(target: EventTarget | null): boolean {
  if (!(target instanceof Element) || target.closest(nativeControlSelector)) return false;
  const card = target.closest(cardSurfaceSelector);
  if (!card) return false;
  const button = target.closest("button, [role='button'], [role='menuitem']");
  return !button || button === card || !card.contains(button);
}

/** Game-lifetime capture also covers the full preview sibling and body portals
 * that are outside the board-column's React contextmenu bubbling boundary.
 * Only cancel a native touch/pen context menu on genuine card content. Do not
 * change pointerdown/up, click, visibility, or any game interaction. */
export function installCardNativeContextMenuGuard(doc: Document): () => void {
  const view = doc.defaultView;
  if (!view) return () => {};
  let lastPress: { type: string; at: number } | null = null;
  const notePress = (event: PointerEvent) => {
    if (event.pointerType) lastPress = { type: event.pointerType, at: view.performance.now() };
  };
  const touchOrPen = (event: ContextEvent) => {
    if (event.pointerType === "touch" || event.pointerType === "pen" || event.sourceCapabilities?.firesTouchEvents === true) return true;
    // A physical mouse remains a mouse even on a phone/tablet or hybrid
    // laptop. Legacy MouseEvents sometimes omit source capabilities; the
    // preceding pointer press disambiguates those from a genuine touch hold.
    if (event.pointerType === "mouse" || event.sourceCapabilities?.firesTouchEvents === false) return false;
    if (lastPress && view.performance.now() - lastPress.at < 3000) return lastPress.type !== "mouse";
    return view.matchMedia?.("(any-pointer: coarse)").matches === true
      || view.matchMedia?.("(pointer: coarse)").matches === true;
  };
  const guard = (event: MouseEvent) => {
    if (event.cancelable && isCardContent(event.target) && touchOrPen(event as ContextEvent)) {
      event.preventDefault();
      // Do not stop propagation: the existing card/board interaction handlers
      // still see the event (and its cancelled default) as before.
    }
  };
  doc.body.setAttribute("data-game-card-context-guard", "");
  doc.addEventListener("pointerdown", notePress, true);
  doc.addEventListener("contextmenu", guard, { capture: true, passive: false });
  return () => {
    doc.removeEventListener("pointerdown", notePress, true);
    doc.removeEventListener("contextmenu", guard, true);
    doc.body.removeAttribute("data-game-card-context-guard");
  };
}

export function useCardNativeContextMenuGuard() {
  useEffect(() => installCardNativeContextMenuGuard(document), []);
}
