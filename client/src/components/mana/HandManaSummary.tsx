import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ManaUnit } from "../../adapter/types.ts";
import { useGameStore } from "../../stores/gameStore.ts";
import { HAND_MANA_COLORS, HAND_MANA_SYMBOL, handManaCounts, handManaSources } from "../../viewmodel/handManaSources.ts";
import { groupManaPoolUnits, manaGroupTooltip } from "../../viewmodel/manaPoolGroups.ts";
import { ManaSymbol } from "./ManaSymbol.tsx";

const EMPTY_MANA: ManaUnit[] = [];

/** Numeric per-color maxima with optional source details. The engine remains
 * the sole authority on legal payments. */
export function HandManaSummary({ playerId }: { playerId: number }) {
  const { t } = useTranslation("game");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const mana = useGameStore(s => s.gameState?.players[playerId]?.mana_pool.mana ?? EMPTY_MANA);
  const objects = useGameStore(s => s.gameState?.objects);
  const actions = useGameStore(s => s.legalActionsByObject);
  const interaction = useGameStore(s => s.viewerInteraction);
  const groups = useMemo(() => handManaSources(playerId, objects, actions, interaction),
    [playerId, objects, actions, interaction]);
  const pool = useMemo(() => groupManaPoolUnits(mana.filter(unit => !unit.restrictions.includes("Impossible"))), [mana]);
  const counts = useMemo(() => handManaCounts(groups, mana), [groups, mana]);
  const hasArtifacts = Object.values(counts.artifact).some(count => count > 0);
  const categories = [
    { kind: "land", label: t("hand.manaLands"), style: "border-emerald-400/30 bg-emerald-950/35 text-emerald-100" },
    { kind: "artifact", label: t("hand.manaArtifacts"), style: "border-amber-300/50 bg-amber-950/45 text-amber-100" },
    { kind: "other", label: t("hand.manaOther"), style: "border-sky-300/30 bg-sky-950/35 text-sky-100" },
  ] as const;

  return (
    <div data-hand-mana-summary="" role="group" aria-label={t("hand.manaSummary")}
      className="min-w-0 max-w-xl flex-1 basis-[245px] text-[11px] leading-tight">
      <div className="grid grid-cols-6 gap-1" role="group" aria-label={t("hand.manaColorMaxima")}>
        {HAND_MANA_COLORS.map(color => (
          <div key={color} data-mana-color={color}
            title={t("hand.manaColorBreakdown", { count: counts.available[color], artifact: counts.artifact[color], pool: counts.floating[color] })}
            className={`flex min-w-0 flex-col items-center justify-start rounded-md border px-0.5 py-0.5 ${counts.available[color] ? "border-white/25 bg-slate-950/75" : "border-white/10 bg-slate-950/35 opacity-65"}`}>
            <span className={`inline-flex items-center justify-center gap-0.5 ${counts.available[color] >= 1000 ? "flex-col" : ""}`}><ManaSymbol shard={color} size="xs" />
            <span data-mana-count="" className={`${counts.available[color] >= 100 ? "text-xs" : "text-sm"} font-bold tabular-nums text-white`}>{counts.available[color]}</span></span>
            {counts.artifact[color] > 0 && <span data-artifact-count="" className="rounded bg-amber-950/90 px-0.5 text-[9px] leading-tight font-bold tabular-nums text-amber-200" aria-label={t("hand.manaArtifactCount", {count: counts.artifact[color]})}>A{counts.artifact[color]}</span>}
          </div>
        ))}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-slate-300">
        <span data-hand-mana-total="" title={t("hand.manaTotalHelp")}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-300/45 bg-emerald-950/65 px-1.5 py-0.5 font-semibold text-emerald-100">
          {t("hand.manaTotal")} <span data-hand-mana-total-count="" className="text-sm font-bold tabular-nums text-white">
            {interaction?.canSubmit ? `${counts.totalIncomplete ? "≥" : ""}${counts.total}` : "—"}
          </span>
        </span>
        <span className="font-semibold">{t("hand.manaColorMaxima")}</span>
        <span data-hand-mana-pool="" className="text-violet-200">{t("hand.manaPool")} {counts.pool}{counts.restrictedPool > 0 && <span className="text-amber-200"> ({t("hand.manaRestrictedCount", { count: counts.restrictedPool })})</span>}</span>
        {!interaction?.canSubmit && <span>{t("hand.manaAwaitPriority")}</span>}
        {hasArtifacts && <span className="font-semibold text-amber-200">{t("hand.manaArtifactLegend")}</span>}
        <details className="relative ml-auto" onToggle={event => setDetailsOpen(event.currentTarget.open)}>
          <summary className="cursor-pointer rounded px-1 py-0.5 font-medium text-sky-200 hover:bg-white/10">{t("hand.manaDetails")}</summary>
          {detailsOpen && <div data-hand-mana-scroll="" className="absolute right-0 top-full z-20 mt-1 max-h-[min(45vh,180px)] w-[min(276px,75vw)] space-y-2 overflow-y-auto rounded-lg border border-slate-500/60 bg-slate-950 p-2 text-[11px] shadow-xl">
        <div data-hand-mana-pool-details="" className="flex flex-wrap items-center gap-1 rounded-md border border-violet-400/35 bg-violet-950/40 px-1.5 py-1">
          <span className="text-violet-200">{t("hand.manaPool")}</span>
          {pool.length === 0 ? <span className="text-slate-400">0</span> : pool.map((group, index) => (
            <span key={index} className="inline-flex shrink-0 items-center gap-0.5 text-white"
              title={manaGroupTooltip((key, options) => t(key, options), group)}>
              <ManaSymbol shard={HAND_MANA_SYMBOL[group.color]} size="xs" />
              <span className="tabular-nums">{group.pipIds.length}{group.special ? "*" : ""}</span>
            </span>
          ))}
        </div>
        {categories.map(category => {
          const entries = groups.filter(group => group.kind === category.kind);
          if (entries.length === 0) return null;
          return (
            <div key={category.kind} data-hand-mana-kind={category.kind}
              className={`flex flex-wrap items-center gap-1 rounded-md border px-1.5 py-1 ${category.style}`}>
              <span className="font-medium">{category.label}</span>
              {entries.map((group, i) => {
                const outputsText = group.outputs.map(symbols => symbols.map(s => `{${s}}`).join("")).join(" / ");
                const title = [group.names.join(", "), outputsText, ...group.descriptions,
                  group.special ? t("hand.manaConditions") : "",
                  group.uncertain ? t("hand.manaCheckAbility") : "", group.excluded ? t("hand.manaConditionalHelp") : ""].filter(Boolean).join(" · ");
                return (
                  <span key={i} data-hand-mana-source="" data-mana-output={outputsText}
                    title={title} aria-label={title}
                    className="inline-flex max-w-full flex-wrap items-center gap-0.5 rounded bg-black/35 px-1 py-0.5 font-semibold text-white">
                    <span className="text-slate-300 font-normal">{group.names[0]}</span>
                    {group.outputs.length > 6 ? <span>{t("hand.manaChoice")}</span> : group.outputs.map((symbols, option) => (
                      <span key={option} className="inline-flex items-center gap-0.5">
                        {option > 0 && <span aria-hidden className="opacity-65">/</span>}
                        {symbols.slice(0, 6).map((symbol, index) => <ManaSymbol key={index} shard={symbol} size="xs" />)}
                        {symbols.length > 6 && <span>+{symbols.length - 6}</span>}
                      </span>
                    ))}
                    {group.uncertain && <span className="font-normal">{t("hand.manaCheckAbility")}</span>}
                    {group.special && <span className="text-amber-200">*</span>}
                    {group.names.length > 1 && <span className="tabular-nums">×{group.names.length}</span>}
                  </span>
                );
              })}
            </div>
          );
        })}
        <p className="text-slate-300">{t("hand.manaHelp")}</p>
        {groups.length === 0 && (
          <span className="shrink-0 text-slate-400">
            {interaction?.canSubmit ? t("hand.manaNoSources") : t("hand.manaAwaitPriority")}
          </span>
        )}
          </div>}
        </details>
        {(counts.excludedSources > 0 || counts.restrictedPool > 0) && <span className="text-amber-200" data-mana-excluded="">{t(counts.totalIncomplete ? "hand.manaConditionalExcluded" : "hand.manaConditionalColorsExcluded")}</span>}
      </div>
    </div>
  );
}
