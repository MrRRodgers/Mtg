import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { DeckCompatibilityResult, DeckCoverage } from "../../../services/deckCompatibility";
import { DeckRulesReadiness } from "../DeckRulesReadiness";

const compatible = (coverage?: DeckCoverage, unknown_cards: string[] = []): DeckCompatibilityResult => ({
  standard: { compatible: false, reasons: [] },
  commander: { compatible: true, reasons: [] },
  bo3_ready: false,
  unknown_cards,
  selected_format_compatible: true,
  selected_format_reasons: [],
  color_identity: ["Red"],
  color_distribution: [],
  coverage,
});

afterEach(cleanup);

describe("DeckRulesReadiness", () => {
  it("does not report full support before the selected deck is scanned", () => {
    render(<DeckRulesReadiness compatibility={null} />);
    expect(screen.getByText(/Coverage is not available yet/)).toBeInTheDocument();
    expect(screen.queryByText(/No parser gaps/)).not.toBeInTheDocument();
  });

  it("exposes affected cards on touch without hover", async () => {
    const user = userEvent.setup();
    render(<DeckRulesReadiness compatibility={compatible({
      total_unique: 68,
      supported_unique: 65,
      unsupported_cards: [
        { name: "Goblin Welder", gaps: ["Effect:unbound_subject"] },
        { name: "Reckless Endeavor", gaps: ["Effect:unimplemented"] },
        { name: "Transmutation Font", gaps: ["Cost:unimplemented"], gap_details: [
          { handler: "Cost:unimplemented", source_text: "Sacrifice three artifact tokens with different names" },
        ] },
      ],
    }, ["Unrecognized card"])} />);
    expect(screen.getByText("65/68 unique cards")).toBeInTheDocument();
    expect(screen.getByText(/may not behave as printed/)).toBeInTheDocument();
    const summary = screen.getByText("View affected cards");
    expect(summary.parentElement).not.toHaveAttribute("open");
    await user.click(summary);
    expect(summary.parentElement).toHaveAttribute("open");
    expect(screen.getByText("Goblin Welder")).toBeInTheDocument();
    expect(screen.getByText("Reckless Endeavor")).toBeInTheDocument();
    expect(screen.getByText("Transmutation Font")).toBeInTheDocument();
    expect(screen.getByText("Unrecognized card")).toBeInTheDocument();
  });

  it("distinguishes the playable house rule from missing mechanics", async () => {
    const user=userEvent.setup();
    render(<DeckRulesReadiness compatibility={compatible({
      total_unique:3, supported_unique:2, unsupported_cards:[{
        name:"Stalking Leonin", gaps:["HouseRule:secret_linked_opponent_reveal_all"],
        gap_details:[{handler:"HouseRule:secret_linked_opponent_reveal_all",source_text:"House rule: reveal both choices once; exile one matching attacker."}]
      }]
    })}/>);
    expect(screen.getByText(/playable with a Commander Table house rule/)).toBeInTheDocument();
    expect(screen.queryByText(/Some cards have missing/)).not.toBeInTheDocument();
    await user.click(screen.getByText("View affected cards"));
    expect(screen.getByText(/reveal both choices once/)).toBeInTheDocument();
  });

  it("distinguishes coverage from correctness", () => {
    render(<DeckRulesReadiness compatibility={compatible({
      total_unique: 60,
      supported_unique: 60,
      unsupported_cards: [],
    })} />);
    expect(screen.getByText("60/60 unique cards")).toBeInTheDocument();
    expect(screen.getByText(/Complex interactions may still need testing/)).toBeInTheDocument();
  });

  it("labels catalog estimates rather than inventing card counts", () => {
    render(<DeckRulesReadiness estimated compatibility={compatible({
      total_unique: 100,
      supported_unique: 92,
      unsupported_cards: [],
    })} />);
    expect(screen.getByText("~92%")).toBeInTheDocument();
    expect(screen.getByText(/catalog reports gaps without individual card details/i)).toBeInTheDocument();
  });

  it("shows unknown card names even when no coverage was returned", () => {
    render(<DeckRulesReadiness compatibility={compatible(undefined, ["Unknown land"])} />);
    expect(screen.getByText("Unknown land")).toBeInTheDocument();
  });
});
