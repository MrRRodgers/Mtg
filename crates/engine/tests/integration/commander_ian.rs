use engine::game::combat::AttackTarget;
use engine::game::object_reads::Reader;
use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::ability::TargetRef;
use engine::types::actions::GameAction;
use engine::types::counter::CounterType;
use engine::types::events::GameEvent;
use engine::types::game_state::WaitingFor;
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
use engine::types::zones::Zone;

const IAN: &str = "Whenever Ian the Reckless attacks, if it's modified, you may have it deal damage equal to its power to you and any target. (Equipment, Auras you control, and counters are modifications.)";

#[derive(Clone, Copy, Debug)]
enum Case {
    Unmodified,
    Opponent,
    SelfTwice,
    Decline,
    RemoveCounter,
    SourceLeaves,
    TargetLeaves,
    LivePowerChanges,
}

#[test]
fn ian_four_player_actual_attack_damage_optional_target_and_intervening_if() {
    let p2 = PlayerId(2);
    let p3 = PlayerId(3);
    for case in [
        Case::Unmodified,
        Case::Opponent,
        Case::SelfTwice,
        Case::Decline,
        Case::RemoveCounter,
        Case::SourceLeaves,
        Case::TargetLeaves,
        Case::LivePowerChanges,
    ] {
        let mut scenario = GameScenario::new_n_player(4, 42);
        scenario.at_phase(Phase::PreCombatMain);
        let ian = scenario
            .add_creature_from_oracle(P0, "Ian the Reckless", 2, 1, IAN)
            .id();
        let victim = scenario.add_creature(p2, "Victim", 2, 8).id();
        if !matches!(case, Case::Unmodified) {
            scenario.with_counter(ian, CounterType::Plus1Plus1, 1);
        }
        let mut runner = scenario.build();
        runner.advance_to_combat();
        let initial = [P0, P1, p2, p3].map(|p| runner.life(p));
        let mut events = runner
            .declare_attackers(&[(ian, AttackTarget::Player(P1))])
            .expect("legal attack")
            .events;
        let mut target_chosen = false;
        let mut choice = false;
        let mut altered = false;
        for _ in 0..100 {
            let action = match &runner.state().waiting_for {
                WaitingFor::Priority { .. } if runner.state().stack.is_empty() => break,
                WaitingFor::Priority { .. } => {
                    if target_chosen && !altered {
                        altered = true;
                        match case {
                            Case::RemoveCounter => {
                                runner
                                    .state_mut()
                                    .objects
                                    .get_mut(&ian)
                                    .unwrap()
                                    .counters_mut(Reader::Outside)
                                    .remove(&CounterType::Plus1Plus1);
                                runner.state_mut().layers_dirty.mark_full();
                            }
                            Case::LivePowerChanges => {
                                runner
                                    .state_mut()
                                    .objects
                                    .get_mut(&ian)
                                    .unwrap()
                                    .counters_mut(Reader::Outside)
                                    .insert(CounterType::Plus1Plus1, 2);
                                runner.state_mut().layers_dirty.mark_full();
                            }
                            Case::SourceLeaves => {
                                engine::game::zones::move_to_zone(
                                    runner.state_mut(),
                                    ian,
                                    Zone::Graveyard,
                                    &mut events,
                                );
                            }
                            Case::TargetLeaves => {
                                engine::game::zones::move_to_zone(
                                    runner.state_mut(),
                                    victim,
                                    Zone::Exile,
                                    &mut events,
                                );
                            }
                            _ => {}
                        }
                    }
                    GameAction::PassPriority
                }
                WaitingFor::OrderTriggers { triggers, .. } => GameAction::OrderTriggers {
                    order: (0..triggers.len()).collect(),
                },
                WaitingFor::TriggerTargetSelection {
                    target_slots,
                    selection,
                    ..
                } => {
                    assert!(!target_chosen, "only one chosen target");
                    assert_eq!(target_slots.len(), 1);
                    let target = match case {
                        Case::SelfTwice => TargetRef::Player(P0),
                        Case::TargetLeaves => TargetRef::Object(victim),
                        _ => TargetRef::Player(p2),
                    };
                    assert!(
                        target_slots[selection.current_slot]
                            .legal_targets
                            .contains(&target),
                        "{case:?}"
                    );
                    target_chosen = true;
                    GameAction::ChooseTarget {
                        target: Some(target),
                    }
                }
                WaitingFor::OptionalEffectChoice { player: P0, .. } => {
                    assert!(!choice, "one choice covers both portions");
                    choice = true;
                    GameAction::DecideOptionalEffect {
                        accept: !matches!(case, Case::Decline),
                    }
                }
                other => panic!("unexpected prompt {case:?}: {other:?}"),
            };
            events.extend(runner.act(action).expect("legal action").events);
        }
        assert!(runner.state().stack.is_empty(), "{case:?}");
        assert_eq!(target_chosen, !matches!(case, Case::Unmodified), "{case:?}");
        assert_eq!(
            choice,
            !matches!(
                case,
                Case::Unmodified | Case::RemoveCounter | Case::TargetLeaves
            ),
            "{case:?}"
        );
        let expected = match case {
            Case::Opponent | Case::SourceLeaves => [3, 0, 3, 0],
            Case::SelfTwice => [6, 0, 0, 0],
            Case::LivePowerChanges => [4, 0, 4, 0],
            _ => [0, 0, 0, 0],
        };
        let lost = [P0, P1, p2, p3].map(|p| initial[p.0 as usize] - runner.life(p));
        assert_eq!(lost, expected, "{case:?}");
        let damage = events
            .iter()
            .filter_map(|e| match e {
                GameEvent::DamageDealt {
                    source_id,
                    amount,
                    damage_batch_id,
                    is_combat: false,
                    ..
                } if *source_id == ian => Some((*amount, *damage_batch_id.get())),
                _ => None,
            })
            .collect::<Vec<_>>();
        assert_eq!(
            damage.iter().map(|(amount, _)| *amount).sum::<u32>(),
            expected.iter().sum::<i32>() as u32,
            "{case:?}"
        );
        if matches!(
            case,
            Case::Opponent | Case::SourceLeaves | Case::LivePowerChanges
        ) {
            assert_eq!(damage.len(), 2, "{case:?}");
            assert_eq!(
                damage[0].1, damage[1].1,
                "two portions must share one damage batch"
            );
        }
    }
}
