import { describe, expect, it } from "vitest";
import type { ObjectAction } from "../../adapter/types.ts";
import type { InteractionChoice, InteractionActionId, InteractionChoiceId, InteractionId, ViewerInteraction } from "../../adapter/generated/interaction/index.ts";
import { gameObjectFactory } from "../../test/factories/gameObjectFactory.ts";
import { handManaSources } from "../handManaSources.ts";

const ability = { is_mana_ability: true, cost: { type: "Tap" } };
const card = (id: number, name: string, type: "land" | "artifact" | "creature", overrides = {}) =>
  gameObjectFactory[type]().onBattlefield().withId(id).controlledBy(0).named(name).build({ abilities: [ability], ...overrides });
function activation(id: number, key: string): ObjectAction {
  return { type: "ActivateAbility", data: { source_id: id, ability_index: 0 }, interactionActionId: key as InteractionActionId };
}
function landTap(id: number, key: string, color: "White" | "Blue" | "Red"): ObjectAction {
  return { type: "TapLandForMana", data: { selection: {
    source: { object_id: id, incarnation: 0 }, ability_index: null, mana_type: color,
    output: { type: "Concrete", data: color }, atomic_combination: null,
    restrictions: [], penalty: "None", taps_for_mana: [],
  } }, interactionActionId: key as InteractionActionId };
}
function landChoice(key: string, symbol: string): InteractionChoice {
  return {
    id: key as InteractionChoiceId,
    status: { type: "available" },
    surfaces: [
      { type: "action", data: { code: "tapLandForMana", actionId: key as InteractionActionId } },
      { type: "mana", data: { role: "producedMana", index: 0, symbols: [symbol], restrictions: [] } },
    ],
  };
}
function choice(key: string, options: string[][]): InteractionChoice {
  return {
    id: key as InteractionChoiceId,
    status: { type: "available" },
    surfaces: [
      { type: "action", data: { code: "activateAbility", actionId: key as InteractionActionId } },
      ...options.flatMap((symbols, index) => symbols.map(symbol => ({
        type: "mana" as const, data: { role: "manaChoice" as const, index, symbols: [symbol], restrictions: [] },
      }))),
    ],
  };
}
function interaction(choices: InteractionChoice[]): ViewerInteraction {
  return {
    waitingForKind: { simultaneous: null, terminal: false, code: "choose" },
    authorizedSubmitters: [0], canSubmit: true, autoPassRecommended: false,
    opportunities: [{ interactionId: "test" as InteractionId, response: { type: "exactChoices", data: { choices } },
      surfaces: [], progress: { selected: 0, minimum: 1, maximum: 1, aggregate: null, confirmable: false } }],
    attachmentFans: {}, attachmentViews: {}, availability: { type: "inputRequired" },
  };
}

describe("hand mana source presentation", () => {
  it("keeps mutually exclusive choices together and preserves multiple produced units", () => {
    const objects = {
      1: card(1, "Dual land", "land"),
      2: card(2, "Sol Ring", "artifact"),
      3: card(3, "Mountain", "land"),
      4: card(4, "Mountain", "land"),
      5: card(5, "Tapped rock", "artifact", { tapped: true }),
      6: card(6, "Sick creature", "creature", { has_summoning_sickness: true }),
      7: card(7, "Enemy rock", "artifact", { controller: 1 }),
      8: card(8, "Mana creature", "creature"),
    };
    const actions = {
      1: [landTap(1, "1u", "Blue"), landTap(1, "1w", "White")],
      2: [activation(2, "2")],
      3: [landTap(3, "3", "Red")],
      4: [landTap(4, "4", "Red")],
      7: [activation(7, "7")],
      8: [activation(8, "8")],
    };
    // Duplicate activation/automatic-versus-manual siblings can't double the source.
    actions[2].push(activation(2, "2"));
    const groups = handManaSources(0, objects, actions, interaction([
      landChoice("1w", "W"), landChoice("1u", "U"), choice("2", [["C", "C"]]),
      landChoice("3", "R"), landChoice("4", "R"), choice("7", [["C"]]), choice("8", [["G"]]),
    ]));
    expect(groups).toEqual([
      expect.objectContaining({ kind: "land", names: ["Dual land"], outputs: [["U"], ["W"]], uncertain: false }),
      expect.objectContaining({ kind: "land", names: ["Mountain", "Mountain"], outputs: [["R"]] }),
      expect.objectContaining({ kind: "artifact", names: ["Sol Ring"], outputs: [["C", "C"]] }),
      expect.objectContaining({ kind: "other", names: ["Mana creature"], outputs: [["G"]] }),
    ]);
  });
  it("does not invent mana from an unresolved cost or from a prompt without authority", () => {
    const objects = { 1: card(1, "Costed artifact", "artifact", { abilities: [{ ...ability, cost: { type: "Composite" } }] }) };
    const actions = { 1: [activation(1, "1")] };
    const view = interaction([choice("1", [])]);
    expect(handManaSources(0, objects, actions, view)).toEqual([
      expect.objectContaining({ kind: "artifact", uncertain: true, special: true, outputs: [] }),
    ]);
    expect(handManaSources(0, objects, actions, { ...view, canSubmit: false })).toEqual([]);
  });
});
