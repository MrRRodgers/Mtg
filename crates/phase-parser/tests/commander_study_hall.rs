use phase_ast::types::ability::{
    is_mana_ability, ControllerRef, Effect, FilterProp, QuantityExpr, QuantityRef, TargetFilter,
};
use phase_ast::types::mana::ManaSpellGrant;
use phase_parser::parser::oracle::parse_oracle_text;

#[test]
fn study_hall_full_parse_exact_commander_spend_trigger() {
    let r = parse_oracle_text(
        "{T}: Add {C}.\n{1}, {T}: Add one mana of any color. When you spend this mana to cast your commander, scry X, where X is the number of times it's been cast from the command zone this game.",
        "Study Hall",
        &[],
        &["Land".to_string()],
        &[],
    );
    assert_eq!(r.abilities.len(), 2, "{:?}", r.abilities);
    assert!(r.parse_warnings.is_empty(), "{:?}", r.parse_warnings);
    // Reparse the exact reviewed export after rebasing other engine fixes.
    // CI must not ship a stale hand-maintained manifest if the integrated
    // parser's actual rule payload changed.
    let manifest: serde_json::Value = serde_json::from_str(include_str!(
        "../../../scripts/commander-reviewed-rules.json"
    ))
    .unwrap();
    let card = manifest["patches"]
        .as_array()
        .unwrap()
        .iter()
        .find(|patch| patch["key"] == "study hall")
        .expect("Study Hall reviewed export");
    let after = &card["after"];
    assert_eq!(
        serde_json::to_value(&r.abilities).unwrap(),
        after["abilities"]
    );
    assert_eq!(
        serde_json::to_value(&r.triggers).unwrap(),
        after["triggers"]
    );
    assert_eq!(
        serde_json::to_value(&r.statics).unwrap(),
        after["static_abilities"]
    );
    assert_eq!(
        serde_json::to_value(&r.replacements).unwrap(),
        after["replacements"]
    );
    assert_eq!(
        serde_json::to_value(&r.parse_warnings).unwrap(),
        after["parse_warnings"]
    );
    for ability in &r.abilities {
        assert!(is_mana_ability(ability));
        assert!(ability.sub_ability.is_none(), "{:?}", ability.sub_ability);
    }
    let Effect::Mana { grants, .. } = &*r.abilities[1].effect else {
        panic!("expected second Mana")
    };
    let [ManaSpellGrant::TriggerOnSpend { filter, ability }] = grants.as_slice() else {
        panic!("expected spend rider {grants:?}")
    };
    let TargetFilter::Typed(typed) = filter else {
        panic!("expected typed commander")
    };
    assert!(typed.properties.contains(&FilterProp::IsCommander));
    assert!(typed.properties.contains(&FilterProp::Owned {
        controller: ControllerRef::You
    }));
    assert!(matches!(
        *ability.effect,
        Effect::Scry {
            count: QuantityExpr::Ref {
                qty: QuantityRef::PaidCommanderCastFromCommandZoneCount { commander: None }
            },
            target: TargetFilter::Controller,
        }
    ));
}

#[test]
fn legacy_commander_count_and_binding_serde_roundtrip() {
    let legacy = serde_json::json!({"type":"CommanderCastFromCommandZoneCount"});
    assert_eq!(
        serde_json::to_value(serde_json::from_value::<QuantityRef>(legacy.clone()).unwrap())
            .unwrap(),
        legacy
    );
    let unbound = serde_json::json!({"type":"PaidCommanderCastFromCommandZoneCount"});
    assert_eq!(
        serde_json::to_value(serde_json::from_value::<QuantityRef>(unbound.clone()).unwrap())
            .unwrap(),
        unbound
    );
    let bound = serde_json::json!({"type":"PaidCommanderCastFromCommandZoneCount","commander":42});
    assert_eq!(
        serde_json::to_value(serde_json::from_value::<QuantityRef>(bound.clone()).unwrap())
            .unwrap(),
        bound
    );
}
