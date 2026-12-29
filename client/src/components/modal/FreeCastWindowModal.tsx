import { useTranslation } from "react-i18next";

import { useGameDispatch } from "../../hooks/useGameDispatch.ts";
import { useCanActForWaitingState } from "../../hooks/usePlayerId.ts";
import { useGameStore } from "../../stores/gameStore.ts";
import { objectImageProps } from "../../services/cardImageLookup.ts";
import { hoverOwner, useUiStore } from "../../stores/uiStore.ts";
import { CardImage } from "../card/CardImage.tsx";
import { DialogShell } from "./DialogShell.tsx";
import { useOptionalDialogPeek } from "./dialogPeekContext.ts";
import { PEEK_OPTION_CLEARANCE } from "./peekTabGeometry.ts";

/**
 * CR 608.2g + CR 601.2 + CR 202.3: Invoke Calamity's free-cast window. The
 * controller may cast one of the offered instant/sorcery candidates (from their
 * graveyard and/or hand) without paying its mana cost, up to the remaining cast
 * count and within the running total-mana-value budget, or finish the window.
 *
 * Display-only: the engine owns candidate eligibility, the MV budget, and the
 * re-offer loop. This modal renders the engine-provided candidates and dispatches
 * `FreeCastWindowChoice`.
 */
export function FreeCastWindowModal() {
  const { t } = useTranslation("game");
  const canActForWaitingState = useCanActForWaitingState();
  const waitingFor = useGameStore((s) => s.waitingFor);
  const objects = useGameStore((s) => s.gameState?.objects);
  const dispatch = useGameDispatch();
  const inspectObjectSticky = useUiStore((s) => s.inspectObjectSticky);
  const peek = useOptionalDialogPeek();

  if (waitingFor?.type !== "CastOffer") return null;
  const kind = waitingFor.data.kind;
  if (kind.type !== "FreeCastWindow") return null;
  if (!canActForWaitingState) return null;

  // CR 601.2: an absent `remaining_casts` is the engine's UNBOUNDED "any number
  // of spells" window (serde omits the `None`), not a zero. Substituting a
  // localized word into the existing `{{remaining}}` slot keeps one sentence
  // shape per locale instead of forking the subtitle strings.
  const remaining = kind.remaining_casts ?? t("freeCastWindow.remainingAny");
  // CR 701.18b: a Play window ("play lands and cast spells …") also offers
  // lands; the engine-provided policy mode picks the verb.
  const isPlay = kind.face_policy.play_mode === "Play";
  const subtitle =
    kind.remaining_mv_budget !== undefined && kind.remaining_mv_budget !== null
      ? t(isPlay ? "freeCastWindow.subtitlePlay" : "freeCastWindow.subtitle", {
          remaining,
          budget: kind.remaining_mv_budget,
        })
      : t(isPlay ? "freeCastWindow.subtitleNoBudgetPlay" : "freeCastWindow.subtitleNoBudget", {
          remaining,
        });

  return (
    <DialogShell
      eyebrow={t("freeCastWindow.eyebrow")}
      title={t(isPlay ? "freeCastWindow.titlePlay" : "freeCastWindow.title")}
      subtitle={subtitle}
      size="lg"
      footer={
        <button
          type="button"
          onClick={() => dispatch({ type: "FreeCastWindowChoice", data: { selection: undefined } })}
          className="min-h-11 w-full rounded-[16px] border border-white/8 bg-white/5 px-4 py-2.5 text-left transition hover:bg-white/8 hover:ring-1 hover:ring-amber-400/30"
        >
          <span className="font-semibold text-white">{t("freeCastWindow.done")}</span>
          <span className="ml-2 text-xs text-slate-400">
            {t(isPlay ? "freeCastWindow.doneSuffixPlay" : "freeCastWindow.doneSuffix")}
          </span>
        </button>
      }
    >
      <div className={`flex flex-col gap-2 px-3 py-3 lg:px-5 lg:py-5 ${peek ? PEEK_OPTION_CLEARANCE : ""}`}>
        {kind.candidates.map((id) => {
          const obj = objects?.[id];
          // A free-cast offer is viewer-scoped. Only the engine's disclosed
          // object may supply a name, thumbnail or inspect action. Never
          // resolve a hidden candidate from its printed reference or a name
          // from another zone/player's private cards.
          const visible = obj?.display_visible_to_viewer === true && obj.name !== "Hidden Card";
          const name = visible ? obj.name : `#${id}`;
          return (
            <div key={id} className="flex min-w-0 items-stretch gap-2" data-free-cast-option={id}>
              {visible && (
                <button
                  type="button"
                  data-free-cast-preview={id}
                  aria-label={`${t("choiceModal.viewFullCard")}: ${name}`}
                  onClick={(event) => {
                    const pointerType = "pointerType" in event.nativeEvent && typeof event.nativeEvent.pointerType === "string"
                      ? event.nativeEvent.pointerType
                      : undefined;
                    inspectObjectSticky(id, undefined, "side", undefined, undefined, hoverOwner(`free-cast-preview:${id}`), pointerType);
                  }}
                  className="group flex min-h-11 min-w-11 shrink-0 items-center gap-1.5 rounded-xl border border-cyan-400/30 bg-cyan-950/40 p-1.5 text-cyan-100 transition hover:border-cyan-300/70 hover:bg-cyan-900/50 focus-visible:outline-2 focus-visible:outline-cyan-300 [--card-w:clamp(30px,min(10vw,11dvh),48px)] [--card-h:calc(var(--card-w)*1.4)]"
                >
                  <CardImage {...objectImageProps(obj)} size="small" />
                  <span className="flex max-w-[4rem] flex-col items-center gap-1 text-center text-[10px] font-semibold leading-tight sm:max-w-[5rem] sm:text-xs">
                    <svg aria-hidden="true" className="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                      <circle cx="8.5" cy="8.5" r="5.5" />
                      <path d="m12.5 12.5 4 4M8.5 6v5M6 8.5h5" />
                    </svg>
                    {t("choiceModal.viewFullCard")}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => dispatch({ type: "FreeCastWindowChoice", data: { selection: id } })}
                className="min-h-11 min-w-0 flex-1 rounded-[16px] border border-white/8 bg-white/5 px-3 py-2.5 text-left transition hover:bg-white/8 hover:ring-1 hover:ring-cyan-400/30"
              >
                <span className="block font-semibold text-white">
                  {t(isPlay ? "freeCastWindow.playNamed" : "freeCastWindow.castNamed", { name })}
                </span>
                <span className="block text-xs text-slate-400">
                  {t("freeCastWindow.castSuffix")}
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </DialogShell>
  );
}
