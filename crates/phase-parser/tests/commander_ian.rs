use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{
    Effect, FilterProp, ObjectScope, QuantityExpr, QuantityRef, SubAbilityLink, TargetFilter,
    TriggerCondition, TypedFilter,
};
use phase_parser::types::triggers::TriggerMode;

#[test]
fn ian_exact_oracle_is_a_single_optional_modified_attack_trigger_with_one_target() {
    let parsed = parse_oracle_text("Whenever Ian the Reckless attacks, if it's modified, you may have it deal damage equal to its power to you and any target. (Equipment, Auras you control, and counters are modifications.)", "Ian the Reckless", &[], &["Creature".into()], &["Human".into(), "Warrior".into()]);
    assert_eq!(parsed.triggers.len(), 1);
    let trigger = &parsed.triggers[0];
    assert_eq!(trigger.mode, TriggerMode::Attacks);
    assert_eq!(trigger.valid_card, Some(TargetFilter::SelfRef));
    assert_eq!(
        trigger.condition,
        Some(TriggerCondition::SourceMatchesFilter {
            filter: TargetFilter::Typed(
                TypedFilter::creature().properties(vec![FilterProp::Modified])
            )
        })
    );
    let hit = trigger.execute.as_deref().unwrap();
    assert!(trigger.optional || hit.optional, "{trigger:?}");
    let amount = QuantityExpr::Ref {
        qty: QuantityRef::Power {
            scope: ObjectScope::Source,
            target_slot: Default::default(),
        },
    };
    assert!(
        matches!(&*hit.effect, Effect::DealDamage{target: TargetFilter::Any, amount: q, damage_source: None, ..} if *q == amount),
        "{hit:?}"
    );
    let self_hit = hit
        .sub_ability
        .as_deref()
        .expect("unconditional controller damage");
    assert_eq!(self_hit.sub_link, SubAbilityLink::ContinuationStep);
    assert!(
        matches!(&*self_hit.effect, Effect::DealDamage{target: TargetFilter::Controller, amount: q, damage_source: None,..} if *q == amount)
    );
    assert!(self_hit.sub_ability.is_none());
}
