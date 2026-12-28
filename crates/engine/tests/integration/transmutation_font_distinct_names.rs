//! CR 201.2b + 602.2b + 701.21a: the tutor cost requires three
//! controlled artifact tokens with pairwise different names.
use engine::ai_support::legal_actions_full;
use engine::game::scenario::{GameRunner, GameScenario, P0, P1};
use engine::types::actions::GameAction;
use engine::types::game_state::{CastPaymentMode, PayCostKind, WaitingFor};
use engine::types::identifiers::ObjectId;
use engine::types::mana::{ManaType, ManaUnit};
use engine::types::phase::Phase;
use engine::types::zones::Zone;

const FONT: &str = "{T}: Create your choice of a Blood token, a Clue token, or a Food token.\n{3}, {T}, Sacrifice three artifact tokens with different names: Search your library for an artifact card, put it onto the battlefield, then shuffle. Activate only as a sorcery.";

fn setup(with_clue: bool) -> (GameRunner, ObjectId, Vec<ObjectId>, ObjectId) {
    setup_in_phase(with_clue, Phase::PreCombatMain)
}

fn setup_in_phase(
    with_clue: bool,
    phase: Phase,
) -> (GameRunner, ObjectId, Vec<ObjectId>, ObjectId) {
    let mut scenario = GameScenario::new();
    scenario.at_phase(phase);
    scenario.with_mana_pool(
        P0,
        (0..3)
            .map(|_| ManaUnit::new(ManaType::Colorless, ObjectId(0), false, vec![]))
            .collect(),
    );
    let font = scenario
        .add_artifact_from_oracle(P0, "Transmutation Font", FONT)
        .id();
    let mut tokens = vec![
        scenario.add_artifact_from_oracle(P0, "Treasure", "").id(),
        scenario.add_artifact_from_oracle(P0, "Treasure", "").id(),
        scenario.add_artifact_from_oracle(P0, "Food", "").id(),
    ];
    if with_clue {
        tokens.push(scenario.add_artifact_from_oracle(P0, "Clue", "").id());
    }
    let enemy = scenario.add_artifact_from_oracle(P1, "Blood", "").id();
    let not_token = scenario.add_artifact_from_oracle(P0, "Blood", "").id();
    let not_artifact = scenario.add_creature(P0, "Goblin", 1, 1).id();
    let artifact = scenario
        .add_creature_to_library_top(P0, "Artifact Creature", 2, 2)
        .as_artifact_creature()
        .id();
    scenario.add_creature_to_library_top(P0, "Not an Artifact", 2, 2);
    let mut runner = scenario.build();
    for id in tokens.iter().copied().chain([enemy, not_artifact]) {
        runner.state_mut().objects.get_mut(&id).unwrap().is_token = true;
    }
    assert!(!runner.state().objects[&not_token].is_token);
    (runner, font, tokens, artifact)
}

fn activation(font: ObjectId) -> GameAction {
    GameAction::ActivateAbility {
        source_id: font,
        ability_index: 1,
        payment_mode: CastPaymentMode::Auto,
    }
}

#[test]
fn transmutation_font_cannot_pay_with_only_two_different_names() {
    let (mut runner, font, _, _) = setup(false);
    let (_, _, grouped) = legal_actions_full(runner.state());
    assert!(!grouped
        .get(&font)
        .into_iter()
        .flatten()
        .any(|action| matches!(
            action,
            GameAction::ActivateAbility {
                ability_index: 1,
                ..
            }
        )));
    assert!(runner.act(activation(font)).is_err());
    assert!(!runner.state().objects[&font].tapped);
}

#[test]
fn transmutation_font_rejects_duplicate_names_and_tutors_after_valid_payment() {
    let (mut runner, font, tokens, artifact) = setup(true);
    runner
        .act(activation(font))
        .expect("three different names available");
    let WaitingFor::PayCost {
        kind: PayCostKind::Sacrifice,
        choices,
        count: 3,
        ..
    } = &runner.state().waiting_for
    else {
        panic!(
            "expected payment selection, got {:?}",
            runner.state().waiting_for
        );
    };
    assert_eq!(
        choices.len(),
        4,
        "exclude non-tokens, opponent tokens and non-artifacts"
    );
    let (actions, _, _) = legal_actions_full(runner.state());
    assert!(actions
        .iter()
        .any(|action| matches!(action, GameAction::SelectCards { cards } if cards.len() == 3)));
    assert!(actions
        .iter()
        .all(|action| !matches!(action, GameAction::SelectCards { cards }
        if cards.contains(&tokens[0]) && cards.contains(&tokens[1]))));
    assert!(
        runner
            .act(GameAction::SelectCards {
                cards: tokens[..3].to_vec()
            })
            .is_err(),
        "two Treasures and a Food cannot pay"
    );
    assert!(!runner.state().objects[&font].tapped);
    assert!(tokens
        .iter()
        .all(|id| runner.state().objects[id].zone == Zone::Battlefield));
    runner
        .act(GameAction::SelectCards {
            cards: vec![tokens[0], tokens[2], tokens[3]],
        })
        .expect("one Treasure, Food and Clue");
    assert!(runner.state().objects[&font].tapped);
    assert_eq!(runner.state().objects[&tokens[1]].zone, Zone::Battlefield);
    for id in [tokens[0], tokens[2], tokens[3]] {
        assert!(runner
            .state()
            .objects
            .get(&id)
            .is_none_or(|object| object.zone != Zone::Battlefield));
    }
    runner.resolve_top();
    let WaitingFor::SearchChoice {
        cards, count: 1, ..
    } = &runner.state().waiting_for
    else {
        panic!(
            "expected artifact search, got {:?}",
            runner.state().waiting_for
        );
    };
    assert_eq!(cards, &vec![artifact]);
    runner
        .act(GameAction::SelectCards {
            cards: vec![artifact],
        })
        .expect("search artifact");
    assert_eq!(runner.state().objects[&artifact].zone, Zone::Battlefield);
    assert!(runner.state().stack.is_empty());
}

#[test]
fn transmutation_font_tutor_only_at_sorcery_speed_and_token_choice_still_works() {
    let (mut runner, font, _, _) = setup_in_phase(true, Phase::Upkeep);
    assert!(
        runner.act(activation(font)).is_err(),
        "tutor is sorcery speed only"
    );
    let initial = runner.state().battlefield.len();
    runner
        .act(GameAction::ActivateAbility {
            source_id: font,
            ability_index: 0,
            payment_mode: CastPaymentMode::Auto,
        })
        .expect("the first tap ability works at instant speed");
    runner.resolve_top();
    let WaitingFor::ChooseOneOfBranch { branches, .. } = &runner.state().waiting_for else {
        panic!(
            "expected three token choices, got {:?}",
            runner.state().waiting_for
        );
    };
    assert_eq!(branches.len(), 3);
    runner
        .act(GameAction::ChooseBranch { index: 0 })
        .expect("create a Blood token");
    assert_eq!(runner.state().battlefield.len(), initial + 1);
    assert!(runner.state().battlefield.iter().any(|id| {
        let object = &runner.state().objects[id];
        object.is_token && object.controller == P0 && object.name == "Blood"
    }));
}
