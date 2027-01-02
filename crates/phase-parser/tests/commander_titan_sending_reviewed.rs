// Native equality gate for reviewed parser-only cards. Check all six serialized
// rules fields, including empty/default casting options and diagnostics.
use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::{json, Value};

#[test]
fn titan_sending_rules_equal_actual_parser_output() {
    let manifest: Value = serde_json::from_str(include_str!("../../../scripts/commander-reviewed-rules.json")).unwrap();
    let strings = |v: &Value| v.as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect::<Vec<_>>();
    let mut mismatches = Vec::new();
    for key in ["titan hunter", "summoner's sending"] {
        let patch = manifest["patches"].as_array().unwrap().iter()
            .find(|p| p["key"] == key).unwrap_or_else(|| panic!("missing reviewed {key}"));
        let id = &patch["identity"];
        let after = &patch["after"];
        let parsed = parse_oracle_text(id["oracle_text"].as_str().unwrap(),
            id["name"].as_str().unwrap(), &strings(&id["keywords"]), &strings(&id["card_type"]["core_types"]),
            &strings(&id["card_type"]["subtypes"]));
        let actual = json!({"abilities":parsed.abilities,"triggers":parsed.triggers,
            "static_abilities":parsed.statics,"replacements":parsed.replacements,
            "parse_warnings":parsed.parse_warnings,"casting_options":parsed.casting_options});
        eprintln!("PARSED {key} {}", serde_json::to_string(&actual).unwrap());
        for field in ["abilities", "triggers", "static_abilities", "replacements", "parse_warnings", "casting_options"] {
            let expected = after.get(field).cloned().unwrap_or_else(|| {
                assert_eq!(field, "casting_options"); json!([])
            });
            if actual[field] != expected { mismatches.push(format!("{key}: {field}")); }
        }
        if actual["parse_warnings"] != json!([]) { mismatches.push(format!("{key}: unexpected warning")); }
        fn contains_unimplemented(v: &Value) -> bool {
            match v {
                Value::Object(m) => m.get("type").and_then(Value::as_str) == Some("Unimplemented")
                    || m.values().any(contains_unimplemented),
                Value::Array(a) => a.iter().any(contains_unimplemented),
                _ => false,
            }
        }
        if contains_unimplemented(&actual) { mismatches.push(format!("{key}: unimplemented ability")); }
        if key == "summoner's sending" {
            assert_eq!(patch["clear_confirmed_misparse"], json!("condition_wrong"));
        } else {
            assert!(patch.get("clear_confirmed_misparse").is_none());
        }
    }
    assert!(mismatches.is_empty(), "native field mismatches: {mismatches:?}");
}
