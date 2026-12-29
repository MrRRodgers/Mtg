import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { ManaType, ManaUnit } from "../../adapter/types.ts";
import { useGameStore } from "../../stores/gameStore.ts";
import { handManaSources } from "../../viewmodel/handManaSources.ts";
import { groupManaPoolUnits, manaGroupTooltip } from "../../viewmodel/manaPoolGroups.ts";
import { ManaSymbol } from "./ManaSymbol.tsx";

const EMPTY_MANA: ManaUnit[] = [];
const COLOR_SYMBOL: Record<ManaType, string> = {
  White: "W", Blue: "U", Black: "B", Red: "R", Green: "G", Colorless: "C",
};

/** One compact, horizontally scrollable read-only rail. Sources are separate
 * from the actual pool; the game remains the sole authority on payment. */
export function HandManaSummary({ playerId }: { playerId: number }) {
  const { t } = useTranslation("game");
  const mana = useGameStore(s => s.gameState?.players[playerId]?.mana_pool.mana ?? EMPTY_MANA);
  const objects = useGameStore(s => s.gameState?.objects);
  const actions = useGameStore(s => s.legalActionsByObject);
  const interaction = useGameStore(s => s.viewerInteraction);
  const groups = useMemo(() => handManaSources(playerId, objects, actions, interaction),
    [playerId, objects, actions, interaction]);
  const pool = useMemo(() => groupManaPoolUnits(mana), [mana]);
  const categories = [
    { kind: "land", label: t("hand.manaLands"), style: "border-emerald-400/30 bg-emerald-950/35 text-emerald-100" },
    { kind: "artifact", label: t("hand.manaArtifacts"), style: "border-amber-300/50 bg-amber-950/45 text-amber-100" },
    { kind: "other", label: t("hand.manaOther"), style: "border-sky-300/30 bg-sky-950/35 text-sky-100" },
  ] as const;

  return (
    <div
      data-hand-mana-summary=""
      role="group"
      aria-label={t("hand.manaSummary")}
      className="flex min-w-0 flex-1 basis-[220px] items-center gap-2 text-[11px] leading-tight"
    >
      <span className="shrink-0 font-semibold text-slate-300" title={t("hand.manaHelp")}>
        {t("hand.manaAvailable")}
      </span>
      <div className="flex min-w-0 items-center gap-2 overflow-x-auto overscroll-x-contain py-1" data-hand-mana-scroll="">
        <div data-hand-mana-pool="" className="flex shrink-0 items-center gap-1 rounded-md border border-violet-400/35 bg-violet-950/40 px-1.5 py-1">
          <span className="text-violet-200">{t("hand.manaPool")}</span>
          {pool.length === 0 ? <span className="text-slate-400">0</span> : pool.map((group, index) => (
            <span key={index} className="inline-flex shrink-0 items-center gap-0.5 text-white"
              title={manaGroupTooltip((key, options) => t(key, options), group)}>
              <ManaSymbol shard={COLOR_SYMBOL[group.color]} size="xs" />
              <span className="tabular-nums">{group.pipIds.length}{group.special ? "*" : ""}</span>
            </span>
          ))}
        </div>
        {categories.map(category => {
          const entries = groups.filter(group => group.kind === category.kind);
          if (entries.length === 0) return null;
          return (
            <div key={category.kind} data-hand-mana-kind={category.kind}
              className={`flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-1 ${category.style}`}>
              <span className="font-medium">{category.label}</span>
              {entries.map((group, i) => {
                const outputsText = group.outputs.map(symbols => symbols.map(s => `{${s}}`).join("")).join(" / ");
                const title = [group.names.join(", "), outputsText, ...group.descriptions,
                  group.special ? t("hand.manaConditions") : "",
                  group.uncertain ? t("hand.manaCheckAbility") : ""].filter(Boolean).join(" · ");
                return (
                  <span key={i} data-hand-mana-source="" data-mana-output={outputsText}
                    title={title} aria-label={title}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded bg-black/35 px-1 py-0.5 font-semibold text-white">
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
        {groups.length === 0 && (
          <span className="shrink-0 text-slate-400">
            {interaction?.canSubmit ? t("hand.manaNoSources") : t("hand.manaAwaitPriority")}
          </span>
        )}
      </div>
    </div>
  );
}
