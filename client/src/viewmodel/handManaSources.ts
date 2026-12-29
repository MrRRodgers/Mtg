import type { GameObject, GameAction, ObjectAction } from "../adapter/types.ts";
import type { InteractionPresentationSurface, ViewerInteraction } from "../adapter/generated/interaction/index.ts";

type SourceKind = "land" | "artifact" | "other";

interface Source {
  kind: SourceKind;
  name: string;
  outputs: string[][];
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
  const options = new Map<number, string[]>();
  for (const unit of units) {
    const key = action.type === "ActivateAbility" ? unit.data.index ?? 0 : 0;
    const symbols = options.get(key) ?? [];
    symbols.push(...unit.data.symbols);
    options.set(key, symbols);
  }
  return {
    outputs: [...options.values()].filter((symbols) => symbols.length > 0),
    restricted: units.some(unit => unit.data.restrictions.length > 0),
  };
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
      name: object.name, outputs: [], uncertain: false, special: false, descriptions: [],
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
      hasMana = true;
      const output = projectedOutputs(action, byAction.get(action.interactionActionId ?? "") ?? []);
      if (!output.outputs.length) source.uncertain = true;
      source.special ||= output.restricted || !!(ability?.cost && ability.cost.type !== "Tap")
        || (action.type === "TapLandForMana" || action.type === "ActivateManaSource")
          && action.data.selection.penalty !== "None";
      if (ability?.description && !source.descriptions.includes(ability.description)) {
        source.descriptions.push(ability.description);
      }
      for (const symbols of output.outputs) {
        const ordered = [...symbols].sort();
        if (!source.outputs.some(existing => existing.join() === ordered.join())) {
          source.outputs.push(ordered);
        }
      }
    }
    if (!hasMana) continue;
    source.outputs.sort((a, b) => a.join().localeCompare(b.join()));
    // A dual land is one source with alternative outputs, not two mana.
    // Group identical sources, never add mutually exclusive outputs together.
    const key = JSON.stringify([source.kind, source.outputs, source.uncertain, source.special]);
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
