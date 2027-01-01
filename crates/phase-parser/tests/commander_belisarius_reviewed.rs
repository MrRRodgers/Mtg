use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::{json, Value};

#[test]
fn belisarius_exact_private_dig_and_token_match_reviewed_face() {
    let p: Value = serde_json::from_str(include_str!("commander_belisarius_expected.json")).unwrap();
    let path=std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scripts/commander-reviewed-rules.json");
    let manifest: Value=serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    let records: Vec<_>=manifest["patches"].as_array().unwrap().iter().filter(|entry|entry["key"]=="belisarius cawl").collect();
    assert_eq!(records.len(),1);
    assert_eq!(records[0],&p);
    assert_eq!(p["key"], "belisarius cawl");
    assert_eq!(p["clear_confirmed_misparse"], "wrong_count");
    let id=&p["identity"];
    let strings=|v:&Value| v.as_array().unwrap().iter().map(|x|x.as_str().unwrap().to_owned()).collect::<Vec<_>>();
    let parsed = parse_oracle_text(id["oracle_text"].as_str().unwrap(),id["name"].as_str().unwrap(),
        &strings(&id["keywords"]),&strings(&id["card_type"]["core_types"]),&strings(&id["card_type"]["subtypes"]));
    let actual=json!({"abilities":parsed.abilities,"triggers":parsed.triggers,"static_abilities":parsed.statics,"replacements":parsed.replacements,"parse_warnings":parsed.parse_warnings,"casting_options":parsed.casting_options});
    for field in ["abilities","triggers","static_abilities","replacements","parse_warnings","casting_options"] {
        let expected=p["after"].get(field).cloned().unwrap_or_else(|| {assert_eq!(field,"casting_options");json!([])});
        assert_eq!(actual[field],expected,"native parser diverged in {field}");
    }
    assert_eq!(actual["abilities"][0],p["before"]["abilities"][0]);
    assert_eq!(actual["abilities"][1]["effect"]["source"],"library_reveal_chosen");
    assert_eq!(actual["abilities"][1]["effect"]["reveal"],false);
}

#[test]
fn existing_calix_private_dig_is_unchanged() {
    let path=std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scripts/commander-reviewed-rules.json");
    let manifest: Value=serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    let p=manifest["patches"].as_array().unwrap().iter().find(|p|p["key"]=="calix, destiny's hand").unwrap();
    let id=&p["identity"];
    let strings=|v:&Value|v.as_array().unwrap().iter().map(|x|x.as_str().unwrap().to_owned()).collect::<Vec<_>>();
    let parsed=parse_oracle_text(id["oracle_text"].as_str().unwrap(),id["name"].as_str().unwrap(),&strings(&id["keywords"]),&strings(&id["card_type"]["core_types"]),&strings(&id["card_type"]["subtypes"]));
    let actual=serde_json::to_value(parsed.abilities).unwrap();
    assert_eq!(actual[0],p["after"]["abilities"][0]);
}
