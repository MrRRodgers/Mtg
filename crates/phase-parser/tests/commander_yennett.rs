use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::json;

#[test]
fn yennett_full_parse_exact_mana_value_parity_guard() {
    let text = "Flying, vigilance, menace\nWhenever Yennett attacks, reveal the top card of your library. You may cast it without paying its mana cost if its mana value is odd. If you don't cast it, draw a card.";
    let r = parse_oracle_text(text, "Yennett, Cryptic Sovereign", &["flying".into(),"vigilance".into(),"menace".into()], &["Creature".to_string()], &["Sphinx".into()]);
    assert!(r.parse_warnings.is_empty(), "{:?}", r.parse_warnings);
    let value = serde_json::to_value(&r.triggers).unwrap();
    assert_eq!(value.as_array().unwrap().len(), 1);
    let exec = &value[0]["execute"];
    assert_eq!(exec["effect"]["type"], "RevealTop");
    let cast = &exec["sub_ability"];
    assert_eq!(cast["effect"]["type"], "CastFromZone");
    assert_eq!(cast["effect"]["without_paying_mana_cost"], true);
    assert_eq!(cast["effect"]["target"]["type"], "ParentTarget");
    assert_eq!(cast["optional"], true);
    assert_eq!(cast["condition"], json!({"type":"TargetMatchesFilter","filter":{"type":"Typed","type_filters":[],"controller":null,"properties":[{"type":"ManaValueParity","parity":{"type":"Fixed","value":"Odd"}}]},"use_lki":false}));
    assert_eq!(cast["sub_ability"]["effect"]["type"], "Draw");
    assert_eq!(cast["sub_ability"]["condition"], json!({"type":"Not","condition":{"type":"EffectOutcome","signal":"OptionalEffectPerformed"}}));
    let manifest: serde_json::Value = serde_json::from_str(include_str!("../../../scripts/commander-reviewed-rules.json")).unwrap();
    let card = manifest["patches"].as_array().unwrap().iter().find(|patch| patch["key"] == "yennett, cryptic sovereign").unwrap();
    let after = &card["after"];
    assert_eq!(value, after["triggers"]);
    assert_eq!(serde_json::to_value(&r.abilities).unwrap(),after["abilities"]);
    assert_eq!(serde_json::to_value(&r.statics).unwrap(),after["static_abilities"]);
    assert_eq!(serde_json::to_value(&r.replacements).unwrap(),after["replacements"]);
    assert_eq!(serde_json::to_value(&r.parse_warnings).unwrap(),after["parse_warnings"]);
}
