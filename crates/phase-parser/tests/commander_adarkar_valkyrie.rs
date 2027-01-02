use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::json;

#[test]
fn adarkar_valkyrie_full_parse_exact_other_creature_delayed_subject() {
    let r = parse_oracle_text("Flying, vigilance\n{T}: When target creature other than this creature dies this turn, return that card to the battlefield under your control.","Adarkar Valkyrie",&["flying".into(),"vigilance".into()],&["Creature".to_string()],&["Angel".to_string()]);
    assert!(r.parse_warnings.is_empty(), "{:?}", r.parse_warnings);
    let value=serde_json::to_value(&r.abilities).unwrap();
    let head=&value[0];
    assert_eq!(head["cost"]["type"],"Tap");
    assert_eq!(head["effect"],json!({"type":"TargetOnly","target":{"type":"Typed","type_filters":["Creature"],"controller":null,"properties":[{"type":"Another"}]}}));
    let delayed=&head["sub_ability"];
    assert_eq!(delayed["effect"]["type"],"CreateDelayedTrigger");
    assert_eq!(delayed["effect"]["condition"],json!({"type":"WhenDies","filter":{"type":"ParentTarget"},"lifetime":"ThisTurn"}));
    assert_eq!(delayed["effect"]["effect"]["effect"]["destination"],"Battlefield");
    assert_eq!(delayed["effect"]["effect"]["effect"]["enters_under"],"You");
    let manifest:serde_json::Value=serde_json::from_str(include_str!("../../../scripts/commander-reviewed-rules.json")).unwrap();
    let card=manifest["patches"].as_array().unwrap().iter().find(|p|p["key"]=="adarkar valkyrie").unwrap();
    let after=&card["after"];
    assert_eq!(value,after["abilities"]);
    assert_eq!(serde_json::to_value(&r.triggers).unwrap(),after["triggers"]);
    assert_eq!(serde_json::to_value(&r.statics).unwrap(),after["static_abilities"]);
    assert_eq!(serde_json::to_value(&r.replacements).unwrap(),after["replacements"]);
    assert_eq!(serde_json::to_value(&r.parse_warnings).unwrap(),after["parse_warnings"]);
}
