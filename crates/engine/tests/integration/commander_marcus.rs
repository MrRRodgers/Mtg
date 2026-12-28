use engine::game::combat::AttackTarget;
use engine::game::object_reads::Reader;
use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::actions::GameAction;
use engine::types::counter::CounterType;
use engine::types::game_state::WaitingFor;
use engine::types::phase::Phase;
use engine::types::player::PlayerId;

const MARCUS: &str = "Vigilance, trample\nWhenever a creature you control deals combat damage to a player, draw a card if that creature has a +1/+1 counter on it. If it doesn't, put a +1/+1 counter on it.";

#[test]
fn marcus_separates_each_damaging_creatures_counter_state_and_double_strike_steps() {
    let p2 = PlayerId(2);
    let p3 = PlayerId(3);
    for active in [P0, P1] {
        let mut scenario = GameScenario::new_n_player(4, 42);
        scenario.at_phase(Phase::PreCombatMain);
        scenario.with_library_top(P0, &["One", "Two", "Three", "Four", "Five", "Six"]);
        let marcus = scenario
            .add_creature_from_oracle(P0, "Marcus, Mutant Mayor", 4, 4, MARCUS)
            .id();
        // Deliberately seed the watcher with counters: a wrongly source-scoped
        // predicate would draw for every attacker, including the counterless ones.
        scenario.with_counter(marcus, CounterType::Plus1Plus1, 2);
        let a = scenario
            .add_creature(active, "Already countered attacker", 2, 2)
            .id();
        scenario.with_counter(a, CounterType::Plus1Plus1, 1);
        let b = scenario.add_creature(active, "Plain attacker", 2, 2).id();
        let c = scenario
            .add_creature_from_oracle(active, "Double-strike attacker", 2, 2, "Double strike")
            .id();
        let d = scenario.add_creature(active, "Nonattacker", 2, 2).id();
        let e = scenario.add_creature(active, "Blocked attacker", 2, 2).id();
        let blocker = scenario.add_creature(p3, "Wall", 0, 8).id();
        let mut runner = scenario.build();
        runner.state_mut().active_player = active;
        runner.advance_to_combat();
        let mark = runner.state().players[P0.0 as usize].hand.len();
        let defender = if active == P0 { P1 } else { P0 };
        runner
            .declare_attackers(&[
                (a, AttackTarget::Player(defender)),
                (b, AttackTarget::Player(p2)),
                (c, AttackTarget::Player(p3)),
                (e, AttackTarget::Player(p3)),
            ])
            .expect("legal four-player declaration");
        for _ in 0..150 {
            if matches!(
                runner.state().phase,
                Phase::EndCombat | Phase::PostCombatMain
            ) {
                break;
            }
            match &runner.state().waiting_for {
                WaitingFor::DeclareBlockers { player, .. } => {
                    let blocks = if *player == p3 {
                        vec![(blocker, e)]
                    } else {
                        vec![]
                    };
                    runner.declare_blockers(&blocks).expect("declare blockers");
                }
                WaitingFor::Priority { .. } => {
                    runner.act(GameAction::PassPriority).expect("pass priority");
                }
                WaitingFor::OrderTriggers { triggers, .. } => {
                    runner
                        .act(GameAction::OrderTriggers {
                            order: (0..triggers.len()).collect(),
                        })
                        .expect("order triggers");
                }
                other => panic!("unexpected prompt {other:?}"),
            }
        }
        assert!(matches!(
            runner.state().phase,
            Phase::EndCombat | Phase::PostCombatMain
        ));
        assert!(
            runner.life(p2) < 20 && runner.life(p3) < 20,
            "actual combat damage"
        );
        let count = |object| {
            runner
                .state()
                .objects
                .get(&object)
                .unwrap()
                .counters(Reader::Outside)
                .get(&CounterType::Plus1Plus1)
                .copied()
                .unwrap_or(0)
        };
        if active == P0 {
            assert_eq!(runner.state().players[P0.0 as usize].hand.len() - mark, 2, "countered attacker and second strike draw; first strike of fresh attacker places counter");
            assert_eq!(
                [
                    count(a),
                    count(b),
                    count(c),
                    count(d),
                    count(e),
                    count(marcus)
                ],
                [1, 1, 1, 0, 0, 2]
            );
        } else {
            assert_eq!(
                runner.state().players[P0.0 as usize].hand.len(),
                mark,
                "opponent damage does not trigger"
            );
            assert_eq!(
                [
                    count(a),
                    count(b),
                    count(c),
                    count(d),
                    count(e),
                    count(marcus)
                ],
                [1, 0, 0, 0, 0, 2]
            );
        }
    }
}
