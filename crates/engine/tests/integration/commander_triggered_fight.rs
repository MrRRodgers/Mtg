//! Commander fight triggers must use the entrant, not the owner of the ability.
use engine::game::object_reads::Reader;
use engine::types::player::PlayerId;
use engine::types::zones::Zone;

const FRONTIER_SIEGE: &str = "As this enchantment enters, choose Khans or Dragons.\n• Khans — At the beginning of each of your main phases, add {G}{G}.\n• Dragons — Whenever a creature you control with flying enters, you may have it fight target creature you don't control.";

// Actual four-seat Commander game: cast Siege, choose its linked mode,
// cast the creature, target the opponent's creature and resolve the choice.
// Neither the enchantment nor a bystander should take the entrant's damage.
fn frontier_siege_game(mode: &str, flying: bool, accept: bool) {
    use engine::game::scenario::{GameScenario, P0};
    use engine::types::format::FormatConfig;
    use engine::types::keywords::Keyword;
    use engine::types::mana::ManaCost;
    use engine::types::phase::Phase;

    let mut scenario = GameScenario::new_with_format(FormatConfig::commander(), 4, 42);
    scenario.at_phase(Phase::PreCombatMain);
    let siege = scenario
        .add_enchantment_to_hand_from_oracle(P0, "Frontier Siege", FRONTIER_SIEGE)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let mut creature = scenario.add_creature_to_hand(P0, "Entering creature", 4, 4);
    creature.with_mana_cost(ManaCost::generic(0));
    if flying {
        creature.with_keyword(Keyword::Flying);
    }
    let entrant = creature.id();
    let enemy = scenario
        .add_creature(PlayerId(2), "Target creature", 2, 3)
        .id();
    let bystander = scenario.add_creature(PlayerId(3), "Bystander", 1, 1).id();
    let mut runner = scenario.build();
    runner.cast(siege).choose_option(mode).resolve();
    assert_eq!(runner.state().objects[&siege].chosen_label(), Some(mode));
    assert_eq!(runner.state().objects[&siege].zone, Zone::Battlefield);
    let cast = runner.cast(entrant).target_object(enemy);
    if accept {
        cast.accept_optional().resolve();
    } else {
        cast.decline_optional().resolve();
    }
    let did_fight = mode == "Dragons" && flying && accept;
    assert!(runner.state().stack.is_empty(), "fight trigger must finish");
    assert_eq!(runner.state().objects[&entrant].zone, Zone::Battlefield);
    assert_eq!(
        runner.state().objects[&enemy].zone,
        if did_fight {
            Zone::Graveyard
        } else {
            Zone::Battlefield
        }
    );
    assert_eq!(
        runner.state().objects[&entrant].damage_marked(Reader::Outside),
        if did_fight { 2 } else { 0 }
    );
    assert_eq!(
        runner.state().objects[&siege].damage_marked(Reader::Outside),
        0
    );
    assert_eq!(
        runner.state().objects[&bystander].damage_marked(Reader::Outside),
        0
    );
}

#[test]
fn frontier_siege_dragons_entrant_fights_in_four_player_commander() {
    frontier_siege_game("Dragons", true, true);
}

#[test]
fn frontier_siege_decline_and_wrong_modes_do_not_fight() {
    frontier_siege_game("Dragons", true, false);
    frontier_siege_game("Khans", true, true);
    frontier_siege_game("Dragons", false, true);
}

#[test]
fn gruul_ragebeast_entering_creature_not_ragebeast_fights() {
    use engine::game::scenario::{GameScenario, P0, P1};
    use engine::types::mana::ManaCost;
    use engine::types::phase::Phase;
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let watcher = scenario.add_creature_from_oracle(
        P0, "Gruul Ragebeast", 6, 6,
        "Whenever this creature or another creature you control enters, that creature fights target creature an opponent controls.",
    ).id();
    let fighter = scenario
        .add_creature_to_hand(P0, "New creature", 3, 4)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let target = scenario.add_creature(P1, "Enemy creature", 2, 3).id();
    let mut runner = scenario.build();
    runner.cast(fighter).target_object(target).resolve();
    assert!(runner.state().stack.is_empty());
    assert_eq!(runner.state().objects[&target].zone, Zone::Graveyard);
    assert_eq!(
        runner.state().objects[&fighter].damage_marked(Reader::Outside),
        2
    );
    assert_eq!(
        runner.state().objects[&watcher].damage_marked(Reader::Outside),
        0
    );
}

/// Leave the real triggered fight on the stack, then remove either the
/// triggering enchantment or the entering creature in response.
fn frontier_siege_response(remove_entrant: bool) {
    use engine::game::scenario::{GameScenario, P0, P1};
    use engine::types::ability::{Effect, TargetRef};
    use engine::types::actions::GameAction;
    use engine::types::game_state::WaitingFor;
    use engine::types::keywords::Keyword;
    use engine::types::mana::ManaCost;
    use engine::types::phase::Phase;

    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let siege = scenario
        .add_enchantment_to_hand_from_oracle(P0, "Frontier Siege", FRONTIER_SIEGE)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let entrant = scenario
        .add_creature_to_hand(P0, "Flying entrant", 4, 4)
        .with_keyword(Keyword::Flying)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let enemy = scenario.add_creature(P1, "Target creature", 2, 3).id();
    let decoy = scenario.add_creature(P1, "Other legal target", 1, 1).id();
    let response = scenario
        .add_spell_to_hand_from_oracle(
            P0,
            "Response",
            true,
            if remove_entrant {
                "Return target creature to its owner's hand."
            } else {
                "Destroy target enchantment."
            },
        )
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let mut runner = scenario.build();
    runner.cast(siege).choose_option("Dragons").resolve();
    drop(runner.cast(entrant).commit());
    let mut chose = false;
    for _ in 0..32 {
        match runner.state().waiting_for.clone() {
            WaitingFor::TriggerTargetSelection {
                target_slots,
                selection,
                ..
            } => {
                let slot = &target_slots[selection.current_slot];
                assert!(slot.legal_targets.contains(&TargetRef::Object(enemy)));
                assert!(!slot.legal_targets.contains(&TargetRef::Object(entrant)));
                assert!(slot.legal_targets.contains(&TargetRef::Object(decoy)));
                runner
                    .act(GameAction::ChooseTarget {
                        target: Some(TargetRef::Object(enemy)),
                    })
                    .unwrap();
                chose = true;
            }
            WaitingFor::Priority { player }
                if player == P0
                    && runner
                        .state()
                        .stack
                        .last()
                        .and_then(|entry| entry.ability())
                        .is_some_and(|ability| {
                            matches!(ability.effect, Effect::Fight { .. })
                                && ability.targets.contains(&TargetRef::Object(enemy))
                        }) =>
            {
                break;
            }
            WaitingFor::Priority { .. } => {
                runner.act(GameAction::PassPriority).unwrap();
            }
            other => panic!("expected a fight trigger, got {other:?}"),
        }
    }
    assert!(
        chose,
        "two legal targets should present a real target prompt"
    );
    assert!(runner
        .state()
        .stack
        .last()
        .and_then(|entry| entry.ability())
        .is_some_and(|ability| matches!(ability.effect, Effect::Fight { .. })
            && ability.targets.contains(&TargetRef::Object(enemy))));
    let removal_target = if remove_entrant { entrant } else { siege };
    runner
        .cast(response)
        .target_object(removal_target)
        .accept_optional()
        .resolve();
    assert!(runner.state().stack.is_empty());
    assert_eq!(
        runner.state().objects[&decoy].damage_marked(Reader::Outside),
        0
    );
    if remove_entrant {
        assert_eq!(runner.state().objects[&entrant].zone, Zone::Hand);
        assert_eq!(runner.state().objects[&enemy].zone, Zone::Battlefield);
        assert_eq!(
            runner.state().objects[&enemy].damage_marked(Reader::Outside),
            0
        );
    } else {
        assert_eq!(runner.state().objects[&siege].zone, Zone::Graveyard);
        assert_eq!(runner.state().objects[&enemy].zone, Zone::Graveyard);
        assert_eq!(
            runner.state().objects[&entrant].damage_marked(Reader::Outside),
            2
        );
    }
}

#[test]
fn frontier_siege_trigger_survives_enchantment_removal() {
    frontier_siege_response(false);
}

#[test]
fn frontier_siege_no_fight_if_the_entrant_leaves_before_resolution() {
    frontier_siege_response(true);
}
