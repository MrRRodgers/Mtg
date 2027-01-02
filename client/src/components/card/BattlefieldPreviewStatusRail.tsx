import { useTranslation } from "react-i18next";
import type { CounterRowView, KeywordView, PermanentStatusView } from "../../adapter/types.ts";
import { isUnbounded } from "../../hooks/useCounterDisplay.ts";
import { COUNTER_COLORS, formatCounterType } from "../../viewmodel/cardProps.ts";
import { compareKeywords, getKeywordDisplayText, getKeywordOriginText } from "../../viewmodel/keywordProps.ts";
import { KeywordMarker } from "../board/KeywordMarker.tsx";
import { MARKER_ART, type MarkerArt } from "../icons/markerArt.ts";
import { RichLabel } from "../mana/RichLabel.tsx";
import { CounterGlyph } from "./BattlefieldCounterStrip.tsx";

const statusArt: Partial<Record<PermanentStatusView["kind"], MarkerArt>> = {
  goaded: MARKER_ART.Goaded, suspected: MARKER_ART.Suspected,
  solved: MARKER_ART.SolvedCase, phased_out: MARKER_ART.PhasedOut,
  ring_bearer: MARKER_ART.RingBearer, paired: MARKER_ART.Paired,
};
const statusPaths: Partial<Record<PermanentStatusView["kind"], string>> = {
  case: "M3 6h18v16H3ZM8 6V2h8v4M3 12h18",
  cant_be_blocked: "M2 12h20m-6-6 6 6-6 6M8 2v5m0 10v5",
  class_level: "M3 21h6v-6h6V9h6M13 3h8v8",
};

/** One read-only panel alongside the face, never over its rules text. All inputs
 * are already-public engine projections, not interpretations of Oracle text or
 * the inspected card's private/printed face. There are no action or popup
 * triggers here: the only interaction is scrolling a crowded panel. */
export function BattlefieldPreviewStatusRail({ keywords = [], counters = [], statuses = [], passive = false, compact = false }: {
  keywords?: readonly KeywordView[];
  counters?: readonly CounterRowView[];
  statuses?: readonly PermanentStatusView[];
  passive?: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation("game");
  // Stable combat-first ordering; don't discard repeated abilities which may
  // matter separately. The engine's marker and preview-only lists are disjoint.
  const ordered = [...keywords].sort((a, b) => compareKeywords(a.keyword, b.keyword));
  const statusName = (row: PermanentStatusView): string => {
    switch (row.kind) {
      case "goaded": return t("markers.goaded");
      case "suspected": return t("markers.suspected");
      case "solved": return t("markers.solved");
      case "case": return t("markers.unsolved");
      case "phased_out": return t("markers.phasedOut");
      case "ring_bearer": return t("markers.ringBearer");
      case "cant_be_blocked": return t("markers.unblockable");
      case "paired": return t("markers.paired");
      case "class_level": return t("markers.classLevel", { level: row.level });
    }
  };
  if (!ordered.length && !counters.length && !statuses.length) return null;
  return (
    <div data-card-preview-status-rail
      className={`${passive ? "" : "pointer-events-auto"} thin-scrollbar min-h-0 ${compact ? "max-h-[min(5rem,23dvh)]" : "max-h-[min(10rem,24dvh)]"} w-max max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-xl border border-white/20 bg-slate-950/95 p-2 shadow-xl landscape:max-h-full landscape:max-w-[min(42vw,15rem)]`}
    >
      {counters.length > 0 && (
        // Preserve the sole counter summary (including both identifiers used by
        // the existing card-counter visibility contract).
        <div data-card-preview-counters className="flex flex-wrap items-center justify-center gap-1 landscape:justify-start">
          {counters.map(row => (
            <span key={row.counter} data-preview-counter={row.counter}
              className={`inline-flex items-center gap-1 rounded-md border border-white/20 px-2 py-1 text-xs font-semibold text-white ${COUNTER_COLORS[row.counter] ?? "bg-purple-700"}`}
            >
              <CounterGlyph type={row.counter} />
              <span>{formatCounterType(row.counter)} ×{isUnbounded(row) ? "∞" : row.count}</span>
            </span>
          ))}
        </div>
      )}
      {ordered.length > 0 && (
        <ul data-card-preview-keywords className={`${ordered.length > 2 ? "grid grid-cols-2" : "flex flex-wrap"} list-none gap-1 p-0 ${counters.length ? "mt-1.5" : "m-0"}`}>
          {ordered.map(({ keyword, origin }, index) => {
            const label = getKeywordDisplayText(keyword);
            const originText = getKeywordOriginText(origin);
            const detail = origin.kind === "printed" ? undefined : originText;
            return (
              <li key={index} data-preview-keyword={label} data-keyword-origin={origin.kind}
                aria-label={detail ? `${label}, ${detail}` : label}
                className={`flex min-w-0 max-w-full items-center gap-1 rounded-md border px-1 py-0.5 text-[11px] font-semibold leading-tight ${origin.kind === "printed" ? "border-white/20 bg-slate-800 text-white" : "border-amber-300/45 bg-amber-950/30 text-amber-100"}`}
              >
                <span aria-hidden="true" className="block h-5 w-5 shrink-0 text-sm"><KeywordMarker keyword={keyword} diamond={origin.kind !== "printed"} /></span>
                <span className="min-w-0 break-words">
                  <RichLabel text={label} size="xs" />
                  {detail && <span className="block text-[10px] font-normal leading-tight text-amber-200/90">{detail}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {statuses.length > 0 && (
        <ul data-card-preview-statuses className={`flex list-none flex-wrap gap-1 p-0 ${counters.length || ordered.length ? "mt-1.5" : "m-0"}`}>
          {statuses.map((row, index) => {
            const art = statusArt[row.kind];
            const label = statusName(row);
            const detail = row.kind === "cant_be_blocked" && row.source_name ? t("preview.fromSource", { source: row.source_name })
              : row.kind === "paired" ? row.partner_name : undefined;
            return (
              <li key={index} data-preview-status={row.kind} aria-label={detail ? `${label}, ${detail}` : label}
                className="flex min-w-0 max-w-full items-center gap-1 rounded-md border border-amber-300/45 bg-slate-900 px-1.5 py-1 text-xs font-semibold text-amber-100">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0"
                  fill={art ? "currentColor" : "none"} stroke={art ? "none" : "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d={art?.path ?? statusPaths[row.kind]} fillRule={art?.evenOdd ? "evenodd" : "nonzero"} />
                </svg>
                <span className="min-w-0 break-words">{label}{detail && <span className="block text-[10px] font-normal leading-tight text-amber-200/90">{detail}</span>}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
