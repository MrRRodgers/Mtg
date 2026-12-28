use engine::game::combat::AttackTarget;
use engine::game::object_reads::Reader;
use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::actions::GameAction;
use engine::types::counter::CounterType;
use engine::types::events::GameEvent;
use engine::types::game_state::WaitingFor;
use engine::types::mana::ManaCost;
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
use engine::types::zones::Zone;

const CAIT: &str = "During your turn, Cait has indestructible.\nWhenever Cait attacks, you and defending player each draw a card, then discard a card. Put two +1/+1 counters on Cait if you discarded the card with the greatest mana value among those cards or tied for greatest.";

#[test]
fn cait_actual_attack_draws_both_then_collects_private_discards_and_compares_only_pair() {
    let p2 = PlayerId(2);
    let p3 = PlayerId(3);
    for (own_mv, opp_mv, skip_own, expected) in [
        (5, 2, false, 2),
        (2, 2, false, 2),
        (1, 4, false, 0),
        (0, 0, false, 2),
        (0, 0, true, 0),
    ] {
        let mut scenario = GameScenario::new_n_player(4, 42);
        scenario.at_phase(Phase::PreCombatMain);
        let cait = scenario
            .add_creature_from_oracle(P0, "Cait, Cage Brawler", 1, 1, CAIT)
            .id();
        let own = if skip_own {
            scenario.add_creature_from_oracle(P1, "Maralen of the Mornsong", 2, 3,
                "Players can't draw cards.\nAt the beginning of each player's draw step, that player loses 3 life, searches their library for a card, puts it into their hand, then shuffles.");
            None
        } else {
            let id = scenario
                .add_creature_to_hand(P0, "Own selected card", 2, 2)
                .with_mana_cost(ManaCost::generic(own_mv))
                .id();
            scenario.add_card_to_hand(P0, "Retained own card");
            Some(id)
        };
        let opp = scenario
            .add_creature_to_hand(p2, "Defender selected card", 2, 2)
            .with_mana_cost(ManaCost::generic(opp_mv))
            .id();
        scenario.add_card_to_hand(p2, "Retained defender card");
        scenario.add_card_to_hand(P1, "Uninvolved P1 hand");
        scenario.add_card_to_hand(p3, "Uninvolved P3 hand");
        let _unrelated = scenario
            .add_creature_to_graveyard(P0, "Unrelated large graveyard card", 2, 2)
            .with_mana_cost(ManaCost::generic(20))
            .id();
        for seat in [P0, P1, p2, p3] {
            scenario.with_library_top(seat, &["Drawn card", "Other"]);
        }
        let mut runner = scenario.build();
        runner.advance_to_combat();
        let initial =
            [P0, P1, p2, p3].map(|seat| runner.state().players[seat.0 as usize].hand.len());
        let mut events = runner
            .declare_attackers(&[(cait, AttackTarget::Player(p2))])
            .expect("legal attack on P2")
            .events;
        let mut picks = Vec::new();
        for _ in 0..100 {
            let action = match &runner.state().waiting_for {
                WaitingFor::Priority { .. }
                    if runner.state().stack.is_empty() && !picks.is_empty() =>
                {
                    break
                }
                WaitingFor::Priority { .. } => GameAction::PassPriority,
                WaitingFor::OrderTriggers { triggers, .. } => GameAction::OrderTriggers {
                    order: (0..triggers.len()).collect(),
                },
                WaitingFor::DiscardChoice {
                    player,
                    cards,
                    count,
                    ..
                } => {
                    assert_eq!(*count, 1);
                    assert_eq!(
                        runner.state().players[P0.0 as usize].hand.len(),
                        initial[0] + usize::from(!skip_own),
                        "all draws before choices; no earlier discard"
                    );
                    assert_eq!(
                        runner.state().players[p2.0 as usize].hand.len(),
                        initial[2] + usize::from(!skip_own),
                        "defender has drawn before any choice"
                    );
                    assert_eq!(runner.state().objects[&opp].zone, Zone::Hand);
                    if let Some(own) = own {
                        assert_eq!(
                            runner.state().objects[&own].zone,
                            Zone::Hand,
                            "first pick remains private until defender chooses"
                        );
                    }
                    let pick = if *player == P0 {
                        own.expect("own player eligible")
                    } else {
                        assert_eq!(*player, p2);
                        opp
                    };
                    assert!(cards.contains(&pick));
                    picks.push(*player);
                    GameAction::SelectCards { cards: vec![pick] }
                }
                other => panic!("unexpected prompt {other:?}"),
            };
            events.extend(runner.act(action).expect("action accepted").events);
        }
        assert_eq!(picks, if skip_own { vec![p2] } else { vec![P0, p2] });
        assert!(runner.state().stack.is_empty(), "attack trigger settled");
        assert_eq!(runner.state().objects[&opp].zone, Zone::Graveyard);
        if let Some(own) = own {
            assert_eq!(runner.state().objects[&own].zone, Zone::Graveyard);
        }
        assert_eq!(runner.state().players[P1.0 as usize].hand.len(), initial[1]);
        assert_eq!(runner.state().players[p3.0 as usize].hand.len(), initial[3]);
        assert_eq!(
            runner.state().objects[&cait]
                .counters(Reader::Outside)
                .get(&CounterType::Plus1Plus1)
                .copied()
                .unwrap_or(0),
            expected
        );
        let discards: Vec<_> = events
            .iter()
            .filter_map(|event| match event {
                GameEvent::Discarded {
                    player_id,
                    object_id,
                    ..
                } => Some((*player_id, *object_id)),
                _ => None,
            })
            .collect();
        assert_eq!(
            discards,
            if let Some(own) = own {
                vec![(P0, own), (p2, opp)]
            } else {
                vec![(p2, opp)]
            }
        );
    }
}
