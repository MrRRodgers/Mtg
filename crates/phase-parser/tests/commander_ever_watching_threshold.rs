use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::json;

#[test]
fn ever_watching_threshold_exact_historical_declaration_scope() {
    let r = parse_oracle_text("Whenever an opponent attacks, if they attacked you and/or a planeswalker you control, draw a card.","Ever-Watching Threshold",&[],&["Enchantment".to_string()],&[]);
    assert!(r.parse_warnings.is_empty(), "{:?}", r.parse_warnings);
    let value=serde_json::to_value(&r.triggers).unwrap();
    assert_eq!(value.as_array().unwrap().len(),1);
    let trigger=&value[0];
    assert_eq!(trigger["mode"],"AttackersDeclared");
    assert_eq!(trigger["batched"],true);
    assert_eq!(trigger["attack_target_filter"],"PlayerOrPlaneswalker");
    assert_eq!(trigger["valid_target"],json!({"type":"Controller"}));
    assert_eq!(trigger["valid_source"],json!({"type":"Typed","type_filters":[],"controller":"Opponent","properties":[]}));
    assert_eq!(trigger["execute"]["effect"],json!({"type":"Draw","count":{"type":"Fixed","value":1},"target":{"type":"Controller"}}));
    let manifest:serde_json::Value=serde_json::from_str(include_str!("../../../scripts/commander-reviewed-rules.json")).unwrap();
    let card=manifest["patches"].as_array().unwrap().iter().find(|p|p["key"]=="ever-watching threshold").unwrap();
    let after=&card["after"];
    assert_eq!(value,after["triggers"]);
    assert_eq!(serde_json::to_value(&r.abilities).unwrap(),after["abilities"]);
    assert_eq!(serde_json::to_value(&r.statics).unwrap(),after["static_abilities"]);
    assert_eq!(serde_json::to_value(&r.replacements).unwrap(),after["replacements"]);
    assert_eq!(serde_json::to_value(&r.parse_warnings).unwrap(),after["parse_warnings"]);
}
