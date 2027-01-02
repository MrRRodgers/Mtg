import { useTranslation } from "react-i18next";

import type { GameAction, ManaCost, SerializedAbilityCost } from "../../adapter/types.ts";
import { useGameDispatch } from "../../hooks/useGameDispatch.ts";
import { useInspectHoverProps } from "../../hooks/useInspectHoverProps.ts";
import { useCanActForWaitingState } from "../../hooks/usePlayerId.ts";
import { useGameStore } from "../../stores/gameStore.ts";
import { objectImageProps } from "../../services/cardImageLookup.ts";
import { hoverOwner, useUiStore } from "../../stores/uiStore.ts";
import { CardImage } from "../card/CardImage.tsx";
import { manaCostToShards } from "../../viewmodel/costLabel.ts";
import { describeAlternativeCastCost } from "./describeAdditionalCost.ts";
import { DialogShell } from "./DialogShell.tsx";
import { useOptionalDialogPeek } from "./dialogPeekContext.ts";
import { PEEK_OPTION_CLEARANCE } from "./peekTabGeometry.ts";

/**
 * CR 702.85a: Cascade — when a cascade-source spell finds an eligible nonland
 * card with mana value strictly less than the source's mana value, the caster
 * may cast it without paying its mana cost or decline. Declining shuffles the
 * hit and all misses to the bottom of the library in a random order.
 */
export function CascadeChoiceModal() {
  const canActForWaitingState = useCanActForWaitingState();
  const waitingFor = useGameStore((s) => s.waitingFor);
  const dispatch = useGameDispatch();

  if (waitingFor?.type !== "CastOffer") return null;
  const kind = waitingFor.data.kind;
  if (
    kind.type !== "Cascade" &&
    kind.type !== "Discover" &&
    kind.type !== "Ripple" &&
    kind.type !== "GraveyardPaidCast"
  )
    return null;
  if (!canActForWaitingState) return null;

  if (kind.type === "Discover") {
    return (
      <CascadeChoiceContent
        actionType="DiscoverChoice"
        hitCardId={kind.hit_card}
        missCount={kind.exiled_misses.length}
        promptKind="Discover"
        dispatch={dispatch}
      />
    );
  }

  // CR 608.2g: paid graveyard cast — accepting pays the card's real cost, so
  // the copy differs from the free Cascade/Ripple/Discover casts. The offer
  // may carry a payment concession (CR 609.4b: Quistis Trepe, Tinybones the
  // Pickpocket) and an additional cost (CR 601.2b: Ogre Battlecaster); both
  // are named when present. A non-mana alternative cost (CR 118.9: Amped
  // Raptor's energy) replaces the mana cost, so the copy names it instead and
  // does not say where the card is. No misses to count.
  if (kind.type === "GraveyardPaidCast") {
    return (
      <CascadeChoiceContent
        actionType="GraveyardPaidCastChoice"
        hitCardId={kind.hit_card}
        missCount={0}
        promptKind="GraveyardPaidCast"
        manaSpendPermission={kind.mana_spend_permission}
        additionalCost={kind.additional_cost}
        alternativeCost={kind.alternative_cost}
        dispatch={dispatch}
      />
    );
  }

  // CR 702.60a: Ripple — cast the revealed same-named card for free or decline
  // (the rest go to the bottom of the library). Reuses the shared cast-offer body.
  if (kind.type === "Ripple") {
    return (
      <CascadeChoiceContent
        actionType="RippleChoice"
        hitCardId={kind.hit_card}
        missCount={kind.remaining_hits.length + kind.revealed_misses.length}
        promptKind="Ripple"
        dispatch={dispatch}
      />
    );
  }

  return (
    <CascadeChoiceContent
      actionType="CascadeChoice"
      hitCardId={kind.hit_card}
      missCount={kind.exiled_misses.length}
      promptKind="Cascade"
      sourceMv={kind.source_mv}
      dispatch={dispatch}
    />
  );
}

function CascadeChoiceContent({
  actionType,
  hitCardId,
  missCount,
  promptKind,
  sourceMv,
  manaSpendPermission,
  additionalCost,
  alternativeCost,
  dispatch,
}: {
  actionType: "CascadeChoice" | "DiscoverChoice" | "RippleChoice" | "GraveyardPaidCastChoice";
  hitCardId: number;
  missCount: number;
  promptKind: "Cascade" | "Discover" | "Ripple" | "GraveyardPaidCast";
  sourceMv?: number;
  // CR 609.4b: the paid offer's payment concession, kept as the engine's
  // variant — `AnyColor` relaxes colored requirements only, `AnyTypeOrColor`
  // also lets colored mana pay {C}. The plain paid offer (Ogre Battlecaster,
  // Helmut Zemo, Toshiro Umezawa) carries none and must not claim one.
  manaSpendPermission?: "AnyTypeOrColor" | "AnyColor";
  // CR 601.2b: an additional mana cost paid on top of the printed cost.
  additionalCost?: ManaCost;
  // CR 118.9: a non-mana alternative cost paid instead of the mana cost.
  alternativeCost?: SerializedAbilityCost;
  dispatch: (action: GameAction) => Promise<unknown>;
}) {
  const { t } = useTranslation("game");
  const obj = useGameStore((s) => s.gameState?.objects[hitCardId]);
  const inspectObjectSticky = useUiStore((s) => s.inspectObjectSticky);
  const inspectHoverProps = useInspectHoverProps(undefined, "pointerHover");
  const peek = useOptionalDialogPeek();
  const isDiscover = promptKind === "Discover";
  const previewSurface = `discover-preview:${hitCardId}`;
  const titleSurface = `discover-title:${hitCardId}`;

  if (!obj) return null;

  // CR 601.2b + CR 609.4b: the paid offer's copy is composed from fragments
  // so every combination of an additional cost and a payment concession is
  // named — the two are independent fields of the offer.
  const extraCostText = additionalCost
    ? manaCostToShards(additionalCost)
        .map((shard) => `{${shard}}`)
        .join("")
    : "";
  const paidExtra = extraCostText
    ? t("cascadeChoice.paidExtraFragment", { extra: extraCostText })
    : "";
  const altCostText = alternativeCost ? describeAlternativeCastCost(alternativeCost, t) : "";
  const paidSubtitleConcession =
    manaSpendPermission === "AnyTypeOrColor"
      ? t("cascadeChoice.paidAnyTypeSubtitleFragment")
      : manaSpendPermission === "AnyColor"
        ? t("cascadeChoice.paidAnyColorSubtitleFragment")
        : "";
  const paidSuffixConcession =
    manaSpendPermission === "AnyTypeOrColor"
      ? t("cascadeChoice.paidAnyTypeSuffixFragment")
      : manaSpendPermission === "AnyColor"
        ? t("cascadeChoice.paidAnyColorSuffixFragment")
        : "";

  const subtitle =
    promptKind === "Cascade"
      ? t("cascadeChoice.subtitleCascade", {
          name: obj.name,
          sourceMv,
          total: missCount + 1,
        })
      : promptKind === "Ripple"
        ? t("cascadeChoice.subtitleRipple", {
            name: obj.name,
            total: missCount + 1,
          })
        : promptKind === "GraveyardPaidCast" && altCostText
          ? t("cascadeChoice.subtitleAlternativePaid", {
              name: obj.name,
              cost: altCostText,
            })
          : promptKind === "GraveyardPaidCast"
          ? t("cascadeChoice.subtitleGraveyardPaid", {
              name: obj.name,
              extra: paidExtra,
              concession: paidSubtitleConcession,
            })
          : t("cascadeChoice.subtitleDiscover", {
              name: obj.name,
              missCount,
            });

  return (
    <DialogShell
      eyebrow={
        promptKind === "Cascade"
          ? t("cascadeChoice.cascadeEyebrow")
          : promptKind === "Ripple"
            ? t("cascadeChoice.rippleEyebrow")
            : promptKind === "GraveyardPaidCast" && altCostText
              ? t("cascadeChoice.alternativePaidEyebrow")
            : promptKind === "GraveyardPaidCast"
              ? t("cascadeChoice.graveyardPaidEyebrow")
              : t("cascadeChoice.discoverEyebrow")
      }
      title={isDiscover
        ? <span {...inspectHoverProps(hitCardId, titleSurface)}>{t("cascadeChoice.title", { name: obj.name })}</span>
        : t("cascadeChoice.title", { name: obj.name })}
      subtitle={subtitle}
      // With a visible preview, inspect the actual card or its heading. The old
      // whole-dialog hover can otherwise summon a modal preview over the
      // answers when a non-touch pointer crosses them.
      previewObjectId={isDiscover ? undefined : hitCardId}
      size={isDiscover ? "lg" : "sm"}
    >
      <div className={isDiscover
        ? `grid grid-cols-1 items-center gap-3 p-3 landscape:grid-cols-[auto_minmax(0,1fr)] lg:gap-5 lg:p-5 ${peek ? PEEK_OPTION_CLEARANCE : ""}`
        : ""}>
        {isDiscover && (
          <button
            type="button"
            data-discover-preview=""
            aria-label={`${t("choiceModal.viewFullCard")}: ${obj.name}`}
            {...inspectHoverProps(hitCardId, previewSurface)}
            onClick={(event) => {
              const pointerType = "pointerType" in event.nativeEvent && typeof event.nativeEvent.pointerType === "string"
                ? event.nativeEvent.pointerType
                : undefined;
              inspectObjectSticky(hitCardId, undefined, "side", undefined, undefined, hoverOwner(previewSurface), pointerType);
            }}
            className="group mx-auto flex w-fit min-w-0 flex-col items-center gap-2 rounded-lg focus-visible:outline-2 focus-visible:outline-cyan-300 [--card-w:clamp(5rem,min(48vw,calc((100dvh_-_9rem)*0.68)),14rem)] [--card-h:calc(var(--card-w)*1.4)]"
          >
            <CardImage {...objectImageProps(obj)} size="normal" />
            <span className="flex items-center gap-1.5 rounded-full bg-cyan-400/10 px-2.5 py-1.5 text-xs font-semibold text-cyan-200 group-hover:bg-cyan-400/20">
              <svg aria-hidden="true" className="h-3.5 w-3.5 shrink-0" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                <circle cx="8.5" cy="8.5" r="5.5" />
                <path d="m12.5 12.5 4 4M8.5 6v5M6 8.5h5" />
              </svg>
              {t("choiceModal.viewFullCard")}
            </span>
          </button>
        )}
        <div className={`flex min-w-0 flex-col gap-2 ${isDiscover ? "" : "px-3 py-3 lg:px-5 lg:py-5"}`}>
          <button
            onClick={() =>
              dispatch({
                type: actionType,
                data: { choice: { type: "Cast" } },
              })
            }
            className="min-h-11 rounded-[16px] border border-white/8 bg-white/5 px-4 py-3 text-left transition hover:bg-white/8 hover:ring-1 hover:ring-cyan-400/30"
          >
            <span className="font-semibold text-white">
              {t("cascadeChoice.castNamed", { name: obj.name })}
            </span>
            <span className="ml-2 text-xs text-slate-400">
              {promptKind === "GraveyardPaidCast" && altCostText
                ? t("cascadeChoice.castAlternativeSuffix", {
                    cost: altCostText,
                  })
                : promptKind === "GraveyardPaidCast"
                ? t("cascadeChoice.castPaidSuffix", {
                    extra: paidExtra,
                    concession: paidSuffixConcession,
                  })
                : t("cascadeChoice.castSuffix")}
            </span>
          </button>
          <button
            onClick={() =>
              dispatch({
                type: actionType,
                data: { choice: { type: "Decline" } },
              })
            }
            className="min-h-11 rounded-[16px] border border-white/8 bg-white/5 px-4 py-3 text-left transition hover:bg-white/8 hover:ring-1 hover:ring-amber-400/30"
          >
            <span className="font-semibold text-white">
              {promptKind === "Discover"
                ? t("cascadeChoice.putIntoHand")
                : t("cascadeChoice.decline")}
            </span>
            <span className="ml-2 text-xs text-slate-400">
              {promptKind === "Discover"
                ? t("cascadeChoice.discoverDeclineSuffix")
                : promptKind === "GraveyardPaidCast" && altCostText
                  ? t("cascadeChoice.alternativePaidDeclineSuffix")
                : promptKind === "GraveyardPaidCast"
                  ? t("cascadeChoice.graveyardPaidDeclineSuffix")
                  : t("cascadeChoice.cascadeDeclineSuffix")}
            </span>
          </button>
        </div>
      </div>
    </DialogShell>
  );
}
