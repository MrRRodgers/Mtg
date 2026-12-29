use engine::game::combat::{build_declare_attackers_waiting_for, AttackTarget};
use engine::game::effects::attach::attach_to_player;
use engine::game::layers::evaluate_layers;
use engine::game::scenario::{GameRunner, GameScenario, P0, P1};
use engine::game::trigger_index::reindex_object_triggers;
use engine::types::ability::TargetRef;
use engine::types::actions::GameAction;
use engine::types::format::FormatConfig;
use engine::types::game_state::WaitingFor;
use engine::types::identifiers::ObjectId;
use engine::types::keywords::Keyword;
use engine::types::phase::Phase;
use engine::types::player::PlayerId;

const P2: PlayerId = PlayerId(2);
const P3: PlayerId = PlayerId(3);
const ORACLE: &str = "Enchant player\nWhenever a player attacks enchanted player with one or more creatures, that attacking player may tap or untap target permanent of their choice.";

fn setup(defender: PlayerId) -> (GameRunner, ObjectId, ObjectId, ObjectId) {
    let mut scenario = GameScenario::new_with_format(FormatConfig::commander(), 4, 42);
    scenario.at_phase(Phase::DeclareAttackers);
    let curse = scenario
        .add_creature(P0, "Curse of Inertia", 0, 0)
        .as_enchantment()
        .with_subtypes(vec!["Aura", "Curse"])
        .from_oracle_text_with_keywords(&["Enchant"], ORACLE)
        .id();
    let first = scenario.add_creature(P2, "First attacker", 2, 2).id();
    let second = scenario.add_creature(P2, "Second attacker", 2, 2).id();
    let hexproof = scenario
        .add_creature(P0, "Invisible Stalker", 1, 1)
        .with_keyword(Keyword::Hexproof)
        .id();
    for player in [P0, P1, P2, P3] {
        for _ in 0..10 {
            scenario.add_card_to_library_top(player, "Island");
        }
    }
    let mut runner = scenario.build();
    attach_to_player(runner.state_mut(), curse, P1);
    evaluate_layers(runner.state_mut());
    reindex_object_triggers(runner.state_mut(), curse);
    runner.state_mut().active_player = P2;
    runner.state_mut().priority_player = P2;
    runner.state_mut().waiting_for = build_declare_attackers_waiting_for(runner.state(), P2);
    runner
        .declare_attackers(&[
            (first, AttackTarget::Player(defender)),
            (second, AttackTarget::Player(defender)),
        ])
        .expect("declare both attackers");
    (runner, curse, first, hexproof)
}

#[test]
fn curse_of_inertia_attack_on_unenchanted_player_does_not_trigger() {
    let (runner, curse, _, _) = setup(P3);
    assert!(!matches!(
        runner.state().waiting_for,
        WaitingFor::TriggerTargetSelection { .. }
    ));
    assert!(!runner
        .state()
        .stack
        .iter()
        .any(|entry| entry.source_id == curse));
}

#[test]
fn curse_of_inertia_attacker_chooses_target_and_tap_or_untap() {
    for choice in [Some(0), Some(1), None] {
        let (mut runner, curse, attacker, hexproof) = setup(P1);
        let target = if choice == Some(1) {
            attacker
        } else {
            hexproof
        };
        let WaitingFor::TriggerTargetSelection {
            player,
            trigger_controller,
            target_slots,
            selection,
            ..
        } = &runner.state().waiting_for
        else {
            panic!(
                "expected the single Curse target prompt, got {:?}",
                runner.state().waiting_for
            );
        };
        assert_eq!(*player, P2, "attacking player announces the target");
        assert_eq!(
            *trigger_controller,
            Some(P0),
            "Curse controller controls the ability"
        );
        assert_eq!(target_slots.len(), 1);
        let slot = &target_slots[selection.current_slot];
        assert_eq!(slot.chooser, Some(P2));
        assert!(
            slot.legal_targets.contains(&TargetRef::Object(hexproof)),
            "Curse controller's own hexproof creature is legal despite another player choosing"
        );
        assert!(slot.legal_targets.contains(&TargetRef::Object(attacker)));
        runner
            .act(GameAction::ChooseTarget {
                target: Some(TargetRef::Object(target)),
            })
            .expect("attacker's target is accepted");
        assert_eq!(
            runner
                .state()
                .stack
                .iter()
                .filter(|entry| entry.source_id == curse)
                .count(),
            1,
            "two creatures attacking one player yield one trigger"
        );
        let entry = runner
            .state()
            .stack
            .iter()
            .find(|entry| entry.source_id == curse)
            .expect("Curse on stack");
        assert_eq!(entry.controller, P0);
        assert_eq!(runner.state().objects[&target].tapped, choice == Some(1));
        runner.resolve_top();
        assert!(
            matches!(
                runner.state().waiting_for,
                WaitingFor::OptionalEffectChoice { player: P2, .. }
            ),
            "attacker decides whether to use the effect"
        );
        runner
            .act(GameAction::DecideOptionalEffect {
                accept: choice.is_some(),
            })
            .expect("optional choice accepted");
        if let Some(index) = choice {
            let WaitingFor::ChooseOneOfBranch {
                player,
                controller,
                branches,
                ..
            } = &runner.state().waiting_for
            else {
                panic!(
                    "expected direction choice, got {:?}",
                    runner.state().waiting_for
                );
            };
            assert_eq!(*player, P2);
            assert_eq!(*controller, P0);
            assert_eq!(branches.len(), 2);
            runner
                .act(GameAction::ChooseBranch { index })
                .expect("attacker's direction accepted");
        }
        assert_eq!(runner.state().objects[&target].tapped, choice == Some(0));
        assert!(!runner
            .state()
            .stack
            .iter()
            .any(|entry| entry.source_id == curse));
    }
}
