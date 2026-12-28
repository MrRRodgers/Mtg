//! CR 106.4, CR 202.3, CR 602.2b and CR 608.2c: Glissa Sunseeker's
//! target is an artifact. The comparison to *unspent* mana is a resolution
//! condition, not a cost or a target-legality restriction. Count the ability
//! controller's current pool (all colors and colorless), not mana produced
//! this turn, the artifact's controller's pool, or the original pool.

use engine::ai_support::legal_actions_full;
use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::ability::TargetRef;
use engine::types::actions::GameAction;
use engine::types::game_state::{CastPaymentMode, WaitingFor};
use engine::types::identifiers::ObjectId;
use engine::types::mana::{ManaColor, ManaCost, ManaType, ManaUnit};
use engine::types::phase::Phase;
use engine::types::zones::Zone;

const GLISSA: &str = "First strike\n{T}: Destroy target artifact if its mana value is equal to the amount of unspent mana you have.";
const MIND_STONE: &str = "{T}: Add {C}.\n{1}, {T}, Sacrifice this artifact: Draw a card.";

fn units(colors: &[ManaType]) -> Vec<ManaUnit> {
    colors
        .iter()
        .map(|color| ManaUnit::new(*color, ObjectId(0), false, vec![]))
        .collect()
}

/// Resolve a genuine activated ability through the public action pipeline,
/// optionally adding one mana after announcement while it is on the stack.
fn check_glissa(pool: &[ManaType], add_after_announcement: bool, expected: Zone) {
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    scenario.with_mana_pool(P0, units(pool));
    // The target's controller having exactly two mana must not matter.
    scenario.with_mana_pool(P1, units(&[ManaType::Blue, ManaType::Colorless]));
    let glissa = scenario
        .add_creature_from_oracle(P0, "Glissa Sunseeker", 3, 2, GLISSA)
        .as_legendary()
        .id();
    let stone = scenario
        .add_artifact_from_oracle(P1, "Mind Stone", MIND_STONE)
        .with_mana_cost(ManaCost::generic(2))
        .id();
    // With one legal object the engine may auto-select it. Add an independent
    // alternative to exercise the actual target prompt and prove the mana
    // comparison does not filter the legal targets during announcement.
    let other = scenario
        .add_artifact_from_oracle(P1, "Other artifact", "")
        .with_mana_cost(ManaCost::generic(5))
        .id();
    let land = scenario.add_basic_land(P0, ManaColor::Green);
    let mut runner = scenario.build();

    runner
        .act(GameAction::ActivateAbility {
            source_id: glissa,
            ability_index: 0,
            payment_mode: CastPaymentMode::Auto,
        })
        .expect("Glissa can activate even when the mana values currently differ");
    let WaitingFor::TargetSelection { selection, .. } = &runner.state().waiting_for else {
        panic!(
            "expected target choice with two artifacts: {:?}",
            runner.state().waiting_for
        );
    };
    assert!(selection
        .current_legal_targets
        .contains(&TargetRef::Object(stone)));
    assert!(selection
        .current_legal_targets
        .contains(&TargetRef::Object(other)));
    runner
        .act(GameAction::ChooseTarget {
            target: Some(TargetRef::Object(stone)),
        })
        .expect("the mana-value comparison must not restrict target choice");
    assert_eq!(
        runner.state().stack.len(),
        1,
        "ability is awaiting resolution"
    );
    assert!(
        runner.state().objects[&glissa].tapped,
        "the tap cost is paid"
    );

    if add_after_announcement {
        let (_, _, grouped) = legal_actions_full(runner.state());
        let action = grouped
            .get(&land)
            .into_iter()
            .flatten()
            .find(|action| matches!(action, GameAction::TapLandForMana { .. }))
            .expect("the controller can add mana before resolution")
            .clone();
        runner.act(action).expect("tap the land");
    }

    runner.resolve_top();
    assert!(runner.state().stack.is_empty(), "Glissa ability settled");
    assert_eq!(runner.state().objects[&stone].zone, expected);
    assert_eq!(
        runner.state().players[0].mana_pool.total(),
        pool.len() + usize::from(add_after_announcement),
        "the tap ability is not a mana payment"
    );
}

#[test]
fn glissa_counts_all_mana_and_requires_exact_equality() {
    check_glissa(
        &[ManaType::Red, ManaType::Colorless],
        false,
        Zone::Graveyard,
    );
    check_glissa(&[ManaType::Red], false, Zone::Battlefield);
    check_glissa(
        &[ManaType::Red, ManaType::Blue, ManaType::Colorless],
        false,
        Zone::Battlefield,
    );
}

#[test]
fn glissa_reads_mana_at_resolution_not_announcement() {
    check_glissa(&[ManaType::Colorless], true, Zone::Graveyard);
    check_glissa(
        &[ManaType::Red, ManaType::Colorless],
        true,
        Zone::Battlefield,
    );
}
