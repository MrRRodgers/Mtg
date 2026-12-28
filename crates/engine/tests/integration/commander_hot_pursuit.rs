use engine::game::combat::AttackTarget;
use engine::game::filter::{matches_target_filter, FilterContext};
use engine::game::layers::evaluate_layers;
use engine::game::scenario::{GameRunner, GameScenario, P0, P1};
use engine::types::ability::{FilterProp, TargetFilter, TargetRef, TypedFilter};
use engine::types::actions::GameAction;
use engine::types::game_state::WaitingFor;
use engine::types::identifiers::ObjectId;
use engine::types::keywords::Keyword;
use engine::types::mana::ManaCost;
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
use engine::types::zones::Zone;

const ORACLE: &str = "When this enchantment enters, suspect target creature an opponent controls. As long as this enchantment remains on the battlefield, that creature is also goaded.\nAt the beginning of combat on your turn, if two or more players have lost the game, gain control of all goaded and/or suspected creatures until end of turn. Untap them. They gain haste until end of turn.";

fn goaded(r: &GameRunner, id: ObjectId) -> bool {
    matches_target_filter(
        r.state(),
        id,
        &TargetFilter::Typed(TypedFilter::creature().properties(vec![FilterProp::Goaded])),
        &FilterContext::neutral(),
    )
}

#[test]
fn hot_pursuit_cast_suspects_and_goad_lasts_exactly_while_source_present() {
    for leave_before_resolution in [false, true] {
        let mut s = GameScenario::new_n_player(4, 42);
        s.at_phase(Phase::PreCombatMain);
        let hot = s
            .add_enchantment_to_hand_from_oracle(P0, "Hot Pursuit", ORACLE)
            .with_mana_cost(ManaCost::generic(0))
            .id();
        let own = s.add_creature(P0, "Own creature", 1, 1).id();
        let target = s.add_creature(P1, "Enemy creature", 1, 1).id();
        let other = s.add_creature(PlayerId(2), "Bystander", 1, 1).id();
        let mut r = s.build();
        drop(r.cast(hot).commit());
        let mut chose = false;
        let mut moved = false;
        for _ in 0..100 {
            match &r.state().waiting_for {
                WaitingFor::Priority { .. } if r.state().stack.is_empty() && chose => break,
                WaitingFor::Priority { .. } => {
                    if chose && leave_before_resolution && !moved {
                        engine::game::zones::move_to_zone(
                            r.state_mut(),
                            hot,
                            Zone::Graveyard,
                            &mut Vec::new(),
                        );
                        moved = true;
                    }
                    r.act(GameAction::PassPriority).unwrap();
                }
                WaitingFor::TriggerTargetSelection {
                    target_slots,
                    selection,
                    ..
                } => {
                    let legal = &target_slots[selection.current_slot].legal_targets;
                    assert!(legal.contains(&TargetRef::Object(target)));
                    assert!(legal.contains(&TargetRef::Object(other)));
                    assert!(!legal.contains(&TargetRef::Object(own)));
                    r.act(GameAction::ChooseTarget {
                        target: Some(TargetRef::Object(target)),
                    })
                    .unwrap();
                    chose = true;
                }
                WaitingFor::OrderTriggers { triggers, .. } => {
                    r.act(GameAction::OrderTriggers {
                        order: (0..triggers.len()).collect(),
                    })
                    .unwrap();
                }
                x => panic!("unexpected {x:?}"),
            }
        }
        assert!(chose && r.state().stack.is_empty());
        assert!(r.state().objects[&target].is_suspected);
        assert!(!r.state().objects[&other].is_suspected);
        assert_eq!(goaded(&r, target), !leave_before_resolution);
        if !leave_before_resolution {
            // Ordinary temporary goad uses goaded_by; the printed duration must
            // instead use the source-bound static and not expire next turn.
            assert!(r.state().objects[&target].goaded_by.is_empty());
            engine::game::zones::move_to_zone(r.state_mut(), hot, Zone::Graveyard, &mut Vec::new());
            evaluate_layers(r.state_mut());
            assert!(!goaded(&r, target));
            assert!(r.state().objects[&target].is_suspected);
        }
    }
}

#[test]
fn hot_pursuit_two_lost_seats_required_and_union_includes_already_owned_creatures() {
    for (lost, active) in [(0, P0), (1, P0), (2, P1), (2, P0)] {
        let mut s = GameScenario::new_n_player(4, 42);
        s.at_phase(Phase::PreCombatMain);
        s.add_enchantment_from_oracle(P0, "Hot Pursuit", ORACLE);
        let goad = s.add_creature(P1, "Goad only", 1, 2).id();
        let suspect = s.add_creature(P1, "Suspect only", 1, 2).id();
        let both = s.add_creature(P1, "Both", 1, 2).id();
        let own = s.add_creature(P0, "Own suspect", 1, 2).id();
        let plain = s.add_creature(P1, "Plain", 1, 2).id();
        for seat in [P0, P1, PlayerId(2), PlayerId(3)] {
            s.with_library_top(seat, &["Draw one", "Draw two", "Draw three"]);
        }
        let mut r = s.build();
        r.state_mut().active_player = active;
        for id in [goad, both] {
            r.state_mut()
                .objects
                .get_mut(&id)
                .unwrap()
                .goaded_by
                .insert(P0);
        }
        for id in [suspect, both, own] {
            r.state_mut().objects.get_mut(&id).unwrap().is_suspected = true;
        }
        for id in [goad, suspect, both, own, plain] {
            r.state_mut().objects.get_mut(&id).unwrap().tapped = true;
        }
        r.state_mut().layers_dirty.mark_full();
        evaluate_layers(r.state_mut());
        for seat in [PlayerId(2), PlayerId(3)].into_iter().take(lost) {
            r.act(GameAction::Concede { player_id: seat }).unwrap();
        }
        assert_eq!(r.state().eliminated_players.len(), lost);
        r.advance_to_phase(Phase::BeginCombat);
        let should = lost == 2 && active == P0;
        for _ in 0..40 {
            match &r.state().waiting_for {
                WaitingFor::Priority { .. } if r.state().stack.is_empty() => break,
                WaitingFor::Priority { .. } => {
                    r.act(GameAction::PassPriority).unwrap();
                }
                WaitingFor::OrderTriggers { triggers, .. } => {
                    r.act(GameAction::OrderTriggers {
                        order: (0..triggers.len()).collect(),
                    })
                    .unwrap();
                }
                x => panic!("unexpected {x:?}"),
            }
        }
        assert_eq!(r.state().phase, Phase::BeginCombat);
        for id in [goad, suspect, both, own] {
            let obj = &r.state().objects[&id];
            assert_eq!(
                obj.controller,
                if should || id == own { P0 } else { P1 },
                "{lost} {active:?} {id:?}"
            );
            assert_eq!(obj.tapped, !should);
            assert_eq!(obj.has_keyword(&Keyword::Haste), should);
        }
        assert_eq!(r.state().objects[&plain].controller, P1);
        assert!(r.state().objects[&plain].tapped);
        assert!(!r.state().objects[&plain].has_keyword(&Keyword::Haste));
        if should {
            r.advance_to_combat();
            r.declare_attackers(&[
                (goad, AttackTarget::Player(P1)),
                (suspect, AttackTarget::Player(P1)),
                (both, AttackTarget::Player(P1)),
                (own, AttackTarget::Player(P1)),
            ])
            .unwrap();
            for _ in 0..100 {
                match &r.state().waiting_for {
                    WaitingFor::Priority { .. } if r.state().active_player == P1 => break,
                    WaitingFor::Priority { .. } => {
                        r.act(GameAction::PassPriority).unwrap();
                    }
                    WaitingFor::DeclareBlockers { .. } => {
                        r.declare_blockers(&[]).unwrap();
                    }
                    x => panic!("unexpected {x:?}"),
                }
            }
            assert_eq!(r.state().active_player, P1);
            for id in [goad, suspect, both, own] {
                let obj = &r.state().objects[&id];
                assert_eq!(obj.controller, if id == own { P0 } else { P1 });
                assert!(!obj.has_keyword(&Keyword::Haste));
            }
        }
    }
}
