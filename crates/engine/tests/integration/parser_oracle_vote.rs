//! Tests relocated from `src/parser/oracle_vote.rs`'s test module.

use engine::parser::oracle_effect::parse_effect_chain;
use engine::types::ability::AbilityKind;

/// Issue #3667 — the opponent half must surface a real player target slot.
#[test]
fn you_and_target_opponent_each_draw_surfaces_opponent_target_slot() {
    use engine::game::ability_utils::{build_resolved_from_def, build_target_slots};
    use engine::types::ability::TargetRef;
    use engine::types::game_state::GameState;
    use engine::types::identifiers::ObjectId;
    use engine::types::player::PlayerId;

    let parsed = parse_effect_chain(
        "you and target opponent each draw two cards",
        AbilityKind::Spell,
    );
    let state = GameState::new_two_player(42);
    let resolved = build_resolved_from_def(&parsed, ObjectId(1), PlayerId(0));
    let slots = build_target_slots(&state, &resolved).expect("target opponent draw needs a slot");
    assert_eq!(
        slots.len(),
        1,
        "opponent half must declare one player target"
    );
    assert!(
        slots[0]
            .legal_targets
            .contains(&TargetRef::Player(PlayerId(1))),
        "target slot must offer the opponent"
    );
    assert!(
        !slots[0]
            .legal_targets
            .contains(&TargetRef::Player(PlayerId(0))),
        "target opponent draw must not allow targeting yourself"
    );
}

#[test]
fn selvalas_stampede_parses_to_two_ordered_batch_outcomes() {
    use engine::types::ability::{Effect, VoteTally};
    let parsed = engine::parser::oracle::parse_oracle_text(
        STAMPEDE,
        "Selvala's Stampede",
        &[],
        &["Sorcery".to_string()],
        &[],
    );
    assert!(
        parsed.parse_warnings.is_empty(),
        "actual typed decline path must not report swallowed optionality: {:?}",
        parsed.parse_warnings
    );
    let Effect::Vote {
        choices,
        per_choice_effect,
        tally_mode,
        ..
    } = parsed
        .abilities
        .first()
        .expect("actual Oracle spell ability")
        .effect
        .as_ref()
    else {
        panic!("not a full-card vote: {:?}", parsed.abilities);
    };
    assert_eq!(choices, &vec!["wild".to_string(), "free".to_string()]);
    assert_eq!(*tally_mode, VoteTally::OrderedAggregates);
    assert!(matches!(per_choice_effect[0].effect.as_ref(),
        Effect::RevealUntil { count, kept_destination: engine::types::zones::Zone::Battlefield, .. }
        if count.contains_vote_count()));
    assert!(matches!(
        per_choice_effect[0]
            .sub_ability
            .as_ref()
            .unwrap()
            .effect
            .as_ref(),
        Effect::Shuffle { .. }
    ));
    assert!(matches!(
        per_choice_effect[1].effect.as_ref(),
        Effect::ChooseFromZone {
            count: 1,
            zone: engine::types::zones::Zone::Hand,
            up_to: true,
            ..
        }
    ));
    assert!(matches!(
        per_choice_effect[1]
            .sub_ability
            .as_ref()
            .unwrap()
            .effect
            .as_ref(),
        Effect::ChangeZoneAll {
            destination: engine::types::zones::Zone::Battlefield,
            ..
        }
    ));
}

const STAMPEDE: &str = "Council's dilemma — Starting with you, each player votes for wild or free. Reveal cards from the top of your library until you reveal a creature card for each wild vote. Put those creature cards onto the battlefield, then shuffle the rest into your library. You may put a permanent card from your hand onto the battlefield for each free vote.";

fn cast_stampede_with_ballots(
    runner: &mut engine::game::scenario::GameRunner,
    spell: engine::types::identifiers::ObjectId,
    votes: &[&str],
) -> Vec<engine::types::events::GameEvent> {
    use engine::types::actions::GameAction;
    use engine::types::game_state::WaitingFor;
    runner.cast(spell).resolve();
    let mut events = Vec::new();
    for (seat, vote) in votes.iter().enumerate() {
        assert!(matches!(&runner.state().waiting_for,
            WaitingFor::VoteChoice { player, .. }
                if player.0 as usize == seat));
        let mut result = runner
            .act(GameAction::ChooseOption {
                choice: (*vote).to_string(),
            })
            .expect("legal vote");
        events.append(&mut result.events);
    }
    events
}

#[test]
fn stampede_mixed_ballots_reveal_and_put_as_two_separate_batches() {
    use engine::game::scenario::{GameScenario, P0};
    use engine::types::actions::GameAction;
    use engine::types::game_state::WaitingFor;
    use engine::types::mana::ManaCost;
    use engine::types::phase::Phase;
    use engine::types::zones::Zone;

    let mut scenario = GameScenario::new_n_player(4, 42);
    scenario.at_phase(Phase::PreCombatMain);
    scenario
        .add_creature(P0, "Observer", 2, 2)
        .from_oracle_text(
            "Whenever one or more other creatures you control enter, you gain 1 life.",
        );
    let unrevealed = scenario
        .add_creature_to_library_top(P0, "Third Creature", 2, 2)
        .id();
    let wild_b = scenario
        .add_creature_to_library_top(P0, "Wild B", 2, 2)
        .id();
    let miss = scenario.add_land_to_library_top(P0, "Miss").id();
    let wild_a = scenario
        .add_creature_to_library_top(P0, "Wild A", 2, 2)
        .id();
    let free_a = scenario.add_creature_to_hand(P0, "Free A", 2, 2).id();
    let free_b = scenario.add_creature_to_hand(P0, "Free B", 2, 2).id();
    let free_c = scenario.add_land_to_hand(P0, "Free C").id();
    let nonpermanent = scenario
        .add_spell_to_hand_from_oracle(P0, "Not Permanent", false, "")
        .id();
    let spell = scenario
        .add_spell_to_hand_from_oracle(P0, "Selvala's Stampede", false, STAMPEDE)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let mut runner = scenario.build();
    let life_before = runner.life(P0);
    cast_stampede_with_ballots(&mut runner, spell, &["wild", "free", "wild", "free"]);

    assert_eq!(runner.state().objects[&wild_a].zone, Zone::Battlefield);
    assert_eq!(runner.state().objects[&wild_b].zone, Zone::Battlefield);
    assert_eq!(runner.state().objects[&miss].zone, Zone::Library);
    assert_eq!(runner.state().objects[&unrevealed].zone, Zone::Library);
    assert_eq!(runner.state().objects[&free_a].zone, Zone::Hand);
    match &runner.state().waiting_for {
        WaitingFor::ChooseFromZoneChoice {
            player,
            cards,
            count,
            ..
        } => {
            assert_eq!(*player, P0);
            assert_eq!(*count, 2);
            assert!(cards.contains(&free_a) && cards.contains(&free_b) && cards.contains(&free_c));
            assert!(!cards.contains(&nonpermanent));
        }
        other => panic!("expected grouped free choice, got {other:?}"),
    };
    // No trigger or priority can resolve between the two printed batches.
    assert_eq!(runner.life(P0), life_before);
    runner
        .act(GameAction::SelectCards {
            cards: vec![free_a, free_b],
        })
        .expect("select both eligible free permanents");
    runner.advance_until_stack_empty();
    assert_eq!(runner.state().objects[&free_a].zone, Zone::Battlefield);
    assert_eq!(runner.state().objects[&free_b].zone, Zone::Battlefield);
    assert_eq!(runner.state().objects[&free_c].zone, Zone::Hand);
    assert_eq!(runner.state().objects[&nonpermanent].zone, Zone::Hand);
    // The observer triggers once for the wild batch and once for the free batch.
    assert_eq!(runner.life(P0), life_before + 2);
}

#[test]
fn stampede_all_free_still_shuffles_and_permits_selecting_none() {
    use engine::game::scenario::{GameScenario, P0};
    use engine::types::ability::EffectKind;
    use engine::types::actions::GameAction;
    use engine::types::events::GameEvent;
    use engine::types::game_state::WaitingFor;
    use engine::types::mana::ManaCost;
    use engine::types::phase::Phase;
    use engine::types::zones::Zone;
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let creature = scenario
        .add_creature_to_library_top(P0, "Not Revealed", 2, 2)
        .id();
    scenario.add_land_to_library_top(P0, "Library Land");
    let free = scenario.add_creature_to_hand(P0, "Optional", 2, 2).id();
    let spell = scenario
        .add_spell_to_hand_from_oracle(P0, "Selvala's Stampede", false, STAMPEDE)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let mut runner = scenario.build();
    let events = cast_stampede_with_ballots(&mut runner, spell, &["free", "free"]);
    assert!(
        events.iter().any(|event| matches!(
            event,
            GameEvent::EffectResolved {
                kind: EffectKind::Shuffle,
                ..
            }
        )),
        "CR 701.24d requires shuffling even an empty set"
    );
    assert!(matches!(
        &runner.state().waiting_for,
        WaitingFor::ChooseFromZoneChoice { .. }
    ));
    runner
        .act(GameAction::SelectCards { cards: vec![] })
        .expect("free is optional");
    runner.advance_until_stack_empty();
    assert_eq!(runner.state().objects[&creature].zone, Zone::Library);
    assert_eq!(runner.state().objects[&free].zone, Zone::Hand);
}

#[test]
fn stampede_all_wild_when_library_has_too_few_creatures() {
    use engine::game::scenario::{GameScenario, P0};
    use engine::types::mana::ManaCost;
    use engine::types::phase::Phase;
    use engine::types::zones::Zone;
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let creature = scenario
        .add_creature_to_library_top(P0, "Only Creature", 2, 2)
        .id();
    let land = scenario.add_land_to_library_top(P0, "Miss").id();
    let free = scenario
        .add_creature_to_hand(P0, "Unused Hand Card", 2, 2)
        .id();
    let spell = scenario
        .add_spell_to_hand_from_oracle(P0, "Selvala's Stampede", false, STAMPEDE)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let mut runner = scenario.build();
    cast_stampede_with_ballots(&mut runner, spell, &["wild", "wild"]);
    runner.advance_until_stack_empty();
    assert_eq!(runner.state().objects[&creature].zone, Zone::Battlefield);
    assert_eq!(runner.state().objects[&land].zone, Zone::Library);
    assert_eq!(runner.state().objects[&free].zone, Zone::Hand);
}

const PRISONERS_DILEMMA_FULL: &str = "Each opponent secretly chooses silence or snitch, then the choices are revealed. If each opponent chose silence, Prisoner's Dilemma deals 4 damage to each of them. If each opponent chose snitch, Prisoner's Dilemma deals 8 damage to each of them. Otherwise, Prisoner's Dilemma deals 12 damage to each opponent who chose silence.\nFlashback {5}{R}{R}";

#[test]
fn prisoners_dilemma_full_card_has_typed_secret_nonvote() {
    use engine::types::ability::{Effect, VoteVisibility, VoterScope};
    let parsed = engine::parser::oracle::parse_oracle_text(
        PRISONERS_DILEMMA_FULL,
        "Prisoner's Dilemma",
        &[],
        &["Sorcery".to_string()],
        &[],
    );
    assert!(
        parsed.parse_warnings.is_empty(),
        "{:?}",
        parsed.parse_warnings
    );
    let Effect::Vote {
        choices,
        visibility,
        voter_scope,
        per_choice_effect,
        ..
    } = parsed
        .abilities
        .first()
        .expect("actual spell")
        .effect
        .as_ref()
    else {
        panic!("{:?}", parsed.abilities);
    };
    assert_eq!(choices, &vec!["silence".to_string(), "snitch".to_string()]);
    assert_eq!(*visibility, VoteVisibility::Secret);
    assert_eq!(*voter_scope, VoterScope::EachOpponent);
    assert!(per_choice_effect
        .iter()
        .all(|a| matches!(a.effect.as_ref(), Effect::DamageAll { .. })));
}

fn dilemma_game(votes: &[&str], expected: &[i32], flashback: bool) {
    use engine::game::scenario::{GameRunner, GameScenario, P0};
    use engine::game::visibility::filter_state_for_viewer;
    use engine::types::actions::GameAction;
    use engine::types::events::GameEvent;
    use engine::types::game_state::CastingVariant;
    use engine::types::game_state::{PersistedGameState, PersistedRestoreFinalization, WaitingFor};
    use engine::types::identifiers::ObjectId;
    use engine::types::mana::{ManaCost, ManaCostShard, ManaType, ManaUnit};
    use engine::types::phase::Phase;
    use engine::types::player::PlayerId;
    use engine::types::zones::Zone;
    let mut scenario = GameScenario::new_n_player((votes.len() + 1) as u8, 42);
    scenario.at_phase(Phase::PreCombatMain);
    let spell = if flashback {
        let mut b = scenario.add_spell_to_graveyard(P0, "Prisoner's Dilemma", false);
        b.from_oracle_text(PRISONERS_DILEMMA_FULL);
        b.with_mana_cost(ManaCost::Cost {
            generic: 3,
            shards: vec![ManaCostShard::Red, ManaCostShard::Red],
        })
        .id()
    } else {
        scenario
            .add_spell_to_hand_from_oracle(P0, "Prisoner's Dilemma", false, PRISONERS_DILEMMA_FULL)
            .with_mana_cost(ManaCost::Cost {
                generic: 3,
                shards: vec![ManaCostShard::Red, ManaCostShard::Red],
            })
            .id()
    };
    let mut runner = scenario.build();
    for _ in 0..2 {
        runner
            .state_mut()
            .add_mana_to_pool(P0, ManaUnit::new(ManaType::Red, ObjectId(0), false, vec![]));
    }
    for _ in 0..if flashback { 5 } else { 3 } {
        runner.state_mut().add_mana_to_pool(
            P0,
            ManaUnit::new(ManaType::Colorless, ObjectId(0), false, vec![]),
        );
    }
    let before: Vec<_> = (0..=votes.len())
        .map(|p| runner.life(PlayerId(p as u8)))
        .collect();
    let cast = runner.cast(spell);
    if flashback {
        cast.casting_variant(CastingVariant::Flashback).resolve();
    } else {
        cast.resolve();
    }
    for (index, vote) in votes.iter().enumerate() {
        assert!(
            matches!(&runner.state().waiting_for, WaitingFor::VoteChoice { player, options, .. }
            if player.0 as usize == index+1 && options == &vec!["silence".to_string(),"snitch".to_string()]),
            "{:?}",
            runner.state().waiting_for
        );
        for viewer in 0..=votes.len() {
            let view = filter_state_for_viewer(runner.state(), PlayerId(viewer as u8));
            assert!(
                matches!(&view.waiting_for, WaitingFor::VoteChoice { tallies, ballots, .. }
                if tallies.iter().all(|v| *v==0) && ballots.is_empty()),
                "prior choice leaked"
            );
            assert_eq!(
                runner.life(PlayerId(viewer as u8)),
                before[viewer],
                "damage before simultaneous reveal"
            );
        }
        if index == 1 {
            let json = serde_json::to_string(&PersistedGameState::capture(runner.state().clone()))
                .unwrap();
            let restored = serde_json::from_str::<PersistedGameState>(&json)
                .unwrap()
                .prepare_for_restore(PersistedRestoreFinalization::DeferUntilRehydrated)
                .unwrap()
                .finalize_after_rehydration(|_| Ok(()))
                .unwrap();
            runner = GameRunner::from_state(restored);
        }
        let result = runner
            .act(GameAction::ChooseOption {
                choice: (*vote).into(),
            })
            .expect("legal ballot");
        assert!(
            !result.events.iter().any(|e| matches!(
                e,
                GameEvent::VoteCast { .. } | GameEvent::VoteResolved { .. }
            )),
            "not an actual vote"
        );
        let revelations: Vec<_> = result
            .events
            .iter()
            .filter_map(|e| {
                if let GameEvent::SecretChoicesRevealed { choices, .. } = e {
                    Some(choices)
                } else {
                    None
                }
            })
            .collect();
        if index + 1 == votes.len() {
            let expected_choices: Vec<_> = votes
                .iter()
                .enumerate()
                .map(|(i, v)| (PlayerId((i + 1) as u8), (*v).into()))
                .collect();
            assert_eq!(
                revelations,
                vec![&expected_choices],
                "reveal every choice simultaneously"
            );
        } else {
            assert!(revelations.is_empty(), "earlier secret choices exposed");
        }
    }
    for (index, damage) in expected.iter().enumerate() {
        assert_eq!(
            before[index] - runner.life(PlayerId(index as u8)),
            *damage,
            "seat {index}"
        );
    }
    assert_eq!(
        runner.state().objects[&spell].zone,
        if flashback {
            Zone::Exile
        } else {
            Zone::Graveyard
        }
    );
}
#[test]
fn prisoners_dilemma_unanimity_mixed_and_flashback_real_actions() {
    dilemma_game(&["silence", "silence", "silence"], &[0, 4, 4, 4], false);
    dilemma_game(&["snitch", "snitch", "snitch"], &[0, 8, 8, 8], false);
    dilemma_game(&["silence", "snitch", "silence"], &[0, 12, 0, 12], false);
    dilemma_game(&["snitch", "silence", "snitch"], &[0, 0, 12, 0], true);
    dilemma_game(&["silence"], &[0, 4], false);
    dilemma_game(&["snitch"], &[0, 8], true);
}
