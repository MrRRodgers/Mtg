//! CR 706.2, 706.6, 608.2c/d: Choose one kept result for damage, then
//! create Treasures equal to the other, without a priority window.
use engine::game::object_reads::Reader;
use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::actions::GameAction;
use engine::types::events::GameEvent;
use engine::types::game_state::{GameRng, WaitingFor};
use engine::types::phase::Phase;

const ORACLE: &str = "Roll two d12 and choose one result. Reckless Endeavor deals damage equal to that result to each creature. Then create a number of Treasure tokens equal to the other result.";

fn verify(seed: u64, index: usize, barbarian: bool) -> (u8, u8) {
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let own = scenario.add_creature(P0, "My Giant", 20, 20).id();
    let other = scenario.add_creature(P1, "Their Giant", 20, 20).id();
    scenario.add_artifact_from_oracle(P1, "Noncreature Artifact", "");
    if barbarian {
        scenario.add_enchantment_from_oracle(
            P0, "Barbarian Class",
            "If you would roll one or more dice, instead roll that many dice plus one and ignore the lowest roll.",
        );
    }
    let spell = scenario
        .add_spell_to_hand_from_oracle(P0, "Reckless Endeavor", false, ORACLE)
        .id();
    let mut runner = scenario.build();
    {
        let mut committed = runner.cast(spell).commit();
        let state = committed.state_mut();
        state.rng_seed = seed;
        state.rng = GameRng::seed_from_u64(seed);
    }
    let mut rolls = Vec::new();
    for _ in 0..10 {
        match runner.state().waiting_for {
            WaitingFor::ChooseOneOfBranch { .. } => break,
            WaitingFor::Priority { .. } => {
                let events = runner.act(GameAction::PassPriority).expect("pass priority");
                rolls.extend(events.events.iter().filter_map(|event| match event {
                    GameEvent::DieRolled {
                        sides: 12,
                        result: Some(value),
                        ..
                    } => Some(*value),
                    _ => None,
                }));
            }
            ref other => panic!("unexpected decision before dice assignment: {other:?}"),
        }
    }
    assert_eq!(rolls.len(), 2, "two kept rolls, never an ignored die");
    let (damage, treasures) = (rolls[index], rolls[1 - index]);
    match &runner.state().waiting_for {
        WaitingFor::ChooseOneOfBranch {
            player,
            branches,
            branch_descriptions,
            ..
        } => {
            assert_eq!(*player, P0);
            assert_eq!(branches.len(), 2);
            assert!(branch_descriptions[index].contains(&format!("Deal {damage} damage")));
            assert!(branch_descriptions[index].contains(&format!("create {treasures} Treasure")));
        }
        other => panic!("expected a resolution choice: {other:?}"),
    }
    for id in [own, other] {
        assert_eq!(
            runner.state().objects[&id].damage_marked(Reader::Outside),
            0
        );
    }
    let life_before = runner
        .state()
        .players
        .iter()
        .map(|p| p.life)
        .collect::<Vec<_>>();
    runner
        .act(GameAction::ChooseBranch { index })
        .expect("assign a roll");
    for id in [own, other] {
        assert_eq!(
            runner.state().objects[&id].damage_marked(Reader::Outside),
            u32::from(damage)
        );
    }
    let state = runner.state();
    assert_eq!(
        state.players.iter().map(|p| p.life).collect::<Vec<_>>(),
        life_before
    );
    let tokens = state
        .battlefield
        .iter()
        .map(|id| &state.objects[id])
        .filter(|obj| obj.is_token && obj.card_types.subtypes.iter().any(|t| t == "Treasure"))
        .collect::<Vec<_>>();
    assert_eq!(tokens.len(), usize::from(treasures));
    assert!(tokens.iter().all(|obj| obj.controller == P0 && !obj.tapped));
    assert!(
        state.stack.is_empty(),
        "both effects finish before priority returns"
    );
    (rolls[0], rolls[1])
}

#[test]
fn reckless_endeavor_both_choices_assign_exact_kept_results() {
    let mut found_unequal = false;
    let mut found_equal = false;
    // Both choices from the same seeded rolls, including equal results.
    for seed in 1..=50 {
        let first = verify(seed, 0, false);
        assert_eq!(verify(seed, 1, false), first);
        found_unequal |= first.0 != first.1;
        found_equal |= first.0 == first.1;
        if found_unequal && found_equal {
            break;
        }
    }
    assert!(found_equal && found_unequal);
}

#[test]
fn reckless_endeavor_ignores_barbarian_class_extra_roll() {
    verify(15, 0, true);
    verify(15, 1, true);
}
