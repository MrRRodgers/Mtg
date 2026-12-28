use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::actions::GameAction;
use engine::types::game_state::WaitingFor;
use engine::types::mana::ManaCost;
use engine::types::phase::Phase;
use engine::types::zones::Zone;

const ORACLE: &str = "Other creatures have \"Whenever this creature attacks, you may have it fight Grothama, All-Devouring.\"\nWhen Grothama leaves the battlefield, each player draws cards equal to the amount of damage dealt to Grothama this turn by sources they controlled.";

#[test]
fn grothama_each_player_draws_only_their_own_damage_total() {
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let grothama = scenario
        .add_creature_from_oracle(P0, "Grothama, All-Devouring", 10, 8, ORACLE)
        .as_legendary()
        .id();
    for n in 0..10 {
        scenario.add_card_to_library_top(P0, &format!("P0 library {n}"));
        scenario.add_card_to_library_top(P1, &format!("P1 library {n}"));
    }
    let first = scenario
        .add_spell_to_hand_from_oracle(
            P0,
            "First Bolt",
            true,
            "First Bolt deals 3 damage to any target.",
        )
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let second = scenario
        .add_spell_to_hand_from_oracle(
            P1,
            "Second Bolt",
            true,
            "Second Bolt deals 5 damage to any target.",
        )
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let mut r = scenario.build();
    r.cast(first).target_object(grothama).resolve();
    if matches!(r.state().waiting_for, WaitingFor::Priority { player } if player == P0) {
        r.act(GameAction::PassPriority).expect("P0 passes to P1");
    }
    assert!(matches!(r.state().waiting_for, WaitingFor::Priority { player } if player == P1));
    r.cast(second).target_object(grothama).resolve();
    for _ in 0..32 {
        match &r.state().waiting_for {
            WaitingFor::Priority { .. } if !r.state().stack.is_empty() => {
                r.act(GameAction::PassPriority).unwrap();
            }
            WaitingFor::OrderTriggers { triggers, .. } => {
                let order = (0..triggers.len()).collect();
                r.act(GameAction::OrderTriggers { order }).unwrap();
            }
            _ => break,
        }
    }
    assert_eq!(r.state().objects[&grothama].zone, Zone::Graveyard);
    assert_eq!(
        r.state().players[0].hand.len(),
        3,
        "P0 draws from its own 3 damage"
    );
    assert_eq!(
        r.state().players[1].hand.len(),
        5,
        "P1 draws from its own 5 damage"
    );
    assert!(r.state().stack.is_empty(), "trigger resolved");
}
