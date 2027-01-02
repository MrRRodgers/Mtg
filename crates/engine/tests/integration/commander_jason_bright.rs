//! Printed Jason Bright intervening-if: compare both powers of the dying object.
use engine::game::object_reads::Reader;
use engine::game::scenario::{GameScenario, P0, P1};
use engine::parser::oracle::parse_oracle_text;
use engine::types::ability::{
    Comparator, ObjectScope, QuantityExpr, QuantityRef, TriggerCondition,
};
use engine::types::counter::CounterType;
use engine::types::identifiers::ObjectId;
use engine::types::keywords::Keyword;
use engine::types::mana::{ManaType, ManaUnit};
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
use engine::types::zones::Zone;

const JASON: &str = "Whenever a Zombie or Mutant you control dies, if its power was different from its base power, draw a card.\nCome Fly With Me — {2}, Sacrifice a creature: Put a +1/+1 counter on target creature you control. It gains flying until end of turn.";

#[test]
fn jason_bright_parser_binds_both_quantities_to_dying_object() {
    let parsed = parse_oracle_text(
        JASON,
        "Jason Bright, Glowing Prophet",
        &[],
        &["Creature".into()],
        &[],
    );
    assert_eq!(parsed.triggers.len(), 1);
    assert_eq!(parsed.abilities.len(), 1);
    assert!(
        matches!(
            &parsed.triggers[0].condition,
            Some(TriggerCondition::QuantityComparison {
                lhs: QuantityExpr::Ref {
                    qty: QuantityRef::Power {
                        scope: ObjectScope::EventSource,
                        ..
                    }
                },
                comparator: Comparator::NE,
                rhs: QuantityExpr::Ref {
                    qty: QuantityRef::BasePower {
                        scope: ObjectScope::EventSource
                    }
                },
            })
        ),
        "{:?}",
        parsed.triggers[0]
    );
}

#[test]
fn jason_bright_death_uses_current_vs_base_lki_and_own_type_union_once() {
    for (controller, types, counter, expected) in [
        (P0, vec!["Zombie"], Some(CounterType::Plus1Plus1), 1),
        (P0, vec!["Mutant"], Some(CounterType::Minus1Minus1), 1),
        (
            P0,
            vec!["Zombie", "Mutant"],
            Some(CounterType::Plus1Plus1),
            1,
        ),
        (P0, vec!["Zombie"], None, 0),
        (P0, vec!["Human"], Some(CounterType::Plus1Plus1), 0),
        (P1, vec!["Zombie"], Some(CounterType::Plus1Plus1), 0),
        (
            PlayerId(2),
            vec!["Mutant"],
            Some(CounterType::Minus1Minus1),
            0,
        ),
    ] {
        let mut s = GameScenario::new_n_player(4, 42);
        s.at_phase(Phase::PreCombatMain);
        s.with_library_top(P0, &["A", "B", "C"]);
        s.add_creature_from_oracle(P0, "Jason Bright, Glowing Prophet", 2, 3, JASON);
        let victim = s
            .add_creature(controller, "Victim", 2, 3)
            .with_subtypes(types.clone())
            .id();
        if let Some(c) = counter {
            s.with_counter(victim, c, 1);
        }
        let murder = s
            .add_spell_to_hand_from_oracle(P0, "Murder", true, "Destroy target creature.")
            .id();
        let mut r = s.build();
        let before = r.state().players[0].hand.len();
        r.cast(murder).target_object(victim).resolve();
        r.advance_until_stack_empty();
        assert_eq!(r.state().objects[&victim].zone, Zone::Graveyard);
        assert_eq!(
            r.state().players[0].hand.len(),
            before - 1 + expected,
            "{controller:?} {types:?}"
        );
    }
}

#[test]
fn jason_bright_sacrifice_and_counter_flying_still_resolve() {
    let mut s = GameScenario::new_n_player(4, 42);
    s.at_phase(Phase::PreCombatMain);
    s.with_library_top(P0, &["A", "B", "C"]);
    s.with_mana_pool(
        P0,
        (0..2)
            .map(|_| ManaUnit::new(ManaType::Colorless, ObjectId(0), false, vec![]))
            .collect(),
    );
    let jason = s
        .add_creature_from_oracle(P0, "Jason Bright, Glowing Prophet", 2, 3, JASON)
        .id();
    let victim = s
        .add_creature(P0, "Sacrificed Mutant", 2, 3)
        .with_subtypes(vec!["Mutant"])
        .id();
    s.with_counter(victim, CounterType::Plus1Plus1, 1);
    let target = s.add_creature(P0, "Target Creature", 1, 2).id();
    let mut r = s.build();
    let before = r.state().players[0].hand.len();
    r.activate(jason, 0)
        .target_object(target)
        .pay_with(&[victim])
        .resolve();
    r.advance_until_stack_empty();
    assert_eq!(r.state().objects[&victim].zone, Zone::Graveyard);
    assert_eq!(r.state().players[0].hand.len(), before + 1);
    assert!(r.state().objects[&target].has_keyword(&Keyword::Flying));
    assert_eq!(
        r.state().objects[&target]
            .counters(Reader::Outside)
            .get(&CounterType::Plus1Plus1),
        Some(&1)
    );
}

#[test]
fn jason_bright_base_set_is_not_a_power_difference() {
    for changed in [false, true] {
        let mut s = GameScenario::new_n_player(4, 42);
        s.at_phase(Phase::PreCombatMain);
        s.with_library_top(P0, &["A", "B", "C"]);
        s.add_creature_from_oracle(P0, "Jason Bright, Glowing Prophet", 2, 3, JASON);
        let victim = s
            .add_creature(P0, "Victim", 2, 3)
            .with_subtypes(vec!["Zombie"])
            .id();
        let base_set = s
            .add_spell_to_hand_from_oracle(
                P0,
                "Base power fixture",
                true,
                "Target creature has base power and toughness 4/4 until end of turn.",
            )
            .id();
        let murder = s
            .add_spell_to_hand_from_oracle(P0, "Murder", true, "Destroy target creature.")
            .id();
        if changed {
            s.with_counter(victim, CounterType::Plus1Plus1, 1);
        }
        let mut r = s.build();
        r.cast(base_set).target_object(victim).resolve();
        assert_eq!(
            r.state().objects[&victim].effective_base_power(Reader::Outside),
            Some(4)
        );
        assert_eq!(
            r.state().objects[&victim].power(Reader::Outside),
            Some(if changed { 5 } else { 4 })
        );
        let before = r.state().players[0].hand.len();
        r.cast(murder).target_object(victim).resolve();
        r.advance_until_stack_empty();
        assert_eq!(
            r.state().players[0].hand.len(),
            before - 1 + usize::from(changed)
        );
    }
}
