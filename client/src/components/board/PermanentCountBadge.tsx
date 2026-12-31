import { useCallback, type CSSProperties } from "react";
import { useLongPress } from "../../hooks/useLongPress.ts";
import { hoverOwner, useUiStore } from "../../stores/uiStore.ts";
import type { ObjectId } from "../../adapter/types.ts";
import type { BattlefieldCardDisplay } from "../../stores/preferencesStore.ts";
import { permanentKeywordBadgeSize } from "./tapGeometry.ts";
import { KEEP_SCALED_TAP_SIZE } from "./useFitSeatZoom.ts";

export interface PermanentCount {
  kind: "fan" | "collapse" | "pile" | "row-total";
  value: number | "∞";
  action?: { run: () => void; label?: string };
  highlight?: "blockers";
}

export function permanentCountSlotStyle(display: BattlefieldCardDisplay, angle: number, tiltInset: string | undefined, count: PermanentCount["value"]): CSSProperties {
  const face = display === "art_crop" ? "--art-crop" : "--card";
  return {
    "--permanent-count-card-inset": tiltInset,
    "--permanent-count-face-w": `var(${face}-w)`,
    "--permanent-count-face-h": `var(${face}-h)`,
    "--count-keyword-size": display === "full_card" ? permanentKeywordBadgeSize(display, "var(--permanent-count-face-w)") : undefined,
    "--permanent-count-digits": String(count).length,
    "--permanent-count-tilt": `${angle}deg`,
  } as CSSProperties;
}

export function PermanentCountBadge({ kind, value, action, highlight, previewObjectId }: PermanentCount & { previewObjectId?: ObjectId }) {
  // The coarse-pointer badge target can cover most of a small counted face.
  // Its short tap still expands/collapses; a hold must inspect the same public
  // representative and must never dispatch the underlying permanent action.
  const inspectObjectSticky = useUiStore((s) => s.inspectObjectSticky);
  const hold = useLongPress(useCallback((pointerType: string) => {
    if (previewObjectId !== undefined) {
      inspectObjectSticky(previewObjectId, undefined, undefined, undefined, undefined, hoverOwner(previewObjectId), pointerType);
    }
  }, [inspectObjectSticky, previewObjectId]));
  const text = value === "∞" ? value : `×${value}`;
  const paint = <span className="permanent-badge-text">{text}</span>;
  const props = {
    "data-permanent-count": kind,
    "data-board-surface": "",
    className: `permanent-count-badge permanent-count-${kind} game-scaled-chrome absolute z-[81] flex items-center justify-center rounded-md bg-gradient-to-b from-[#26304f] to-[#0a0f20] font-bold tabular-nums leading-snug text-[#f6c453] shadow-[0_0_0_var(--permanent-count-ring)_#f6c453] ${highlight === "blockers" ? "ring-2 ring-inset ring-sky-400" : ""}`,
    style: KEEP_SCALED_TAP_SIZE,
  };
  if (!action) return <span {...props}
      {...(previewObjectId !== undefined ? hold.handlers : {})}
      onClick={(event) => {
        if (previewObjectId !== undefined && hold.consumeClick(event)) event.stopPropagation();
      }}>{paint}</span>;
  return (
    <button {...props} type="button" aria-label={action.label} title={action.label}
      aria-hidden={action.label === undefined ? true : undefined}
      tabIndex={action.label === undefined ? -1 : undefined}
      {...(previewObjectId !== undefined ? hold.handlers : {})}
      onPointerDown={(event) => {
        event.stopPropagation();
        if (previewObjectId !== undefined) hold.handlers.onPointerDown(event);
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (previewObjectId !== undefined && hold.consumeClick(event)) return;
        action.run();
      }}>
      {paint}
    </button>
  );
}
