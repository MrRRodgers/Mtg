use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::{json, Value};

#[test]
fn enchanters_bane_end_step_unless_sacrificed_matches_reviewed_face() {
    let review: Value = serde_json::from_str(include_str!("commander_enchanters_bane_expected.json")).unwrap();
    let id = &review["identity"];
    let strings = |v: &Value| v.as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_owned()).collect::<Vec<_>>();
    let parsed = parse_oracle_text(id["oracle_text"].as_str().unwrap(), id["name"].as_str().unwrap(),
        &strings(&id["keywords"]), &strings(&id["card_type"]["core_types"]), &strings(&id["card_type"]["subtypes"]));
    let actual = json!({"abilities":parsed.abilities,"triggers":parsed.triggers,"static_abilities":parsed.statics,"replacements":parsed.replacements,"parse_warnings":parsed.parse_warnings,"casting_options":parsed.casting_options});
    println!("ENCHANTERS_BANE_RULES:{}", actual);
    assert_eq!(actual["triggers"][0]["execute"]["effect"]["type"],"TargetOnly");
    for field in ["abilities","triggers","static_abilities","replacements","parse_warnings","casting_options"] {
        let expected = review["after"].get(field).cloned().unwrap_or_else(|| { assert_eq!(field,"casting_options"); json!([]) });
        assert_eq!(actual[field],expected,"native parser diverged in {field}");
    }
}
