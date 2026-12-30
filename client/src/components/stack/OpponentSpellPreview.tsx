import { useEffect, useState } from "react";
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

type CastPreview = {
  event: GameEvent;
  name: string;
  picture: ReturnType<typeof stackEntryPicture>;
};

const isSoloBotGame = (game: GameStore) => game.gameMode === "ai" || game.gameMode === "native-ai";
const enabled = () => {
  const p = usePreferencesStore.getState();
  return p.animationSpeedMultiplier > 0 && p.pacingMultipliers.effects > 0;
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

/** Presentation-only: the stack keeps its actual lifetime, and auto-pass, legal
 * actions and targeting do not wait for us. Once the stack has vacated, keep
 * its latest publicly cast bot spell readable briefly in a nonmodal notice. */
export function OpponentSpellPreview() {
  const [preview, setPreview] = useState<CastPreview | null>(null);
  useEffect(() => {
    let pending: { card: CastPreview; at: number } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seen = new WeakSet<GameEvent>();
    // Never announce events already present when this subtree mounts (resume,
    // remount, navigating back, or opening a game already on the stack).
    for (const event of useGameStore.getState().presentedEvents ?? []) seen.add(event);
    const hide = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      setPreview(null);
    };
    const clear = () => { pending = null; hide(); };
    const unsubscribeGame = useGameStore.subscribe((next, previous) => {
      const fresh = next.presentedEvents !== previous.presentedEvents
        ? Array.from(next.presentedEvents ?? []).filter((event) => !seen.has(event)) : [];
      for (const event of fresh) seen.add(event);
      if (next.gameSessionGeneration !== previous.gameSessionGeneration ||
          next.rewindCount !== previous.rewindCount || next.pendingUndoId !== previous.pendingUndoId ||
          !isSoloBotGame(next) || document.hidden || !enabled() || inspecting()) {
        clear();
        return;
      }
      if (!next.gameState || next.waitingFor?.type === "GameOver") {
        clear();
        return;
      }
      // A local non-priority decision must be unobstructed; do not revive
      // a dismissed notice when that decision closes. Opponent-only choices
      // do not cut short an already visible notice.
      if (next.waitingFor?.type !== "Priority" && getCanActForWaitingState()) {
        clear();
        return;
      }
      // An incoming live stack always takes precedence over the old notice.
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
    const unsubscribePreferences = usePreferencesStore.subscribe(() => {
      if (!enabled()) clear();
    });
    const unsubscribeUi = useUiStore.subscribe(() => {
      if (inspecting()) clear();
    });
    const visibility = () => { if (document.hidden) clear(); };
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
  return <CastNotice key={preview.name} preview={preview} onSkip={() => setPreview(null)} />;
}

function CastNotice({ preview, onSkip }: { preview: CastPreview; onSkip: () => void }) {
  const { t } = useTranslation("game");
  const card = useEngineCardData(preview.picture.faceName ?? preview.name);
  const { cardName, ...picture } = preview.picture;
  const { src, rungs, advanceFailedSource } = useCardImage(cardName, { ...picture, size: "normal" });
  // Explicitly sized grid columns prevent the ordinary board-card fallback
  // (which owns the board's scale and intrinsic width) from spilling over
  // the text. The Skip button remains anchored at the same bottom corner
  // before and after asynchronous art/rules arrive.
  return (
    <aside data-testid="opponent-spell-preview" role="status" aria-label={t("stack.opponentCastPreview", { defaultValue: "Opponent cast a spell" })}
      className="pointer-events-none fixed z-[29] grid gap-2 overflow-hidden rounded-md border border-amber-400/40 bg-slate-950/95 p-2 text-white shadow-lg"
      style={{ width: "min(290px,75vw)", height: "clamp(132px,23vh,174px)",
        gridTemplateColumns: "clamp(72px,13vh,108px) minmax(0,1fr)",
        top: "max(15vh, env(safe-area-inset-top, 0px))",
        right: "calc(8px + var(--game-right-rail-offset, 0px) + env(safe-area-inset-right, 0px))" }}>
      <div data-opponent-preview-art="" className="relative min-w-0 self-start overflow-hidden rounded-md border border-slate-600/80 bg-slate-800"
        style={{ aspectRatio: "5 / 7" }}>
        {src ? (
          <img data-card-native-surface="" src={src} {...getCardImageSrcSetProps(src, rungs)} alt={preview.name}
            className="block h-full w-full object-contain" draggable={false}
            onError={() => advanceFailedSource?.(src)} />
        ) : (
          <div aria-hidden="true" className="absolute inset-1 flex flex-col items-center justify-center gap-1 overflow-hidden rounded border border-slate-600/80 px-1 text-center">
            <span className="text-lg leading-none text-amber-300">✦</span>
            <span className="line-clamp-3 break-words text-[10px] font-medium leading-tight text-slate-200">{preview.name}</span>
          </div>
        )}
      </div>
      <div data-opponent-preview-text="" className="flex min-h-0 min-w-0 flex-col">
        <div className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-amber-300">{t("stack.opponentCast", { defaultValue: "Opponent cast" })}</div>
        <div className="line-clamp-2 shrink-0 break-words text-sm font-bold leading-tight">{preview.name}</div>
        <div className="mt-1 min-h-0 flex-1 overflow-hidden whitespace-pre-line text-xs leading-tight text-slate-200">{card?.oracle_text ?? ""}</div>
        <button type="button" onClick={(event) => { event.stopPropagation(); onSkip(); }}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (["Enter", " ", "Spacebar"].includes(event.key)) event.stopPropagation();
          }}
          onKeyUp={(event) => {
            if (["Enter", " ", "Spacebar"].includes(event.key)) event.stopPropagation();
          }}
          className="pointer-events-auto min-h-11 min-w-11 shrink-0 self-end rounded border border-slate-500/80 bg-slate-800 px-3 text-xs font-semibold hover:bg-slate-700"
          aria-label={t("stack.skipOpponentPreview", { defaultValue: "Skip opponent card preview" })}>{t("stack.skipPreview", { defaultValue: "Skip" })}</button>
      </div>
    </aside>
  );
}
