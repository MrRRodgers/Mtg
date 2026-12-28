use crate::game::{layers, targeting, zone_pipeline};
use crate::types::ability::{Effect, EffectError, EffectKind, ResolvedAbility, TargetRef};
use crate::types::events::GameEvent;
use crate::types::game_state::GameState;
use crate::types::zones::Zone;

/// CR 608.2b/c + 701.21a: the two linked targets must both still be legal;
/// then the controller of the first performs both moves simultaneously.
pub(super) fn resolve(
    state: &mut GameState,
    ability: &ResolvedAbility,
    events: &mut Vec<GameEvent>,
) -> Result<(), EffectError> {
    let Effect::SacrificeAndReturn { target_a, target_b } = &ability.effect else {
        return Ok(());
    };
    layers::flush_layers(state);
    let noop = |events: &mut Vec<GameEvent>| {
        events.push(GameEvent::EffectResolved {
            kind: EffectKind::SacrificeAndReturn,
            source_id: ability.source_id,
            subject: None,
        });
        Ok(())
    };
    let [TargetRef::Object(a), TargetRef::Object(b)] = ability.targets.as_slice() else {
        return noop(events);
    };
    if targeting::validate_targets_for_ability(state, &[TargetRef::Object(*a)], target_a, ability)
        .is_empty()
        || targeting::validate_targets_for_ability(
            state,
            &[TargetRef::Object(*b)],
            target_b,
            ability,
        )
        .is_empty()
    {
        return noop(events);
    }
    let Some(first) = state.objects.get(a) else {
        return noop(events);
    };
    let Some(second) = state.objects.get(b) else {
        return noop(events);
    };
    if first.zone != Zone::Battlefield
        || second.zone != Zone::Graveyard
        || first.controller != second.owner
    {
        return noop(events);
    }
    let player = first.controller;
    // The staged owner retains the exact pending replacement boundary and
    // settles the pair even if a replacement choice pauses the resolution.
    if matches!(
        zone_pipeline::move_sacrifice_return_population(
            state,
            *a,
            *b,
            player,
            ability.source_id,
            events
        ),
        zone_pipeline::BatchDeliveryResult::NeedsChoice(_)
    ) {
        return Ok(());
    }
    noop(events)
}
