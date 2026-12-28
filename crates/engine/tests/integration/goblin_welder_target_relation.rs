//! CR 701.21a and CR 608.2c: linked targets and one simultaneous exchange.
use engine::ai_support::legal_actions_full;
use engine::game::scenario::{GameRunner, GameScenario, P0, P1};
use engine::types::ability::TargetRef;
use engine::types::actions::GameAction;
use engine::types::events::GameEvent;
use engine::types::game_state::{CastPaymentMode, WaitingFor};
use engine::types::identifiers::ObjectId;
use engine::types::phase::Phase;
use engine::types::zones::Zone;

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
    let (actions, _, _) = legal_actions_full(runner.state());
    assert!(actions.iter().any(|action| matches!(action, GameAction::ChooseTarget { target: Some(TargetRef::Object(id)) } if *id == right)));
    assert!(!actions.iter().any(|action| matches!(action, GameAction::ChooseTarget { target: Some(TargetRef::Object(id)) } if *id == wrong)));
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
    let events = resolve_top_events(&mut runner);
    assert_eq!(runner.state().objects[&stolen].zone, Zone::Graveyard);
    assert_eq!(runner.state().objects[&right].zone, Zone::Battlefield);
    assert_eq!(runner.state().objects[&right].controller, P1);
    assert_eq!(runner.state().objects[&wrong].zone, Zone::Graveyard);
    assert!(events.iter().any(|event| matches!(event,
        GameEvent::PermanentSacrificed { object_id, player_id, .. }
            if *object_id == stolen && *player_id == P1)));
}

fn resolve_top_events(runner: &mut GameRunner) -> Vec<GameEvent> {
    let initial = runner.state().stack.len();
    let mut events = Vec::new();
    for _ in 0..12 {
        if runner.state().stack.len() < initial
            || !matches!(runner.state().waiting_for, WaitingFor::Priority { .. })
        {
            break;
        }
        events.extend(
            runner
                .act(GameAction::PassPriority)
                .expect("resolve current action")
                .events,
        );
    }
    events
}

const WELDER: &str = "{T}: Choose target artifact a player controls and target artifact card in that player's graveyard. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield.";

fn setup(
    response: Option<&str>,
    redirect: bool,
) -> (GameRunner, ObjectId, ObjectId, ObjectId, Option<ObjectId>) {
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let welder = scenario
        .add_creature_from_oracle(P0, "Goblin Welder", 1, 1, WELDER)
        .id();
    let sacrificed = scenario
        .add_artifact_from_oracle(P0, "Borrowed artifact", "")
        .controlled_by(P1)
        .id();
    let returned = scenario
        .add_artifact_to_graveyard(P1, "Returning artifact")
        .id();
    if redirect {
        scenario.add_enchantment_from_oracle(
            P1,
            "Leyline of the Void",
            "If a card would be put into an opponent's graveyard from anywhere, exile it instead.",
        );
    }
    let response = response.map(|text| {
        scenario
            .add_spell_to_hand_from_oracle(P0, "Response", true, text)
            .id()
    });
    (scenario.build(), welder, sacrificed, returned, response)
}

fn activate(runner: &mut GameRunner, welder: ObjectId, a: ObjectId, b: ObjectId) {
    runner
        .act(GameAction::ActivateAbility {
            source_id: welder,
            ability_index: 0,
            payment_mode: CastPaymentMode::Auto,
        })
        .expect("Welder activation");
    // The singleton linked pair may be auto-selected by the engine. If a
    // target prompt is exposed, answer its actual slot; do not issue a
    // redundant ChooseTarget in the post-activation priority window.
    let expected = [TargetRef::Object(a), TargetRef::Object(b)];
    for _ in 0..2 {
        let WaitingFor::TargetSelection { selection, .. } = &runner.state().waiting_for else {
            break;
        };
        let target = expected[selection.current_slot].clone();
        assert!(selection.current_legal_targets.contains(&target));
        runner
            .act(GameAction::ChooseTarget {
                target: Some(target),
            })
            .expect("linked artifact targets");
    }
    assert_eq!(runner.state().stack.len(), 1);
    let entry = runner.state().stack.back().unwrap();
    assert_eq!(entry.source_id, welder);
    // Mandatory proof: whether manually chosen or auto-selected, the exact
    // two intended targets are frozen on the ability before resolution.
    assert_eq!(
        entry.ability().unwrap().targets.as_slice(),
        expected.as_slice()
    );
    assert!(runner.state().objects[&welder].tapped);
}

#[test]
fn goblin_welder_does_nothing_if_either_target_leaves_its_zone() {
    for (oracle, exile_first) in [
        ("Exile target artifact.", true),
        ("Exile target card from a graveyard.", false),
    ] {
        let (mut runner, welder, a, b, response) = setup(Some(oracle), false);
        activate(&mut runner, welder, a, b);
        let target = if exile_first { a } else { b };
        let _ = runner
            .cast(response.unwrap())
            .target_objects(&[target])
            .commit();
        runner.resolve_top();
        assert_eq!(runner.state().objects[&target].zone, Zone::Exile);
        let events = resolve_top_events(&mut runner);
        assert_eq!(
            runner.state().objects[&a].zone,
            if exile_first {
                Zone::Exile
            } else {
                Zone::Battlefield
            }
        );
        assert_eq!(
            runner.state().objects[&b].zone,
            if exile_first {
                Zone::Graveyard
            } else {
                Zone::Exile
            }
        );
        assert!(!events.iter().any(|event| matches!(event, GameEvent::PermanentSacrificed { object_id, .. } if *object_id == a)));
    }
}

#[test]
fn goblin_welder_rechecks_current_controller_against_graveyard_owner() {
    let (mut runner, welder, a, b, response) = setup(
        Some("Gain control of target artifact until end of turn."),
        false,
    );
    activate(&mut runner, welder, a, b);
    let _ = runner.cast(response.unwrap()).target_objects(&[a]).commit();
    runner.resolve_top();
    assert_eq!(runner.state().objects[&a].controller, P0);
    runner.resolve_top();
    assert_eq!(runner.state().objects[&a].zone, Zone::Battlefield);
    assert_eq!(runner.state().objects[&b].zone, Zone::Graveyard);
}

#[test]
fn goblin_welder_sacrifice_redirect_still_returns_card_and_emits_sacrifice_once() {
    let (mut runner, welder, a, b, _) = setup(None, true);
    activate(&mut runner, welder, a, b);
    let events = resolve_top_events(&mut runner);
    assert_eq!(runner.state().objects[&a].zone, Zone::Exile);
    assert_eq!(runner.state().objects[&b].zone, Zone::Battlefield);
    assert_eq!(
        events
            .iter()
            .filter(|event| matches!(event,
        GameEvent::PermanentSacrificed { object_id, player_id, .. }
            if *object_id == a && *player_id == P1))
            .count(),
        1
    );
}

/// A choice belonging to the returning permanent's own entry replacement
/// must be consulted before either member moves. This isolates simultaneity
/// from UI ordering or an unobservable sequential pair of zone changes.
#[test]
fn goblin_welder_both_members_wait_through_entry_replacement_choice() {
    use engine::types::ability::{
        AbilityDefinition, AbilityKind, Effect, QuantityExpr, ReplacementDefinition,
        ReplacementMode, TargetFilter,
    };
    use engine::types::counter::CounterType;
    use engine::types::replacements::ReplacementEvent;
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let welder = scenario
        .add_creature_from_oracle(P0, "Goblin Welder", 1, 1, WELDER)
        .id();
    let a = scenario
        .add_artifact_from_oracle(P0, "Sacrificed artifact", "")
        .id();
    let b = {
        let mut builder = scenario.add_artifact_to_graveyard(P0, "Optional entry artifact");
        builder.with_replacement_definition(
            ReplacementDefinition::new(ReplacementEvent::Moved)
                .mode(ReplacementMode::Optional { decline: None })
                .valid_card(TargetFilter::SelfRef)
                .destination_zone(Zone::Battlefield)
                .description("enters with a +1/+1 counter".to_string())
                .execute(AbilityDefinition::new(
                    AbilityKind::Spell,
                    Effect::PutCounter {
                        target: TargetFilter::SelfRef,
                        counter_type: CounterType::Plus1Plus1,
                        count: QuantityExpr::Fixed { value: 1 },
                    },
                )),
        );
        builder.id()
    };
    let mut runner = scenario.build();
    activate(&mut runner, welder, a, b);
    let mut events = resolve_top_events(&mut runner);
    assert!(matches!(
        runner.state().waiting_for,
        WaitingFor::ReplacementChoice { player: P0, .. }
    ));
    assert!(runner.state().active_batch_delivery().is_some());
    assert_eq!(
        runner.state().objects[&a].zone,
        Zone::Battlefield,
        "departure must not precede consultation of entry"
    );
    assert_eq!(runner.state().objects[&b].zone, Zone::Graveyard);
    events.extend(
        runner
            .act(GameAction::ChooseReplacement { index: 0 })
            .expect("accept entry replacement")
            .events,
    );
    assert_eq!(runner.state().objects[&a].zone, Zone::Graveyard);
    assert_eq!(runner.state().objects[&b].zone, Zone::Battlefield);
    assert_eq!(
        events
            .iter()
            .filter(|event| matches!(event,
        GameEvent::PermanentSacrificed { object_id, .. } if *object_id == a))
            .count(),
        1
    );
}

#[test]
fn goblin_welder_is_not_activatable_without_a_linked_target_pair() {
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let welder = scenario
        .add_creature_from_oracle(P0, "Goblin Welder", 1, 1, WELDER)
        .id();
    scenario.add_artifact_from_oracle(P0, "Controlled artifact", "");
    scenario.add_artifact_to_graveyard(P1, "Other player's artifact");
    let mut runner = scenario.build();
    let (_, _, grouped) = legal_actions_full(runner.state());
    assert!(!grouped
        .get(&welder)
        .into_iter()
        .flatten()
        .any(|action| matches!(
            action,
            GameAction::ActivateAbility {
                ability_index: 0,
                ..
            }
        )));
    assert!(runner
        .act(GameAction::ActivateAbility {
            source_id: welder,
            ability_index: 0,
            payment_mode: CastPaymentMode::Auto,
        })
        .is_err());
    assert!(!runner.state().objects[&welder].tapped);
}
