use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::{GameEvent, PlayerId};
use engine::types::phase::Phase;
use engine::types::keywords::Keyword;
use engine::types::format::FormatConfig;

const REINS: &str = "Untap all creatures you control and all creatures target opponent controls. You and that opponent each gain control of all creatures the other controls until end of turn. Those creatures gain haste until end of turn.";

#[test]
fn reins_of_power_reciprocal_controller_populations_and_empty_seat() {
    let p2 = PlayerId(2);
    let p3 = PlayerId(3);
    for (own_present, target_present) in [(true,true),(false,true),(true,false),(false,false)] {
        let mut scenario = GameScenario::new_with_format(FormatConfig::commander(), 4, 42);
        scenario.at_phase(Phase::PreCombatMain);
        let ours = own_present.then(|| scenario.add_creature(P0, "Own tapped", 2, 2).id());
        let own_untapped = own_present.then(|| scenario.add_creature(P0, "Own untapped", 2, 2).id());
        let theirs = target_present.then(|| scenario.add_creature(P1, "Target tapped", 2, 2).id());
        let their_untapped = target_present.then(|| scenario.add_creature(P1, "Target untapped", 2, 2).id());
        let other = scenario.add_creature(p2, "Other tapped", 2, 2).id();
        let fourth = scenario.add_creature(p3, "Fourth tapped", 2, 2).id();
        let land = scenario.add_land(P1, "Plains").id();
        let reins = scenario.add_spell_to_hand_from_oracle(P0, "Reins of Power", true, REINS).id();
        let mut runner = scenario.build();
        for id in [ours, theirs, Some(other), Some(fourth), Some(land)].into_iter().flatten() {
            runner.state_mut().objects.get_mut(&id).unwrap().tapped = true;
        }
        let outcome=runner.cast(reins).target_player(P1).resolve();
        let changes: Vec<_> = outcome.events().iter().filter_map(|event| match event {
            GameEvent::ControllerChanged { object_id, old_controller, new_controller, .. } =>
                Some((*object_id,*old_controller,*new_controller)),
            _ => None,
        }).collect();
        let expected: Vec<_> = [(ours,P0,P1),(own_untapped,P0,P1),(theirs,P1,P0),(their_untapped,P1,P0)]
            .into_iter().filter_map(|(id,old,new)| id.map(|id|(id,old,new))).collect();
        assert_eq!(changes.len(), expected.len(), "each changed permanent publishes exactly one controller change");
        for member in expected { assert_eq!(changes.iter().filter(|c| **c==member).count(),1); }
        let state = runner.state();
        for (object, expected) in [(ours,P1),(own_untapped,P1),(theirs,P0),(their_untapped,P0)] {
            if let Some(id) = object {
                let object = &state.objects[&id];
                assert_eq!(object.controller,expected);
                assert!(!object.tapped);
                assert!(object.has_keyword(&Keyword::Haste));
            }
        }
        for (id, player) in [(other,p2),(fourth,p3),(land,P1)] {
            let object = &state.objects[&id];
            assert_eq!(object.controller,player);
            assert!(object.tapped);
            assert!(!object.has_keyword(&Keyword::Haste));
        }
    }
}

/// A creature controlled before resolution by a different player than its
/// owner must move with its current-controller cohort, then return to the
/// earlier layer-2 controller, not its owner, at cleanup.
#[test]
fn reins_of_power_current_controller_and_cleanup() {
    use engine::types::ability::{ContinuousModification, Duration, TargetFilter};
    let p2 = PlayerId(2);
    let mut scenario = GameScenario::new_with_format(FormatConfig::commander(), 4, 42);
    scenario.at_phase(Phase::End);
    let borrowed = scenario.add_creature(p2, "Borrowed creature", 2, 2).id();
    let target = scenario.add_creature(P1, "Target creature", 2, 2).id();
    let permanent_source = scenario.add_land(P0, "Island").id();
    let reins = scenario.add_spell_to_hand_from_oracle(P0, "Reins of Power", true, REINS).id();
    let mut runner = scenario.build();
    assert!(runner.state_mut().add_transient_continuous_effect(
        permanent_source, P0, Duration::Permanent,
        TargetFilter::SpecificObject { id: borrowed },
        vec![ContinuousModification::ChangeController], None,
    ).is_some());
    runner.state_mut().layers_dirty.mark_full();
    engine::game::layers::flush_layers(runner.state_mut());
    assert_eq!(runner.state().objects[&borrowed].owner, p2);
    assert_eq!(runner.state().objects[&borrowed].controller, P0);
    let prior_turn = runner.state().turn_number;
    runner.cast(reins).target_player(P1).resolve();
    assert_eq!(runner.state().objects[&borrowed].controller, P1);
    assert_eq!(runner.state().objects[&target].controller, P0);
    assert!(runner.state().objects[&borrowed].has_keyword(&Keyword::Haste));
    assert!(runner.state().objects[&target].has_keyword(&Keyword::Haste));

    // The spell was cast during End so no combat declaration can stall the
    // scenario helper's traversal of cleanup and the next upkeep.
    runner.advance_to_upkeep();
    assert!(runner.state().turn_number > prior_turn);
    assert_eq!(runner.state().phase, Phase::Upkeep);
    assert_eq!(runner.state().objects[&borrowed].owner, p2);
    assert_eq!(runner.state().objects[&borrowed].controller, P0);
    assert_eq!(runner.state().objects[&target].controller, P1);
    assert!(!runner.state().objects[&borrowed].has_keyword(&Keyword::Haste));
    assert!(!runner.state().objects[&target].has_keyword(&Keyword::Haste));
}
