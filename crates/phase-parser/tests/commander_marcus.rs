use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{
    AbilityCondition, Comparator, DamageKindFilter, Effect, ObjectScope, QuantityExpr, QuantityRef,
    TargetFilter,
};
use phase_parser::types::counter::CounterType;
use phase_parser::types::triggers::TriggerMode;

#[test]
fn marcus_draw_condition_and_else_bind_the_dealing_creature() {
    let parsed = parse_oracle_text(
        "Vigilance, trample\nWhenever a creature you control deals combat damage to a player, draw a card if that creature has a +1/+1 counter on it. If it doesn't, put a +1/+1 counter on it.",
        "Marcus, Mutant Mayor", &[], &["Creature".into()], &["Mutant".into(), "Advisor".into()],
    );
    assert_eq!(parsed.triggers.len(), 1);
    let trigger = &parsed.triggers[0];
    assert_eq!(trigger.mode, TriggerMode::DamageDone);
    assert_eq!(trigger.damage_kind, DamageKindFilter::CombatOnly);
    assert_eq!(trigger.valid_target, Some(TargetFilter::Player));
    assert!(trigger.condition.is_none(), "not an intervening-if");
    assert!(!trigger.batched);
    let draw = trigger.execute.as_deref().expect("draw");
    assert!(matches!(
        &*draw.effect,
        Effect::Draw {
            count: QuantityExpr::Fixed { value: 1 },
            ..
        }
    ));
    assert!(
        matches!(
            &draw.condition,
            Some(AbilityCondition::QuantityCheck {
                lhs: QuantityExpr::Ref {
                    qty: QuantityRef::CountersOn {
                        scope: ObjectScope::EventSource,
                        counter_type: Some(CounterType::Plus1Plus1)
                    }
                },
                comparator: Comparator::GE,
                rhs: QuantityExpr::Fixed { value: 1 },
            })
        ),
        "{draw:?}"
    );
    let other = draw
        .else_ability
        .as_deref()
        .expect("single otherwise branch");
    assert!(
        matches!(
            &*other.effect,
            Effect::PutCounter {
                counter_type: CounterType::Plus1Plus1,
                count: QuantityExpr::Fixed { value: 1 },
                target: TargetFilter::TriggeringSource,
            }
        ),
        "{other:?}"
    );
    assert!(draw.sub_ability.is_none(), "no unconditional extra effect");
}
