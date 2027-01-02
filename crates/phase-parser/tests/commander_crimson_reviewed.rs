use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::{json, Value};

#[test]
fn crimson_exact_resolution_scoped_commander_gate() {
    let review: Value = serde_json::from_str(include_str!("commander_crimson_expected.json")).unwrap();
    let id = &review["identity"];
    let strings = |v: &Value| v.as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_owned()).collect::<Vec<_>>();
    let parsed = parse_oracle_text(id["oracle_text"].as_str().unwrap(), id["name"].as_str().unwrap(),
        &strings(&id["keywords"]), &strings(&id["card_type"]["core_types"]), &strings(&id["card_type"]["subtypes"]));
    let actual = json!({"abilities":parsed.abilities,"triggers":parsed.triggers,"static_abilities":parsed.statics,"replacements":parsed.replacements,"parse_warnings":parsed.parse_warnings,"casting_options":parsed.casting_options});
    println!("CRIMSON_RULES:{}", actual);
    for field in ["abilities","triggers","static_abilities","replacements","parse_warnings","casting_options"] {
        let expected = review["after"].get(field).cloned().unwrap_or_else(|| { assert_eq!(field,"casting_options"); json!([]) });
        assert_eq!(actual[field],expected,"native parser diverged in {field}");
    }
}


#[test]
fn crimson_near_miss_not_lowered_as_commander_guard() {
    let text = "Trample\nAt the beginning of each player's end step, this creature deals 4 damage to that player unless they control a legendary permanent.";
    let parsed = parse_oracle_text(text, "Fixture", &["Trample".into()], &["Creature".into()], &["Vampire".into(), "Knight".into()]);
    let execute = serde_json::to_value(&parsed.triggers[0].execute).unwrap();
    let guard = execute.get("condition").cloned().unwrap_or(Value::Null);
    assert!(!guard.to_string().contains("IsCommander"), "near-miss predicate must not be rewritten as commander count");
}
