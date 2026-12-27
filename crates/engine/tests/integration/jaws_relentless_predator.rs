//! Jaws, Relentless Predator (SLD 2175): Commander-practice regression cases.
//!
//! These tests use the real Oracle wording through the normal parser and game
//! engine. Merely making a card importable is NOT equivalent to supporting it.
//!
//! CR 120.1, 510.2: combat damage has a source and a damaged player.
//! CR 603.2, 603.10a: sacrifices are triggered events with look-back data.
//! CR 111.7: sacrificing an artifact token still creates applicable triggers.
//! CR 701.21: sacrificing is distinct from destroying; neither includes
//! a cost paid by simply tapping a permanent.
//!
//! The negative case deliberately uses an artifact CREATURE as the sacrifice
//! victim: Jaws must not damage anyone for that event.

use engine::game::combat::AttackTarget;
use engine::game::scenario::{GameRunner, GameScenario, P0, P1};
use engine::types::actions::GameAction;
use engine::types::card_type::CoreType;
use engine::types::game_state::{CastPaymentMode, PayCostKind, WaitingFor};
use engine::types::identifiers::ObjectId;
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
use engine::types::zones::Zone;

const P2: PlayerId = PlayerId(2);

const JAWS_ORACLE: &str = "Trample, haste\n\
Whenever Jaws deals combat damage to a player, create that many Blood tokens. \
(They're artifacts with \"{1}, {T}, Discard a card, Sacrifice this token: Draw a card.\")\n\
Whenever a noncreature artifact is sacrificed or destroyed, Jaws deals 1 damage to each opponent.";

const SACRIFICE_OUTLET: &str = "Sacrifice an artifact: You gain 1 life.";

fn add_jaws(scenario: &mut GameScenario) -> ObjectId {
    scenario
        .add_creature_from_oracle(P0, "Jaws, Relentless Predator", 5, 5, JAWS_ORACLE)
        .as_legendary()
        .with_subtypes(vec!["Shark"])
        .id()
}

fn count_blood(runner: &GameRunner) -> usize {
    runner
        .state()
        .battlefield
        .iter()
        .filter_map(|id| runner.state().objects.get(id))
        .filter(|object| {
            object.controller == P0
                && object.zone == Zone::Battlefield
                && object.is_token
                && object.name.eq_ignore_ascii_case("Blood")
        })
        .count()
}

fn drive_to_attackers(runner: &mut GameRunner) {
    for _ in 0..64 {
        match runner.state().waiting_for.clone() {
            WaitingFor::DeclareAttackers { .. } => return,
            WaitingFor::Priority { .. } => {
                runner.act(GameAction::PassPriority).expect("pass combat priority");
            }
            other => panic!("unexpected prompt before declare attackers: {other:?}"),
        }
    }
    panic!("never reached declare attackers");
}

fn drive_until_jaws_combat_trigger(runner: &mut GameRunner, jaws: ObjectId) {
    for _ in 0..128 {
        if runner.state().stack.iter().any(|entry| entry.source_id == jaws) {
            return;
        }
        match runner.state().waiting_for.clone() {
            WaitingFor::Priority { .. } => {
                runner.act(GameAction::PassPriority).expect("pass combat priority");
            }
            WaitingFor::DeclareBlockers { .. } => {
                runner
                    .act(GameAction::DeclareBlockers {
                        assignments: vec![],
                    })
                    .expect("decline blockers");
            }
            WaitingFor::OrderTriggers { triggers, .. } => {
                runner
                    .act(GameAction::OrderTriggers {
                        order: (0..triggers.len()).collect(),
                    })
                    .expect("order simultaneous triggers");
            }
            other => panic!("unexpected prompt while seeking Jaws's combat trigger: {other:?}"),
        }
    }
    panic!("Jaws's combat-damage trigger never reached the stack");
}

#[test]
fn jaws_combat_damage_to_one_player_creates_that_many_blood_tokens() {
    let mut scenario = GameScenario::new_n_player(3, 42);
    scenario.at_phase(Phase::PreCombatMain);
    let jaws = add_jaws(&mut scenario);
    let mut runner = scenario.build();
    let p1_before = runner.life(P1);
    let p2_before = runner.life(P2);
    let blood_before = count_blood(&runner);

    drive_to_attackers(&mut runner);
    runner
        .declare_attackers(&[(jaws, AttackTarget::Player(P1))])
        .expect("Jaws has haste and may attack");
    drive_until_jaws_combat_trigger(&mut runner, jaws);

    assert_eq!(
        runner.life(P1),
        p1_before - 5,
        "reach guard: combat damage was dealt by the 5/5 Jaws"
    );
    assert_eq!(runner.life(P2), p2_before, "other player took no combat damage");

    runner.advance_until_stack_empty();
    assert_eq!(
        count_blood(&runner),
        blood_before + 5,
        "Jaws's combat-damage trigger must create exactly one Blood per damage dealt"
    );
    assert_eq!(
        runner.life(P2), p2_before,
        "creating Blood alone does not sacrifice or destroy artifacts"
    );
}

#[derive(Clone, Copy)]
enum SacrificedKind {
    OrdinaryArtifact,
    ArtifactToken,
    ArtifactCreature,
}

struct SacrificeOutcome {
    life_lost_p1: i32,
    life_lost_p2: i32,
    source_gain: i32,
    victim_left_battlefield: bool,
}

fn run_sacrifice(kind: SacrificedKind) -> SacrificeOutcome {
    let mut scenario = GameScenario::new_n_player(3, 42);
    scenario.at_phase(Phase::PreCombatMain);
    add_jaws(&mut scenario);
    let outlet = scenario
        .add_creature_from_oracle(P0, "Artifact Outlet", 1, 1, SACRIFICE_OUTLET)
        .id();
    let victim = scenario.add_artifact_from_oracle(P0, "Spare Artifact", "").id();
    let mut runner = scenario.build();

    // Preserve the same victim and sacrifice action in every case. Only its
    // actual battlefield characteristics differ, preventing a false positive
    // that only checks "an artifact died" without the noncreature qualifier.
    if matches!(kind, SacrificedKind::ArtifactToken | SacrificedKind::ArtifactCreature) {
        let object = runner
            .state_mut()
            .objects
            .get_mut(&victim)
            .expect("spare artifact exists");
        if matches!(kind, SacrificedKind::ArtifactToken) {
            object.is_token = true;
        } else {
            object.card_types.core_types.push(CoreType::Creature);
            object.base_card_types = object.card_types.clone();
            object.set_power(Some(1));
            object.set_toughness(Some(1));
        }
    }

    let p0_before = runner.life(P0);
    let p1_before = runner.life(P1);
    let p2_before = runner.life(P2);
    runner
        .act(GameAction::ActivateAbility {
            source_id: outlet,
            ability_index: 0,
            payment_mode: CastPaymentMode::Auto,
        })
        .expect("sacrifice outlet must be activatable");

    let mut selected_victim = false;
    let mut settled = false;
    for _ in 0..80 {
        match runner.state().waiting_for.clone() {
            WaitingFor::PayCost {
                kind: PayCostKind::Sacrifice,
                choices,
                ..
            } => {
                assert!(
                    choices.contains(&victim),
                    "reach guard: chosen artifact must be offered to pay the sacrifice cost"
                );
                runner
                    .act(GameAction::SelectCards { cards: vec![victim] })
                    .expect("sacrifice the artifact");
                selected_victim = true;
            }
            WaitingFor::Priority { .. } if runner.state().stack.is_empty() => {
                settled = true;
                break;
            }
            WaitingFor::Priority { .. } => {
                runner
                    .act(GameAction::PassPriority)
                    .expect("pass priority while resolving sacrifice and triggers");
            }
            WaitingFor::OrderTriggers { triggers, .. } => {
                runner
                    .act(GameAction::OrderTriggers {
                        order: (0..triggers.len()).collect(),
                    })
                    .expect("order pending triggered abilities");
            }
            other => panic!("unexpected sacrifice resolution prompt: {other:?}"),
        }
    }
    assert!(selected_victim, "reach guard: the sacrifice was actually paid");
    assert!(settled, "sacrifice resolution must return to priority with empty stack");

    SacrificeOutcome {
        life_lost_p1: p1_before - runner.life(P1),
        life_lost_p2: p2_before - runner.life(P2),
        source_gain: runner.life(P0) - p0_before,
        victim_left_battlefield: runner
            .state()
            .objects
            .get(&victim)
            .is_none_or(|object| object.zone != Zone::Battlefield),
    }
}

#[test]
fn sacrificing_a_noncreature_artifact_damages_each_opponent_once() {
    let outcome = run_sacrifice(SacrificedKind::OrdinaryArtifact);
    assert!(outcome.victim_left_battlefield);
    assert_eq!(outcome.source_gain, 1, "the sacrifice outlet itself resolves");
    assert_eq!(
        (outcome.life_lost_p1, outcome.life_lost_p2),
        (1, 1),
        "Jaws must trigger once per sacrificed noncreature artifact, even in a multiplayer pod"
    );
}

#[test]
fn sacrificing_a_blood_like_artifact_token_still_triggers_jaws() {
    let outcome = run_sacrifice(SacrificedKind::ArtifactToken);
    assert!(outcome.victim_left_battlefield);
    assert_eq!(
        (outcome.life_lost_p1, outcome.life_lost_p2),
        (1, 1),
        "CR 111.7: an artifact token's sacrifice still triggers Jaws"
    );
}

#[test]
fn sacrificing_an_artifact_creature_must_not_trigger_jaws() {
    let outcome = run_sacrifice(SacrificedKind::ArtifactCreature);
    assert!(outcome.victim_left_battlefield);
    assert_eq!(outcome.source_gain, 1, "the sacrifice actually occurred");
    assert_eq!(
        (outcome.life_lost_p1, outcome.life_lost_p2),
        (0, 0),
        "Jaws's noncreature-artifact restriction excludes an artifact creature"
    );
}
