use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{
    AbilityCondition, AbilityCost, CopyRetargetPermission, Effect, EffectOutcomeSignal, FilterProp,
    ObjectSelectionEligibility, QuantityExpr, QuantityRef, TargetFilter, TypedFilter,
};
use phase_parser::types::mana::ManaCost;
use phase_parser::types::triggers::TriggerMode;

const ORACLE: &str = "Flying, lifelink\nWhenever you cast a noncreature spell that targets only Feather, you may choose any number of other creatures that spell could target and pay {2} for each of those creatures. If you do, for each of those creatures, copy that spell. The copy targets that creature. (Copies of permanent spells become tokens.)";

#[test]
fn feather_exact_oracle_selects_legal_affordable_set_then_pays_and_copies_per_member() {
    let parsed = parse_oracle_text(
        ORACLE,
        "Feather, Radiant Arbiter",
        &[],
        &["Creature".into()],
        &["Angel".into()],
    );
    assert_eq!(parsed.triggers.len(), 1);
    let trigger = &parsed.triggers[0];
    assert_eq!(trigger.mode, TriggerMode::SpellCast);
    let choose = trigger.execute.as_deref().unwrap();
    assert!(trigger.optional || choose.optional);
    assert!(
        matches!(&*choose.effect,Effect::ChooseObjectsIntoTrackedSet{chooser:TargetFilter::Controller,filter,min:0,max:None,eligibility:Some(ObjectSelectionEligibility::TriggeringSpellAllTargets{mana_per_member}),..} if *filter==TargetFilter::Typed(TypedFilter::creature().properties(vec![FilterProp::Another])) && *mana_per_member==ManaCost::generic(2)),
        "{choose:?}"
    );
    let pay = choose.sub_ability.as_deref().unwrap();
    assert!(
        matches!(&*pay.effect,Effect::PayCost{cost:AbilityCost::Mana{cost},scale:Some(QuantityExpr::Ref{qty:QuantityRef::TrackedSetSize}),payer:TargetFilter::Controller} if *cost==ManaCost::generic(2)),
        "{pay:?}"
    );
    let copy = pay.sub_ability.as_deref().unwrap();
    assert!(
        matches!(
            &*copy.effect,
            Effect::CopySpell {
                target: TargetFilter::TriggeringSource,
                retarget: CopyRetargetPermission::RetargetEachCopyToIterationMember,
                ..
            }
        ),
        "{copy:?}"
    );
    assert!(matches!(
        copy.repeat_for,
        Some(QuantityExpr::Ref {
            qty: QuantityRef::ObjectCount {
                filter: TargetFilter::TrackedSet { .. }
            }
        })
    ));
    assert_eq!(
        copy.condition,
        Some(AbilityCondition::EffectOutcome {
            signal: EffectOutcomeSignal::OptionalEffectPerformed
        })
    );
    assert!(copy.sub_ability.is_none());
}
