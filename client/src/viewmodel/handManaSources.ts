import type { GameObject, GameAction, ManaUnit, ObjectAction, SerializedAbilityCost } from "../adapter/types.ts";
import type { InteractionPresentationSurface, ViewerInteraction } from "../adapter/generated/interaction/index.ts";

type SourceKind = "land" | "artifact" | "other";

interface Source {
  kind: SourceKind;
  name: string;
  outputs: string[][];
  /** Only independently payable, unrestricted output from the legal choices. */
  availableOutputs: string[][];
  excluded: boolean;
  uncertain: boolean;
  special: boolean;
  descriptions: string[];
}

export interface HandManaGroup extends Omit<Source, "name"> {
  names: string[];
}

type ManaSurface = Extract<InteractionPresentationSurface, { type: "mana" }>;

// This is display aggregation only: the current grouped engine actions decide
// which sources can be used, and the engine's presentation surfaces give the
// units each activation can produce. No castability or net mana math here.
function projectedOutputs(action: GameAction, surfaces: InteractionPresentationSurface[]) {
  const units = surfaces.filter((surface): surface is ManaSurface =>
    surface.type === "mana" && (
      action.type === "ActivateAbility"
        ? surface.data.role === "manaChoice"
        : surface.data.role === "producedMana"
    ));
  const options = new Map<number, { symbols: string[]; unrestricted: string[] }>();
  for (const unit of units) {
    const key = action.type === "ActivateAbility" ? unit.data.index ?? 0 : 0;
    const option = options.get(key) ?? { symbols: [], unrestricted: [] };
    option.symbols.push(...unit.data.symbols);
    if (unit.data.restrictions.length === 0) option.unrestricted.push(...unit.data.symbols.filter(isColor));
    options.set(key, option);
  }
  return {
    outputs: [...options.values()].map(option => option.symbols).filter(symbols => symbols.length > 0),
    availableOutputs: [...options.values()].map(option => option.unrestricted).filter(symbols => symbols.length > 0),
    incomplete: units.some(unit => unit.data.symbols.some(symbol => !isColor(symbol))),
    restricted: units.some(unit => unit.data.restrictions.length > 0),
  };
}

export const HAND_MANA_COLORS = ["W", "U", "B", "R", "G", "C"] as const;
export type HandManaColor = typeof HAND_MANA_COLORS[number];
const isColor = (symbol: string): symbol is HandManaColor => (HAND_MANA_COLORS as readonly string[]).includes(symbol);

// Self tap and self sacrifice consume no other mana source. Never estimate a
// filter, life payment, shared sacrifice or repeatable/costed action as net mana.
function independentCost(cost: SerializedAbilityCost | undefined): boolean {
  if (!cost) return false;
  if (cost.type === "Tap") return true;
  if (cost.type === "Sacrifice") return cost.count === 1 && !!cost.target &&
    typeof cost.target === "object" && "type" in cost.target && cost.target.type === "SelfRef";
  return cost.type === "Composite" && Array.isArray(cost.costs) && cost.costs.length > 0 &&
    cost.costs.every((part: SerializedAbilityCost) => independentCost(part));
}

function addUniqueOutput(outputs: string[][], symbols: string[]) {
  const ordered = [...symbols].sort();
  if (!outputs.some(existing => existing.join() === ordered.join())) outputs.push(ordered);
}

export function handManaSources(
  playerId: number,
  objects: Record<string, GameObject> | undefined,
  actionsByObject: Record<string, ObjectAction[]> | undefined,
  interaction: ViewerInteraction | null | undefined,
): HandManaGroup[] {
  if (!interaction?.canSubmit || !objects || !actionsByObject) return [];
  const byAction = new Map<string, InteractionPresentationSurface[]>();
  for (const opportunity of interaction.opportunities) {
    const response = opportunity.response;
    const choices = response.type === "exactChoices" ? response.data.choices : response.data.candidates;
    for (const choice of choices) {
      if (choice.status.type !== "available") continue;
      for (const surface of choice.surfaces) {
        if (surface.type === "action" && surface.data.actionId) {
          byAction.set(surface.data.actionId, choice.surfaces);
        }
      }
    }
  }

  const groups = new Map<string, HandManaGroup>();
  for (const [id, actions] of Object.entries(actionsByObject)) {
    const object = objects[id];
    if (!object || object.controller !== playerId || object.zone !== "Battlefield") continue;
    const types = object.card_types.core_types;
    const source: Source = {
      kind: types.includes("Artifact") ? "artifact" : types.includes("Land") ? "land" : "other",
      name: object.name, outputs: [], availableOutputs: [], excluded: false, uncertain: false, special: false, descriptions: [],
    };
    let hasMana = false;
    for (const action of actions) {
      const index = action.type === "ActivateAbility" ? action.data.ability_index
        : action.type === "TapLandForMana" || action.type === "ActivateManaSource"
          ? action.data.selection.ability_index : null;
      const ability = index == null ? undefined : object.abilities[index];
      // Convoke and other payment alternatives do not generate mana.
      if (action.type !== "TapLandForMana" && action.type !== "ActivateManaSource"
          && !(action.type === "ActivateAbility" && ability?.is_mana_ability)) continue;
      const output = projectedOutputs(action, byAction.get(action.interactionActionId ?? "") ?? []);
      if (!byAction.has(action.interactionActionId ?? "")) continue; // stale/unavailable action is not a source
      hasMana = true;
      if (!output.outputs.length || output.incomplete) source.uncertain = true;
      const selection = action.type === "TapLandForMana" || action.type === "ActivateManaSource" ? action.data.selection : undefined;
      const safe = (independentCost(ability?.cost) || (action.type === "TapLandForMana" && index == null)) &&
        (!selection || selection.penalty === "None");
      source.excluded ||= !safe || !output.outputs.length || output.incomplete || output.restricted;
      if (safe) for (const symbols of output.availableOutputs) addUniqueOutput(source.availableOutputs, symbols);
      source.special ||= output.restricted || !!(ability?.cost && ability.cost.type !== "Tap")
        || (action.type === "TapLandForMana" || action.type === "ActivateManaSource")
          && action.data.selection.penalty !== "None";
      if (ability?.description && !source.descriptions.includes(ability.description)) {
        source.descriptions.push(ability.description);
      }
      for (const symbols of output.outputs) addUniqueOutput(source.outputs, symbols);
    }
    if (!hasMana) continue;
    source.outputs.sort((a, b) => a.join().localeCompare(b.join()));
    source.availableOutputs.sort((a, b) => a.join().localeCompare(b.join()));
    // A dual land is one source with alternative outputs, not two mana.
    // Group identical sources, never add mutually exclusive outputs together.
    const key = JSON.stringify([source.kind, source.outputs, source.availableOutputs, source.excluded, source.uncertain, source.special]);
    const group = groups.get(key);
    if (group) {
      group.names.push(source.name);
      group.descriptions = [...new Set([...group.descriptions, ...source.descriptions])];
    } else {
      const { name, ...rest } = source;
      groups.set(key, { ...rest, names: [name] });
    }
  }
  return [...groups.values()].sort((a, b) =>
    ["land", "artifact", "other"].indexOf(a.kind) - ["land", "artifact", "other"].indexOf(b.kind));
}

export const HAND_MANA_SYMBOL = { White: "W", Blue: "U", Black: "B", Red: "R", Green: "G", Colorless: "C" } as const;
function emptyColorCounts(): Record<HandManaColor, number> {
  return { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
}
/** Per-color maxima over the current legal, independently payable outputs,
 * not a joint mana solution. One use of a single source contributes its best
 * option for each color, never the sum of mutually exclusive options. */
export function handManaCounts(groups: HandManaGroup[], mana: ManaUnit[]) {
  const available = emptyColorCounts(), artifact = emptyColorCounts(), floating = emptyColorCounts();
  let pool = 0, restrictedPool = 0, excludedSources = 0;
  for (const unit of mana) {
    // Internal payment markers and impossible units are not spendable mana.
    if (unit.restrictions.includes("ConvokePayment") || unit.restrictions.includes("Impossible")) continue;
    pool++;
    if (unit.restrictions.length) { restrictedPool++; continue; }
    const color = HAND_MANA_SYMBOL[unit.color];
    floating[color]++;
    available[color]++;
  }
  for (const source of groups) {
    if (source.excluded) excludedSources += source.names.length;
    for (const color of HAND_MANA_COLORS) {
      const maximum = Math.max(0, ...source.availableOutputs.map(option => option.filter(symbol => symbol === color).length));
      const count = maximum * source.names.length;
      available[color] += count;
      if (source.kind === "artifact") artifact[color] += count;
    }
  }
  return { available, artifact, floating, pool, restrictedPool, excludedSources };
}
