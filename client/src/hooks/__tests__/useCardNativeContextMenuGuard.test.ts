import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installCardNativeContextMenuGuard } from "../useCardNativeContextMenuGuard.ts";

let dispose: (() => void) | undefined;
const node = (id: string) => document.getElementById(id)!;
const context = (el: HTMLElement, pointerType?: string, firesTouchEvents?: boolean) => {
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
  if (pointerType !== undefined) Object.defineProperty(event, "pointerType", { value: pointerType });
  if (firesTouchEvents !== undefined) Object.defineProperty(event, "sourceCapabilities", { value: { firesTouchEvents } });
  return { cancelled: !el.dispatchEvent(event), event };
};
const press = (el: HTMLElement, pointerType: string) => {
  const event = new MouseEvent("pointerdown", { bubbles: true });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  el.dispatchEvent(event);
};

beforeEach(() => {
  document.body.innerHTML = `
    <div class="game-no-select" id="board">
      <div data-permanent-card="1"><img id="art" /></div>
      <div data-hand-card><img id="hand" /></div>
      <div data-card-hover><span id="cardText">Card text</span><button id="activate">Activate</button></div>
      <img id="avatar" />
      <p id="text">Ordinary text</p>
    </div>
    <div id="portal">
      <div data-card-preview>
        <img id="preview" />
        <button id="report" data-card-preview-actions>Report a problem</button>
        <a id="link" href="https://example.com">Link</a>
        <input id="input" />
        <textarea id="textarea"></textarea>
        <div id="editable" contenteditable="true">Edit</div>
        <div id="selectable" class="select-text">Selectable text</div>
      </div>
      <button id="choice"><img data-card-native-surface id="choiceArt" /></button>
      <div data-card-native-surface id="fallback"><span id="fallbackText">Card name</span>
        <button id="reload">Reload</button></div>
      <img data-card-native-surface id="knownCard" />
      <div data-marker-list><span id="markerText">Flying</span><button id="markerClose">Close</button></div>
    </div>`;
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
  dispose = installCardNativeContextMenuGuard(document);
});
afterEach(() => {
  dispose?.(); dispose=undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("card-only native touch menu guard", () => {
  it("cancels touch/pen on board, hand, full preview sibling, portal choice art, known card and fallback", () => {
    const bubble = vi.fn();
    document.addEventListener("contextmenu", bubble);
    for (const id of ["art", "hand", "cardText", "preview", "choiceArt", "fallbackText", "knownCard", "markerText"]) {
      expect(context(node(id), "touch").cancelled, id).toBe(true);
      expect(context(node(id), "pen").cancelled, id).toBe(true);
    }
    expect(bubble).toHaveBeenCalledTimes(16);
    document.removeEventListener("contextmenu", bubble);
  });
  it("preserves real mouse on all cards, and touch on ordinary or explicit controls", () => {
    for (const id of ["art", "hand", "preview", "choiceArt", "knownCard", "markerText"]) {
      expect(context(node(id), "mouse").cancelled, id).toBe(false);
    }
    for (const id of ["avatar", "text", "activate", "report", "link", "input", "textarea", "editable", "selectable", "reload", "choice", "markerClose"]) {
      expect(context(node(id), "touch").cancelled, id).toBe(false);
    }
  });
  it("handles legacy touch capabilities and retargeted legacy event, but not an actual mouse on a hybrid", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    expect(context(node("preview"), undefined, true).cancelled).toBe(true);
    expect(context(node("preview"), undefined, false).cancelled).toBe(false);
    press(node("art"), "touch");
    expect(context(node("preview")).cancelled).toBe(true);
    // Explicit real mouse wins over preceding touch and coarse media.
    expect(context(node("preview"), "mouse").cancelled).toBe(false);
    press(node("preview"), "mouse");
    expect(context(node("preview")).cancelled).toBe(false);
  });
  it("falls back to coarse pointer metadata only for a source-less legacy event", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    expect(context(node("preview")).cancelled).toBe(true);
    expect(context(node("text")).cancelled).toBe(false);
    expect(context(node("preview"), "mouse").cancelled).toBe(false);
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
    expect(context(node("preview")).cancelled).toBe(false);
  });
  it("cleans up the game-only listener and marker on leaving", () => {
    expect(document.body.hasAttribute("data-game-card-context-guard")).toBe(true);
    dispose?.(); dispose=undefined;
    expect(document.body.hasAttribute("data-game-card-context-guard")).toBe(false);
    expect(context(node("preview"), "touch").cancelled).toBe(false);
  });
});
