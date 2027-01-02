import type { GameObject, GameAction, ManaUnit, ObjectAction, SerializedAbilityCost } from "../adapter/types.ts";
import type { InteractionPresentationSurface, ViewerInteraction } from "../adapter/generated/interaction/index.ts";

type SourceKind = "land" | "artifact" | "other";

interface Source {
  kind: SourceKind;
  name: string;
  outputs: string[][];
  /** Only independently payable, unrestricted output from the legal choices. */
  availableOutputs: string[][];
  /** Generic-funded, one-use net production; not credited to per-colour maxima. */
  fundedOutputs: { cost: number; gross: number }[];
  totalUncertain: boolean;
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
// units each activation can produce. The total conservatively counts one use
// per source and only independently funded fixed-generic tap activations.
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

/** Ordinary Signet-style activation: a fixed generic cost and a self tap.
 * Do not guess colored, variable, shared-object, life or repeatable costs. */
function fixedGenericTapCost(cost: SerializedAbilityCost | undefined): number | null {
  if (cost?.type !== "Composite" || !Array.isArray(cost.costs) || cost.costs.length !== 2) return null;
  const parts = cost.costs as SerializedAbilityCost[];
  const paid = parts.find(part => part.type === "Mana")?.cost;
  if (!parts.some(part => part.type === "Tap") || !paid || typeof paid !== "object") return null;
  const { type, generic, shards } = paid as { type?: unknown; generic?: unknown; shards?: unknown };
  if (type !== "Cost" || typeof generic !== "number" || !Number.isSafeInteger(generic)
      || generic <= 0 || !Array.isArray(shards) || shards.length !== 0) return null;
  return generic;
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
      name: object.name, outputs: [], availableOutputs: [], fundedOutputs: [], totalUncertain: false, excluded: false, uncertain: false, special: false, descriptions: [],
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
      const incomplete = !output.outputs.length || output.incomplete || output.restricted;
      source.excluded ||= !safe || incomplete;
      if (safe) for (const symbols of output.availableOutputs) addUniqueOutput(source.availableOutputs, symbols);
      const genericCost = fixedGenericTapCost(ability?.cost);
      if (!safe && genericCost !== null && !incomplete && (!selection || selection.penalty === "None")) {
        const gross = Math.max(0, ...output.availableOutputs.map(symbols => symbols.length));
        if (!source.fundedOutputs.some(option => option.cost === genericCost && option.gross === gross)) {
          source.fundedOutputs.push({ cost: genericCost, gross });
        }
      } else {
        source.totalUncertain ||= !safe || incomplete;
      }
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
    source.fundedOutputs.sort((a, b) => a.cost - b.cost || a.gross - b.gross);
    const key = JSON.stringify([source.kind, source.outputs, source.availableOutputs, source.fundedOutputs, source.totalUncertain, source.excluded, source.uncertain, source.special]);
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
  let pool = 0, restrictedPool = 0, excludedSources = 0, total = 0, totalIncomplete = false;
  const funded: { cost: number; gross: number; count: number }[] = [];
  for (const unit of mana) {
    // Internal payment markers and impossible units are not spendable mana.
    if (unit.restrictions.includes("ConvokePayment") || unit.restrictions.includes("Impossible")) continue;
    pool++;
    if (unit.restrictions.length) { restrictedPool++; totalIncomplete = true; continue; }
    total++;
    const color = HAND_MANA_SYMBOL[unit.color];
    floating[color]++;
    available[color]++;
  }
  for (const source of groups) {
    if (source.excluded) excludedSources += source.names.length;
    const free = Math.max(0, ...source.availableOutputs.map(option => option.length));
    total += free * source.names.length;
    totalIncomplete ||= source.totalUncertain;
    // A costed mode cannot be assumed to coexist with another free mode from
    // that same permanent. Credit simple costed-only positive-net sources
    // after free sources and the unrestricted pool provide the initial seed.
    const positive = source.fundedOutputs.filter(option => option.gross - option.cost > free);
    if (positive.length) {
      const first = positive[0];
      if (free === 0 && positive.every(option => option.cost === first.cost)) {
        funded.push({ cost: first.cost, gross: Math.max(...positive.map(option => option.gross)), count: source.names.length });
      } else {
        totalIncomplete = true;
      }
    }
    for (const color of HAND_MANA_COLORS) {
      const maximum = Math.max(0, ...source.availableOutputs.map(option => option.filter(symbol => symbol === color).length));
      const count = maximum * source.names.length;
      available[color] += count;
      if (source.kind === "artifact") artifact[color] += count;
    }
  }
  for (const option of funded.sort((a, b) => a.cost - b.cost)) {
    if (total >= option.cost) total += (option.gross - option.cost) * option.count;
  }
  return { available, artifact, floating, pool, restrictedPool, excludedSources, total, totalIncomplete };
}
