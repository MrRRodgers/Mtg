use phase_ast::types::ability::{AbilityCondition, EffectOutcomeSignal, Effect, ExtraPhaseRecipient};
use phase_parser::parser::oracle::parse_oracle_text;

#[test]
fn lightning_runner_reviewed_payment_gated_extra_combat() {
    let r = parse_oracle_text(
        "Double strike, haste\nWhenever this creature attacks, you get {E}{E} (two energy counters), then you may pay eight {E}. If you pay, untap all creatures you control, and after this phase, there is an additional combat phase.",
        "Lightning Runner",
        &["double strike".into(), "haste".into()], &["Creature".into()], &["Human".into(),"Warrior".into()],
    );
    assert_eq!(r.triggers.len(),1);
    let pay=r.triggers[0].execute.as_ref().unwrap().sub_ability.as_ref().unwrap();
    let untap=pay.sub_ability.as_ref().unwrap();
    let combat=untap.sub_ability.as_ref().unwrap();
    assert!(pay.optional && matches!(&*pay.effect,Effect::PayCost { .. }));
    for paid in [untap,combat] {
        assert!(matches!(&paid.condition,Some(AbilityCondition::EffectOutcome { signal: EffectOutcomeSignal::OptionalEffectPerformed })));
    }
    assert!(matches!(&*combat.effect,Effect::AdditionalPhase {recipient:ExtraPhaseRecipient::NoPlayer,..}));
    let manifest:serde_json::Value=serde_json::from_str(include_str!("../../../scripts/commander-reviewed-rules.json")).unwrap();
    let after=&manifest["patches"].as_array().unwrap().iter().find(|p| p["key"]=="lightning runner").expect("generated reviewed export")["after"];
    assert_eq!(serde_json::to_value(&r.abilities).unwrap(),after["abilities"]);
    assert_eq!(serde_json::to_value(&r.triggers).unwrap(),after["triggers"]);
    assert_eq!(serde_json::to_value(&r.statics).unwrap(),after["static_abilities"]);
    assert_eq!(serde_json::to_value(&r.replacements).unwrap(),after["replacements"]);
    assert_eq!(serde_json::to_value(&r.parse_warnings).unwrap(),after["parse_warnings"]);
}
