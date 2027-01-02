use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{
    AbilityCost, ControllerRef, Effect, FilterProp, QuantityExpr, TargetFilter, TypedFilter,
};
use phase_parser::types::mana::ManaCost;
use phase_parser::types::triggers::TriggerMode;
const ORACLE:&str="Whenever you attack, you may pay {2} and sacrifice an Aura attached to Three Dog. When you sacrifice an Aura this way, for each other attacking creature you control, create a token that's a copy of that Aura attached to that creature.";
#[test]
fn three_dog_printed_attack_is_paid_sacrifice_then_separate_reflexive_with_exact_donor_and_hosts() {
    let p = parse_oracle_text(
        ORACLE,
        "Three Dog, Galaxy News DJ",
        &[],
        &["Creature".into()],
        &["Human".into(), "Bard".into()],
    );
    assert_eq!(p.triggers.len(), 1);
    let t = &p.triggers[0];
    assert_eq!(t.mode, TriggerMode::YouAttack);
    let pay = t.execute.as_deref().unwrap();
    assert!(t.optional || pay.optional);
    assert!(
        matches!(&*pay.effect,Effect::PayCost{cost:AbilityCost::Mana{cost},scale:None,payer:TargetFilter::Controller} if *cost==ManaCost::generic(2)),
        "{pay:?}"
    );
    let sacrifice = pay.sub_ability.as_deref().unwrap();
    assert!(matches!(&*sacrifice.effect, Effect::Sacrifice { .. }));
    let copy = sacrifice.sub_ability.as_deref().unwrap();
    assert!(copy
        .condition
        .as_ref()
        .is_some_and(|c| c.has_when_you_do_marker()));
    let hosts = TargetFilter::Typed(
        TypedFilter::creature()
            .controller(ControllerRef::You)
            .properties(vec![
                FilterProp::Attacking {
                    defender: None,
                    scope: Default::default(),
                },
                FilterProp::Another,
            ]),
    );
    assert!(
        matches!(&*copy.effect,Effect::CopyTokenOf{target:TargetFilter::TriggeringSource,owner:TargetFilter::Controller,source_filter:None,attachment_hosts:Some(filter),count:QuantityExpr::Fixed{value:1},..}if *filter==hosts),
        "{copy:?}"
    );
}
