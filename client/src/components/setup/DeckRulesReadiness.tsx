import type { DeckCompatibilityResult } from "../../services/deckCompatibility";

interface DeckRulesReadinessProps {
  compatibility: DeckCompatibilityResult | null;
  estimated?: boolean;
}

/**
 * Deck legality and rules-parser coverage are different things. Keep this
 * visible on touch screens, where the existing deck tile tooltip is hidden.
 * Coverage is not a promise that every recognized interaction behaves correctly.
 */
export function DeckRulesReadiness({ compatibility, estimated = false }: DeckRulesReadinessProps) {
  const coverage = compatibility?.coverage;
  const unknown = compatibility?.unknown_cards ?? [];
  const hasCoverage = coverage != null && coverage.total_unique > 0;
  const missing = hasCoverage ? coverage.total_unique - coverage.supported_unique : 0;
  const gaps = coverage?.unsupported_cards ?? [];
  const incomplete = missing > 0 || unknown.length > 0;
  const houseRuleOnly = incomplete && unknown.length === 0 && gaps.length > 0
    && gaps.every(card => card.gaps.length > 0 && card.gaps.every(gap => gap.startsWith("HouseRule:")));

  const style = incomplete
    ? "border-amber-500/30 bg-amber-500/10 text-amber-100"
    : "border-white/10 bg-black/20 text-slate-300";

  return (
    <section aria-label="Deck rules coverage" className={`mt-3 rounded-lg border p-3 text-xs leading-5 ${style}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h4 className="font-semibold">Rules coverage</h4>
        {hasCoverage && (
          <span className="font-semibold tabular-nums">
            {estimated
              ? `~${Math.round((100 * coverage.supported_unique) / coverage.total_unique)}%`
              : `${coverage.supported_unique}/${coverage.total_unique} unique cards`}
          </span>
        )}
      </div>
      {!hasCoverage ? (
        <p>Coverage is not available yet. Unchecked cards may have missing effects.</p>
      ) : houseRuleOnly ? (
        <p>These cards are playable with a Commander Table house rule, rather than fully verified official rules. Review the house rule below.</p>
      ) : incomplete ? (
        <p>Some cards have missing or incomplete abilities. You can practice, but these may not behave as printed.</p>
      ) : (
        <p>{estimated ? "Catalog estimate only." : "No parser gaps reported."} Complex interactions may still need testing.</p>
      )}
      {incomplete && (
        <details className="mt-2">
          <summary className="min-h-10 cursor-pointer py-2 font-semibold underline underline-offset-2">
            View affected cards
          </summary>
          {unknown.length > 0 && (
            <>
              <p className="font-semibold">Not found in the card database:</p>
              <ul className="mb-2 list-disc space-y-1 pl-4">
                {unknown.map((name) => <li key={name} className="break-words">{name}</li>)}
              </ul>
            </>
          )}
          {gaps.length > 0 && (
            <ul className="list-disc space-y-2 pl-4">
              {gaps.map((card) => (
                <li key={card.name} className="break-words">
                  <span className="font-semibold">{card.name}</span>
                  {card.gap_details?.some((gap) => gap.source_text) && (
                    <ul className="space-y-1 pl-2 text-slate-300">
                      {card.gap_details.filter((gap) => gap.source_text).map((gap, index) => (
                        <li key={index}>{gap.source_text}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
          {missing > 0 && gaps.length === 0 && (
            <p>The catalog reports gaps without individual card details.</p>
          )}
        </details>
      )}
    </section>
  );
}
