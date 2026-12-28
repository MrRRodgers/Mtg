//! Regression for issue #2903: Agitator Ant end-step counters and goad.
//!
//! https://github.com/phase-rs/phase/issues/2903
//!
//! Each player may put counters on their own creature; only creatures that
//! received counters this way are goaded.

use engine::parser::oracle::{parse_oracle_text, ParsedAbilities};
use engine::types::ability::{
    ControllerRef, Effect, PlayerFilter, QuantityExpr, TargetFilter, TypedFilter,
};
use engine::types::phase::Phase;
use engine::types::triggers::TriggerMode;

const AGITATOR_ANT_ORACLE: &str = "\
At the beginning of your end step, each player may put two +1/+1 counters on a creature they control. Goad each creature that had counters put on it this way.";

fn parse_agitator_ant() -> ParsedAbilities {
    parse_oracle_text(
        AGITATOR_ANT_ORACLE,
        "Agitator Ant",
        &[],
        &["Creature".to_string()],
        &["Insect".to_string()],
    )
}

#[test]
fn agitator_ant_parsed_trigger_scopes_counters_and_goad() {
    let parsed = parse_agitator_ant();
    let trigger = parsed
        .triggers
        .iter()
        .find(|t| t.mode == TriggerMode::Phase && t.phase == Some(Phase::End))
        .expect("Agitator Ant end step trigger");
    let execute = trigger.execute.as_ref().expect("execute");
    assert!(execute.optional, "counter step must be optional");
    assert_eq!(execute.player_scope, Some(PlayerFilter::All));
    let Effect::PutCounter { target, count, .. } = execute.effect.as_ref() else {
        panic!("expected PutCounter, got {:?}", execute.effect);
    };
    assert_eq!(
        *target,
        TargetFilter::Typed(TypedFilter::creature().controller(ControllerRef::ScopedPlayer))
    );
    assert!(
        matches!(count, QuantityExpr::Fixed { value: 2 }),
        "expected two counters, got {count:?}"
    );
    let sub = execute.sub_ability.as_ref().expect("goad sub");
    let Effect::GoadAll { target } = sub.effect.as_ref() else {
        panic!("expected GoadAll, got {:?}", sub.effect);
    };
    assert!(matches!(target, TargetFilter::TrackedSetFiltered { .. }));
}

#[test]
fn agitator_ant_parsed_has_no_unimplemented_leaks() {
    fn has_unimplemented(effect: &Effect) -> bool {
        matches!(effect, Effect::Unimplemented { .. })
    }

    let parsed = parse_agitator_ant();
    let execute = parsed.triggers[0].execute.as_ref().expect("execute");
    assert!(
        !has_unimplemented(execute.effect.as_ref()),
        "primary effect leaked Unimplemented: {:?}",
        execute.effect
    );
    if let Some(sub) = &execute.sub_ability {
        assert!(
            !has_unimplemented(sub.effect.as_ref()),
            "goad sub leaked Unimplemented: {:?}",
            sub.effect
        );
    }
}

const SHOWDOWN: &str = "Put a double strike counter on target creature, then goad each creature that had a double strike counter put on it this way. (Until your next turn, those creatures attack each combat if able and attack a player other than you if able.)\nOverload {4}{R}{R}{R} (You may cast this spell for its overload cost. If you do, change \"target\" in its text to \"each.\")";

#[test]
fn spectacular_showdown_parser_keeps_exact_counter_recipient() {
    let parsed = parse_oracle_text(
        SHOWDOWN,
        "Spectacular Showdown",
        &["Overload".into()],
        &["Sorcery".into()],
        &[],
    );
    let execute = &parsed.abilities[0];
    assert!(matches!(
        execute.effect.as_ref(),
        Effect::PutCounter {
            counter_type: engine::types::counter::CounterType::Keyword(
                engine::types::keywords::KeywordKind::DoubleStrike
            ),
            ..
        }
    ));
    let sub = execute.sub_ability.as_ref().expect("goad rider");
    assert!(
        matches!(
            sub.effect.as_ref(),
            Effect::GoadAll {
                target: TargetFilter::TrackedSetFiltered { .. }
            }
        ),
        "{sub:?}"
    );
}

#[test]
fn spectacular_showdown_real_four_seat_casts() {
    use engine::game::scenario::{GameScenario, P0, P1};
    use engine::types::actions::{AlternativeCastDecision, GameAction};
    use engine::types::counter::CounterType;
    use engine::types::format::FormatConfig;
    use engine::types::game_state::{CastPaymentMode, WaitingFor};
    use engine::types::identifiers::ObjectId;
    use engine::types::keywords::KeywordKind;
    use engine::types::mana::{ManaCost, ManaCostShard, ManaType, ManaUnit};
    use engine::types::player::PlayerId;
    use engine::types::zones::Zone;
    for (overload, prevented) in [(false, false), (false, true), (true, false), (true, true)] {
        let mut scenario = GameScenario::new_with_format(FormatConfig::commander(), 4, 42);
        scenario.at_phase(Phase::PreCombatMain);
        let own = scenario.add_creature(P0, "Own Bear", 2, 2).id();
        let target = scenario.add_creature(P1, "Target Bear", 2, 2).id();
        let old = scenario
            .add_creature(PlayerId(2), "Previously countered Bear", 2, 2)
            .id();
        let last = scenario.add_creature(PlayerId(3), "Last Bear", 2, 2).id();
        let counter = CounterType::Keyword(KeywordKind::DoubleStrike);
        scenario.with_counter(old, counter.clone(), 1);
        if prevented {
            scenario.add_enchantment_from_oracle(P0, "Solemnity", "Players can't get counters.\nCounters can't be put on artifacts, creatures, enchantments, or lands.");
        }
        let spell = scenario
            .add_spell_to_hand(P0, "Spectacular Showdown", false)
            .from_oracle_text_with_keywords(&["Overload"], SHOWDOWN)
            .with_mana_cost(ManaCost::Cost {
                shards: vec![ManaCostShard::Red],
                generic: 1,
            })
            .id();
        scenario.with_mana_pool(
            P0,
            vec![
                ManaUnit::new(ManaType::Red, ObjectId(999), false, vec![]);
                if overload { 7 } else { 2 }
            ],
        );
        let mut runner = scenario.build();
        if overload {
            let card_id = runner.state().objects[&spell].card_id;
            runner
                .act(GameAction::CastSpell {
                    object_id: spell,
                    card_id,
                    targets: vec![],
                    payment_mode: CastPaymentMode::Auto,
                })
                .expect("overload cast");
            assert!(matches!(
                runner.state().waiting_for,
                WaitingFor::AlternativeCastChoice { .. }
            ));
            runner
                .act(GameAction::ChooseAlternativeCast {
                    choice: AlternativeCastDecision::Alternative,
                })
                .expect("choose overload");
            for _ in 0..32 {
                match runner.state().waiting_for {
                    WaitingFor::Priority { .. } if runner.state().stack.is_empty() => break,
                    WaitingFor::Priority { .. } => {
                        runner.act(GameAction::PassPriority).expect("resolve");
                    }
                    ref other => {
                        panic!("overloaded Showdown has no target/replacement choice: {other:?}")
                    }
                }
            }
        } else {
            runner.cast(spell).target_object(target).resolve();
            runner.advance_until_stack_empty();
        }
        assert!(runner.state().stack.is_empty());
        assert_eq!(runner.state().objects[&spell].zone, Zone::Graveyard);
        for creature in [own, target, old, last] {
            let received = !prevented && (overload || creature == target);
            let before = u32::from(creature == old);
            assert_eq!(
                runner.state().objects[&creature]
                    .counters(engine::game::object_reads::Reader::Outside)
                    .get(&counter)
                    .copied()
                    .unwrap_or(0),
                before + u32::from(received),
                "counter placement overload={overload} prevented={prevented} creature={creature:?}"
            );
            assert_eq!(
                runner.state().objects[&creature].goaded_by.contains(&P0),
                received,
                "goad recipient overload={overload} prevented={prevented} creature={creature:?}"
            );
        }
    }
}
