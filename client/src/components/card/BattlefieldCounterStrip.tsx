import type { CSSProperties } from "react";
import type { CounterRowView } from "../../adapter/types.ts";
import { isUnbounded } from "../../hooks/useCounterDisplay.ts";
import { COUNTER_COLORS, counterIconClass, formatCounterType } from "../../viewmodel/cardProps.ts";
import { ManaFontIcon } from "../icons/ManaFontIcon.tsx";
import { CounterTooltip } from "../ui/CounterTooltip.tsx";

export function CounterGlyph({ type }: { type: string }) {
  const iconClass = counterIconClass(type);
  const fallback = type === "P1P1" ? "+" : type === "M1M1" ? "−" : type === "shield" ? "⛨" : formatCounterType(type).slice(0, 1).toUpperCase();
  return iconClass
    ? <ManaFontIcon iconClass={iconClass} fallbackText={fallback} className="shrink-0 leading-none" />
    : <span aria-hidden className="shrink-0 leading-none">{fallback}</span>;
}

const magnitude = (row: CounterRowView) => isUnbounded(row) ? "∞" : String(row.count);
const summary = (row: CounterRowView) => `${formatCounterType(row.counter)} ×${magnitude(row)}`;

/** Fit two independently understandable types onto even a compact tile.
 * With more kinds, keep shield and a P/T-changing counter visible and mark
 * the remainder explicitly; the long-press detail gives every engine row.
 * This is visual overflow only: no rule-derived values are computed here.
 */
export function BattlefieldCounterStrip({ rows, width, style, full = false }: {
  rows: readonly CounterRowView[];
  width: string;
  style?: CSSProperties;
  full?: boolean;
}) {
  if (!rows.length) return null;
  const primary = rows.length <= 2 ? rows : (() => {
    const shield = rows.find(row => row.counter === "shield");
    const pt = rows.find(row => row.counter === "P1P1" || row.counter === "M1M1");
    const required = [shield, pt].filter((row): row is CounterRowView => row != null);
    // Keep the engine's order among the painted rows. More kinds are shown in the preview.
    for (const row of rows) {
      if (required.length >= 2) break;
      if (!required.includes(row)) required.push(row);
    }
    return rows.filter(row => required.includes(row));
  })();
  const overflow = rows.filter(row => !primary.includes(row));
  const fontSize = `clamp(7px, calc(${width} * ${overflow.length ? 0.14 : 0.17}), calc(13px * var(--screen-scale)))`;
  return (
    <div data-battlefield-counter-strip className="absolute inset-x-[3px] z-[60] flex flex-nowrap justify-end gap-px" style={style}>
      {primary.map(row => (
        <CounterTooltip key={row.counter} type={row.counter} count={row.count} isUnbounded={isUnbounded(row)}>
          <span
            data-live-counter={row.counter}
            aria-label={summary(row)}
            className={`inline-flex items-center gap-px rounded border border-white/40 py-px font-black leading-none tabular-nums text-white shadow-md ${COUNTER_COLORS[row.counter] ?? "bg-purple-700"}`}
            style={{ fontSize, paddingInline: overflow.length || full ? 1 : 2 }}
          >
            <CounterGlyph type={row.counter} />
            {full ? (isUnbounded(row) ? "∞" : `x${row.count}`) : magnitude(row)}
          </span>
        </CounterTooltip>
      ))}
      {overflow.length > 0 && (
        <span
          data-live-counter-overflow
          aria-label={overflow.map(summary).join(", ")}
          title={overflow.map(summary).join("\n")}
          className="inline-flex items-center rounded border border-white/40 bg-slate-900/95 px-px py-px font-black leading-none tabular-nums text-white shadow-md"
          style={{ fontSize }}
        >
          +{overflow.length}{overflow.some(isUnbounded) ? "∞" : ""}
        </span>
      )}
    </div>
  );
}
