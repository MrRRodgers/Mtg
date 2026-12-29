use phase_ast::types::ability::{ContinuousModification, Effect, FilterProp, PtValue, QuantityExpr, QuantityRef, TargetFilter, TypeFilter};
use phase_ast::types::statics::StaticMode;
use phase_ast::types::triggers::TriggerMode;
use phase_parser::parser::oracle::parse_oracle_text;

#[test]
fn dynamic_bushido_fumiko_full_oracle() {
    for hints in [vec![], vec![String::from("bushido")]] {
    let parsed = parse_oracle_text(
        "Fumiko has bushido X, where X is the number of attacking creatures. (Whenever this creature blocks or becomes blocked, it gets +X/+X until end of turn.)\nCreatures your opponents control attack each combat if able.",
        "Fumiko the Lowblood", &hints, &["Creature".into()], &["Human".into(),"Samurai".into()],
    );
    assert!(parsed.parse_warnings.is_empty(), "{:?}", parsed.parse_warnings);
    assert!(parsed.abilities.is_empty());
    assert_eq!(parsed.triggers.len(), 1);
    assert_eq!(parsed.statics.len(), 1);
    assert!(matches!(parsed.statics[0].mode, StaticMode::MustAttack));
    assert!(!parsed.statics.iter().any(|s| s.modifications.iter().any(|m| matches!(m, ContinuousModification::AddKeyword { .. }))));
    let trigger=&parsed.triggers[0];
    assert_eq!(trigger.mode, TriggerMode::BlocksOrBecomesBlocked);
    assert_eq!(trigger.valid_card, Some(TargetFilter::SelfRef));
    let root=trigger.execute.as_deref().expect("block trigger");
    let Effect::Pump {power,toughness,target} = root.effect.as_ref() else {panic!("expected pump")};
    assert_eq!(target,&TargetFilter::SelfRef);
    assert_eq!(power,toughness);
    let PtValue::Quantity(QuantityExpr::Ref{qty:QuantityRef::ObjectCount{filter:TargetFilter::Typed(filter)}})=power else {panic!("expected attacking creature count")};
    assert_eq!(filter.type_filters,vec![TypeFilter::Creature]);
    assert_eq!(filter.controller,None);
    assert!(matches!(filter.properties.as_slice(),[FilterProp::Attacking{defender:None,..}]));
    println!("FUMIKO_EXPORT:{}",serde_json::json!({"abilities":parsed.abilities,"triggers":parsed.triggers,"static_abilities":parsed.statics,"replacements":parsed.replacements,"parse_warnings":parsed.parse_warnings}));
    }
}
