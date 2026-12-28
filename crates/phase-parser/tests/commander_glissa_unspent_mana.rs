//! CR 106.4 + CR 202.3 + CR 608.2c: Glissa Sunseeker's artifact target
//! is legal regardless of the current pool. Its mana-value equality check
//! is a dynamic resolution-time condition, not a target or cost restriction.

use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{
    AbilityCondition, Comparator, Effect, FilterProp, QuantityExpr, QuantityRef, TargetFilter,
};

#[test]
fn glissa_preserves_the_live_unspent_mana_guard() {
    let parsed = parse_oracle_text(
        "First strike\n{T}: Destroy target artifact if its mana value is equal to the amount of unspent mana you have.",
        "Glissa Sunseeker",
        &["First strike".into()],
        &["Creature".into()],
        &["Elf".into(), "Warrior".into()],
    );
    assert_eq!(parsed.abilities.len(), 1);
    let activated = &parsed.abilities[0];
    assert!(
        matches!(
            activated.effect.as_ref(),
            Effect::Destroy { target: TargetFilter::Typed(filter), .. }
                if filter.properties.is_empty()
        ),
        "target must remain an ordinary artifact"
    );
    let Some(AbilityCondition::TargetMatchesFilter {
        filter: TargetFilter::Typed(guard),
        use_lki: false,
        ..
    }) = activated.condition.as_ref()
    else {
        panic!(
            "expected a live resolution condition: {:?}",
            activated.condition
        );
    };
    assert_eq!(
        guard.properties,
        vec![FilterProp::Cmc {
            comparator: Comparator::EQ,
            value: QuantityExpr::Ref {
                qty: QuantityRef::UnspentMana { color: None },
            },
        }],
    );
    assert!(
        parsed.parse_warnings.is_empty(),
        "unexpected parser warnings: {:?}",
        parsed.parse_warnings
    );
}
