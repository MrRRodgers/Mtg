//! Only tests the target declaration foundation. Mixed simultaneous
//! sacrifice/return still needs a separate replacement-aware implementation.
use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::ability::TargetRef;
use engine::types::actions::GameAction;
use engine::types::game_state::{CastPaymentMode, WaitingFor};
use engine::types::phase::Phase;

#[test]
fn goblin_welder_graveyard_owner_is_the_controller_of_artifact_not_its_owner() {
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let welder = scenario.add_creature_from_oracle(P0, "Goblin Welder", 1, 1,
        "{T}: Choose target artifact a player controls and target artifact card in that player's graveyard. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield."
    ).id();
    // A player controls an artifact someone else owns: only their graveyard can be chosen.
    let stolen = scenario
        .add_artifact_from_oracle(P0, "Stolen Artifact", "")
        .controlled_by(P1)
        .id();
    scenario.add_artifact_from_oracle(P0, "Other Artifact", "");
    let wrong = scenario
        .add_artifact_to_graveyard(P0, "Wrong Graveyard")
        .id();
    let right = scenario
        .add_artifact_to_graveyard(P1, "Right Graveyard")
        .id();
    let mut runner = scenario.build();
    runner
        .act(GameAction::ActivateAbility {
            source_id: welder,
            ability_index: 0,
            payment_mode: CastPaymentMode::Auto,
        })
        .expect("ability can be announced with two legal target slots");
    assert!(matches!(
        runner.state().waiting_for,
        WaitingFor::TargetSelection { .. }
    ));
    runner
        .act(GameAction::ChooseTarget {
            target: Some(TargetRef::Object(stolen)),
        })
        .expect("choose opponent-controlled artifact");
    assert!(matches!(
        runner.state().waiting_for,
        WaitingFor::TargetSelection { .. }
    ));
    assert!(
        runner
            .act(GameAction::ChooseTarget {
                target: Some(TargetRef::Object(wrong))
            })
            .is_err(),
        "the artifact owner's graveyard is not legal"
    );
    runner
        .act(GameAction::ChooseTarget {
            target: Some(TargetRef::Object(right)),
        })
        .expect("the controller's graveyard is legal");
    assert_eq!(
        runner.state().stack.len(),
        1,
        "the activation was committed"
    );
    // Stop before resolution; the mixed replacement-aware operation is not implemented here.
}
