import { useTranslation } from "react-i18next";

import type { PublicZoneChoice } from "../../adapter/types.ts";
import { usePlayerId } from "../../hooks/usePlayerId.ts";
import { getPlayerDisplayName } from "../../stores/multiplayerStore.ts";

export function PriorZoneChoices({ choices, compact = false }: {
  choices?: PublicZoneChoice[];
  /** A compact, prominent history for the full-screen card chooser. */
  compact?: boolean;
}) {
  const { t } = useTranslation("game");
  const viewer = usePlayerId();
  if (!choices?.length) return null;

  const heading = t("priorZoneChoices.heading");
  return (
    <section data-prior-zone-choices={compact ? "compact" : undefined} className={compact
      ? "mb-1 shrink-0 rounded-lg border border-amber-400/40 bg-amber-950/35 px-2 py-1.5 text-xs text-amber-100"
      : "mb-3 text-sm"}>
      <h3 className={compact ? "mb-1 font-bold uppercase tracking-wide text-amber-200" : "font-semibold"}>{heading}</h3>
      <ol aria-label={heading} className={compact
        ? "grid list-none grid-cols-1 gap-1 min-[360px]:grid-cols-2 min-[740px]:grid-cols-3"
        : "list-inside list-decimal"}>
        {choices.map(({ player, chosen }, index) => (
          <li key={index} className={compact ? "min-w-0 rounded border border-amber-300/20 bg-slate-950/70 px-1.5 py-0.5 leading-tight break-words" : undefined}>
            <span className={compact ? "font-semibold text-white" : undefined}>{getPlayerDisplayName(player, viewer, "seat")}</span> — {chosen ? (
              <>
                {chosen.public_name && <><span className={compact ? "font-semibold" : undefined}>{chosen.public_name}</span> · </>}
                <span className={compact ? "text-amber-200/75" : undefined}>{t("priorZoneChoices.object", { id: chosen.id })}</span>
              </>
            ) : t("priorZoneChoices.declined")}
          </li>
        ))}
      </ol>
    </section>
  );
}
