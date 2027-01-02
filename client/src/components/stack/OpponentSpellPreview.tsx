import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getCanActForWaitingState } from "../../hooks/usePlayerId.ts";
import { getCardImageSrcSetProps } from "../card/cardImageSrcSet.ts";
import { useCardImage } from "../../hooks/useCardImage.ts";
import { stackEntryPicture } from "./stackEntryPicture.ts";
import { useEngineCardData } from "../../hooks/useEngineCardData.ts";
import { useGameStore, type GameStore } from "../../stores/gameStore.ts";
import { usePreferencesStore } from "../../stores/preferencesStore.ts";
import { useUiStore } from "../../stores/uiStore.ts";
import type { GameEvent } from "../../adapter/types.ts";

export const OPPONENT_SPELL_PREVIEW_MS = 2800;
const MAX_PENDING_MS = 8000;
const MAX_READ_QUEUE = 32;

type CastPreview = {
  event: GameEvent;
  name: string;
  picture: ReturnType<typeof stackEntryPicture>;
};

const isSoloBotGame = (game: GameStore) => game.gameMode === "ai" || game.gameMode === "native-ai";
const enabled = () => {
  const p = usePreferencesStore.getState();
  return p.pauseToReadOpponentCards || (p.animationSpeedMultiplier > 0 && p.pacingMultipliers.effects > 0);
};
const inspecting = () => {
  const ui = useUiStore.getState();
  return ui.inspectedObjectId !== null || ui.inspectedCardName !== null;
};

/** Capture only a cast's genuinely public, viewer-filtered face while it is on
 * the actual stack. Never retain the live GameObject, inspect private zones,
 * or try to reconstruct a name from a card id or the event history. */
export function publicOpponentCast(game: GameStore, event: GameEvent): CastPreview | null {
  if (!isSoloBotGame(game) || event.type !== "SpellCast" || event.data.controller === 0) return null;
  if (game.gameMode === "ai" && !game.aiSeatIds.includes(event.data.controller)) return null;
  const state = game.gameState;
  const object = state?.objects[event.data.object_id];
  const entry = state?.stack.find((row) => row.kind.type === "Spell" &&
    row.source_id === event.data.object_id && row.controller === event.data.controller);
  if (!object || object.zone !== "Stack" || object.face_down ||
      object.display_visible_to_viewer !== true || !object.name || object.name === "Hidden Card" ||
      !entry || entry.kind.type !== "Spell" || entry.kind.data.card_id !== event.data.card_id ||
      (event.data.cast_incarnation != null && event.data.cast_incarnation !== (object.incarnation ?? 0))) return null;
  const details = state?.derived?.stack_entry_details?.[String(entry.id)];
  if (details?.is_copy || details?.is_pending) return null;
  return { event, name: object.name, picture: stackEntryPicture(object, details, object.name) };
}

/** Presentation-only: never dispatch priority or stop the rules engine. An
 * opt-in reading queue retains public faces until dismissed and yields to
 * mandatory decisions and manual inspection, resuming afterward. */
export function OpponentSpellPreview() {
  const [preview, setPreview] = useState<CastPreview | null>(null);
  const hold = usePreferencesStore((p) => p.pauseToReadOpponentCards);
  const dismissRef = useRef<() => void>(() => {});
  useEffect(() => {
    let pending: { card: CastPreview; at: number } | null = null;
    let current: CastPreview | null = null;
    let queue: CastPreview[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seen = new WeakSet<GameEvent>();
    for (const event of useGameStore.getState().presentedEvents ?? []) seen.add(event);
    const holding = () => usePreferencesStore.getState().pauseToReadOpponentCards;
    const hide = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      setPreview(null);
    };
    const clear = () => { pending = null; current = null; queue = []; hide(); };
    const blocked = () => {
      const game = useGameStore.getState();
      const ui = useUiStore.getState();
      return inspecting() || ui.mobileHandOpen || ui.mobileHandGesture !== null ||
        ui.gameMenuOpen || ui.boardChoiceLayerActive || ui.pendingAbilityChoice !== null ||
        ui.cardGestureHoldOwners.size > 0 ||
        (game.waitingFor?.type !== "Priority" && getCanActForWaitingState());
    };
    const showQueued = () => {
      const game = useGameStore.getState();
      if (!holding() || blocked() || document.hidden || !game.gameState || !game.waitingFor || game.waitingFor.type === "GameOver") {
        hide();
        return;
      }
      // The first card appears after its live stack vacates, as before; a
      // subsequent spell must not replace the reading card already on screen.
      if (!current && game.gameState.stack.length === 0) current = queue.shift() ?? null;
      setPreview(current);
    };
    dismissRef.current = () => {
      if (!holding()) { hide(); return; }
      current = null;
      showQueued();
    };
    const unsubscribeGame = useGameStore.subscribe((next, previous) => {
      const fresh = next.presentedEvents !== previous.presentedEvents
        ? Array.from(next.presentedEvents ?? []).filter((event) => !seen.has(event)) : [];
      for (const event of fresh) seen.add(event);
      if (next.gameSessionGeneration !== previous.gameSessionGeneration ||
          next.rewindCount !== previous.rewindCount || next.pendingUndoId !== previous.pendingUndoId ||
          !isSoloBotGame(next) || !enabled() ||
          !next.gameState || next.waitingFor?.type === "GameOver") {
        clear();
        return;
      }
      if (document.hidden) { if (holding()) hide(); else clear(); return; }
      if (holding()) {
        for (const event of fresh) {
          const card = publicOpponentCast(next, event);
          if (card && queue.length < MAX_READ_QUEUE) queue.push(card);
        }
        showQueued();
        return;
      }
      if (blocked()) { clear(); return; }
      if (next.gameState.stack.length > 0) hide();
      for (const event of fresh) {
        const captured = publicOpponentCast(next, event);
        if (captured) pending = { card: captured, at: performance.now() };
      }
      if (pending && performance.now() - pending.at > MAX_PENDING_MS) pending = null;
      if (pending && next.gameState.stack.length === 0 && next.waitingFor) {
        const card = pending.card;
        pending = null;
        hide();
        setPreview(card);
        timer = setTimeout(hide, OPPONENT_SPELL_PREVIEW_MS);
      }
    });
    const unsubscribePreferences = usePreferencesStore.subscribe((next, previous) => {
      if (!enabled() || next.pauseToReadOpponentCards !== previous.pauseToReadOpponentCards) clear();
    });
    const unsubscribeUi = useUiStore.subscribe(() => {
      if (holding()) showQueued();
      else if (blocked()) clear();
    });
    const visibility = () => { if (holding()) showQueued(); else if (document.hidden) clear(); };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      unsubscribeGame();
      unsubscribePreferences();
      unsubscribeUi();
      document.removeEventListener("visibilitychange", visibility);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);

  if (!preview) return null;
  return <CastNotice key={preview.name} preview={preview} hold={hold} onSkip={() => dismissRef.current()} />;
}

function CastNotice({ preview, hold, onSkip }: { preview: CastPreview; hold: boolean; onSkip: () => void }) {
  const { t } = useTranslation("game");
  const doneRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (hold) doneRef.current?.focus({ preventScroll: true }); }, [hold]);
  const card = useEngineCardData(preview.picture.faceName ?? preview.name);
  const { cardName, ...picture } = preview.picture;
  const { src, rungs, advanceFailedSource } = useCardImage(cardName, { ...picture, size: "normal" });
  const contents = (
    <aside data-testid="opponent-spell-preview" data-context-menu-ignore="" role={hold ? "dialog" : "status"} aria-modal={hold || undefined}
      aria-label={t("stack.opponentCastPreview", { defaultValue: "Opponent cast a spell" })}
      className={`pointer-events-auto gap-1 rounded-md bg-slate-950/95 p-1 text-white shadow-lg ${hold ? "relative grid justify-items-center" : "fixed z-[29] flex flex-row-reverse items-center"}`}
      style={{
        ...(hold ? {} : {
          top: "max(8vh, env(safe-area-inset-top, 0px))",
          right: "calc(8px + var(--game-right-rail-offset, 0px) + env(safe-area-inset-right, 0px))",
        }),
      }}
      onClick={event => event.stopPropagation()}
      onPointerDown={event => event.stopPropagation()}
      onPointerUp={event => event.stopPropagation()}>
      <div data-opponent-preview-art="" className="relative min-w-0 overflow-hidden rounded-md border border-slate-600/80 bg-slate-800"
        style={{ width: hold ? "min(80vw, calc((90dvh - 60px) * 5 / 7), 360px)" : "min(55vw, calc((72dvh - 60px) * 5 / 7), 240px)", aspectRatio: "5 / 7" }}>
        {src ? (
          <img data-card-native-surface="" src={src} {...getCardImageSrcSetProps(src, rungs)} alt={preview.name}
            className="block h-full w-full object-contain" draggable={false}
            onError={() => advanceFailedSource?.(src)} />
        ) : (
          <div data-opponent-preview-fallback="" className="absolute inset-1 flex flex-col gap-2 overflow-auto rounded border border-slate-600/80 p-2 text-left">
            <span className="text-sm font-bold leading-tight text-amber-300">{preview.name}</span>
            <span className="whitespace-pre-line text-sm leading-snug text-slate-200">{card?.oracle_text ?? ""}</span>
          </div>
        )}
      </div>
      <button ref={doneRef} type="button" onClick={(event) => { event.stopPropagation(); onSkip(); }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (hold && event.key === "Escape") { event.preventDefault(); onSkip(); }
          if (hold && event.key === "Tab") event.preventDefault();
        }}
        onKeyUp={(event) => event.stopPropagation()}
        className="min-h-11 min-w-11 rounded border border-slate-500/80 bg-slate-800 px-3 text-xs font-semibold hover:bg-slate-700"
        aria-label={hold ? t("stack.doneReadingOpponentCard", { defaultValue: "Done reading opponent card" }) : t("stack.skipOpponentPreview", { defaultValue: "Skip opponent card preview" })}>{hold ? t("stack.doneOpponentPreview", { defaultValue: "Done" }) : t("stack.skipPreview", { defaultValue: "Skip" })}</button>
    </aside>
  );
  if (!hold) return contents;
  return (
    <div data-testid="opponent-preview-backdrop" data-context-menu-ignore="" className="fixed inset-0 z-[49] grid place-items-center bg-black/65"
      onPointerDown={event => event.stopPropagation()}
      onPointerUp={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) onSkip(); }}>
      {contents}
    </div>
  );
}
