import { describe, expect, it } from "vitest";
import type { ManaUnit, ObjectAction } from "../../adapter/types.ts";
import type { InteractionChoice, InteractionActionId, InteractionChoiceId, InteractionId, ViewerInteraction } from "../../adapter/generated/interaction/index.ts";
import { gameObjectFactory } from "../../test/factories/gameObjectFactory.ts";
import { handManaCounts, handManaSources } from "../handManaSources.ts";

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
    expect(handManaCounts(groups, [{ color: "Blue", pip_id: 1, source_id: 1, snow: false, restrictions: [] }])).toMatchObject({
      available: { W: 1, U: 2, B: 0, R: 2, G: 1, C: 2 },
      artifact: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 2 }, pool: 1, total: 7, totalIncomplete: false,
    });
    expect(groups).toEqual([
      expect.objectContaining({ kind: "land", names: ["Dual land"], outputs: [["U"], ["W"]], uncertain: false }),
      expect.objectContaining({ kind: "land", names: ["Mountain", "Mountain"], outputs: [["R"]] }),
      expect.objectContaining({ kind: "artifact", names: ["Sol Ring"], outputs: [["C", "C"]] }),
      expect.objectContaining({ kind: "other", names: ["Mana creature"], outputs: [["G"]] }),
    ]);
  });
  it("adds only the net yield of reachable simple generic-funded mana sources", () => {
    const signet = {...ability, cost:{type:"Composite", costs:[{type:"Mana",cost:{type:"Cost",generic:1,shards:[]}},{type:"Tap"}]}};
    const large = {...ability, cost:{type:"Composite", costs:[{type:"Mana",cost:{type:"Cost",generic:4,shards:[]}},{type:"Tap"}]}};
    const objects = {
      1:card(1,"Dual land","land"), 2:card(2,"Rakdos Signet","artifact",{abilities:[signet]}),
      3:card(3,"Azorius Signet","artifact",{abilities:[signet]}), 4:card(4,"Large costed rock","artifact",{abilities:[large]}),
      5:card(5,"Sol Ring","artifact"),
    };
    const actions={1:[landTap(1,"landW","White"),landTap(1,"landU","Blue")],2:[activation(2,"2")],3:[activation(3,"3")],4:[activation(4,"4")],5:[activation(5,"5")]};
    const choices=[landChoice("landW","W"),landChoice("landU","U"),choice("2",[["B","R"]]),choice("3",[["W","U"]]),choice("4",[["C","C","C","C","C","C"]]),choice("5",[["C","C"]])];
    const groups=handManaSources(0,objects,actions,interaction(choices));
    expect(handManaCounts(groups,[])).toMatchObject({total:7,totalIncomplete:false,available:{W:1,U:1,B:0,R:0,G:0,C:2}});
    const costedOnly=groups.filter(g=>g.availableOutputs.length===0);
    expect(handManaCounts(costedOnly,[])).toMatchObject({total:0,totalIncomplete:false});
    expect(handManaCounts(costedOnly,[{color:"Blue",source_id:1,pip_id:1,snow:false,restrictions:[]}])).toMatchObject({total:3,totalIncomplete:false});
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
  it("counts independent multi-mana, self-sacrificing artifacts, and free modes of filter lands without counting extra-cost or restricted output", () => {
    const filter = { ...ability, cost: { type: "Composite", costs: [{ type: "Mana" }, { type: "Tap" }] } };
    const treasure = { ...ability, cost: { type: "Composite", costs: [{ type: "Tap" }, { type: "Sacrifice", target: { type: "SelfRef" }, count: 1 }] } };
    const objects = {
      1: card(1, "Wooded Bastion", "land", {abilities: [ability, filter]}),
      2: card(2, "Gilded Lotus", "artifact"),
      3: card(3, "Treasure", "artifact", {abilities: [treasure]}),
      4: card(4, "Restricted land", "land"),
      5: card(5, "Unknown", "artifact"),
      6: card(6, "Stale", "artifact"),
    };
    const restricted = choice("restricted", [["W"]]);
    const surface = restricted.surfaces.find(s => s.type === "mana");
    if (surface?.type === "mana") surface.data.restrictions = [{type:"onlyForSpell"}];
    const filterMode = activation(1, "filter");
    if (filterMode.type === "ActivateAbility") filterMode.data.ability_index = 1;
    const actions = {
      1: [activation(1, "colorless"), filterMode],
      2: [activation(2, "lotus")],
      3: [activation(3, "treasure")],
      4: [activation(4, "restricted")],
      5: [activation(5, "unknown")],
      6: [activation(6, "stale")],
    };
    const groups = handManaSources(0, objects, actions, interaction([
      choice("colorless", [["C"]]), choice("filter", [["G","G"],["G","W"],["W","W"]]),
      choice("lotus", [["W","W","W"],["U","U","U"],["B","B","B"],["R","R","R"],["G","G","G"]]),
      choice("treasure", [["W"],["U"],["B"],["R"],["G"]]), restricted, choice("unknown", []),
      // No available viewer choice for the stale action.
    ]));
    const mana: ManaUnit[] = [
      {color:"Blue",source_id:4,pip_id:1,snow:false,restrictions:[]},
      {color:"Green",source_id:4,pip_id:2,snow:false,restrictions:["OnlyForSpell"]},
      {color:"Red",source_id:4,pip_id:3,snow:false,restrictions:["Impossible"]},
      {color:"White",source_id:4,pip_id:0,snow:false,restrictions:["ConvokePayment"]},
    ];
    expect(handManaCounts(groups, mana)).toEqual({
      available: { W:4, U:5, B:4, R:4, G:4, C:1 },
      artifact: { W:4, U:4, B:4, R:4, G:4, C:0 },
      floating: { W:0, U:1, B:0, R:0, G:0, C:0 },
      pool:2, restrictedPool:1, excludedSources:3, total:6, totalIncomplete:true,
    });
    expect(groups.flatMap(g => g.names)).not.toContain("Stale");
    expect(groups.find(g => g.names.includes("Wooded Bastion"))).toMatchObject({
      availableOutputs: [["C"]], excluded:true,
    });
  });
});
