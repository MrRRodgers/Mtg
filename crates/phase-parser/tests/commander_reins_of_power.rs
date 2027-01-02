use phase_ast::types::ability::{ControllerRef, Duration, Effect, EffectScope, TargetFilter, TapStateChange};
use phase_parser::parser::oracle::parse_oracle_text;

#[test]
fn reins_of_power_exact_reciprocal_populations() {
    let parsed = parse_oracle_text(
        "Untap all creatures you control and all creatures target opponent controls. You and that opponent each gain control of all creatures the other controls until end of turn. Those creatures gain haste until end of turn.",
        "Reins of Power", &[], &["Instant".to_owned()], &[],
    );
    assert!(parsed.parse_warnings.is_empty(), "{:?}", parsed.parse_warnings);
    assert_eq!(parsed.abilities.len(), 1);
    let root = &parsed.abilities[0];
    let group = root.declares_chosen_group.expect("declared opponent group");
    assert!(matches!(&*root.effect, Effect::TargetOnly { target: TargetFilter::Typed(f) }
        if f.type_filters.is_empty() && f.properties.is_empty() && f.controller == Some(ControllerRef::Opponent)));
    let untap = root.sub_ability.as_ref().unwrap();
    assert!(matches!(&*untap.effect, Effect::SetTapState {
        target: TargetFilter::Or { filters }, scope: EffectScope::All, state: TapStateChange::Untap
    } if filters.len()==2));
    let exchange = untap.sub_ability.as_ref().unwrap();
    assert!(matches!(&*exchange.effect, Effect::ExchangeControl {
        target_a: TargetFilter::Controller, target_b: TargetFilter::DeclaredPlayer { group: g },
    } if *g == group));
    assert_eq!(exchange.duration, Some(Duration::UntilEndOfTurn));
    assert!(exchange.sub_ability.is_none());
    let manifest: serde_json::Value = serde_json::from_str(include_str!("../../../scripts/commander-reviewed-rules.json")).unwrap();
    let repair = manifest["patches"].as_array().unwrap().iter().find(|p| p["key"]=="reins of power").expect("generated reviewed export");
    assert_eq!(serde_json::to_value(&parsed.abilities).unwrap(), repair["after"]["abilities"]);
    assert_eq!(serde_json::to_value(&parsed.triggers).unwrap(), repair["after"]["triggers"]);
    assert_eq!(serde_json::to_value(&parsed.statics).unwrap(), repair["after"]["static_abilities"]);
    assert_eq!(serde_json::to_value(&parsed.replacements).unwrap(), repair["after"]["replacements"]);
    assert_eq!(serde_json::to_value(&parsed.parse_warnings).unwrap(), repair["after"]["parse_warnings"]);
}
