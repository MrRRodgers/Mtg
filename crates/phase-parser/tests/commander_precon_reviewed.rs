// Reparse reviewed Oracle texts at release time; the shipped data must match
// the actual parser, not a manually maintained rules AST.
use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::{json, Value};

#[test]
fn reviewed_precon_rules_equal_actual_parser_output() {
    let manifest: Value = serde_json::from_str(include_str!(
        "../../../scripts/commander-reviewed-rules.json"
    ))
    .unwrap();
    let cards: &[(&str, &[&str])] = &[
        ("adarkar valkyrie", &["flying", "vigilance"]),
        ("drach'nyen", &["equip"]),
        ("endless detour", &[]),
        ("fumiko the lowblood", &["bushido"]),
        ("lightning runner", &["double strike", "haste"]),
        ("scholar of new horizons", &[]),
        ("trail of mystery", &[]),
        ("yennett, cryptic sovereign", &["flying", "vigilance", "menace"]),
    ];
    let strings = |v: &Value| {
        v.as_array()
            .unwrap()
            .iter()
            .map(|x| x.as_str().unwrap().to_string())
            .collect::<Vec<_>>()
    };
    for (key, hints) in cards {
        let patch = manifest["patches"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["key"] == *key)
            .unwrap_or_else(|| panic!("missing reviewed card {key}"));
        let identity = &patch["identity"];
        let after = &patch["after"];
        let parsed = parse_oracle_text(
            identity["oracle_text"].as_str().unwrap(),
            identity["name"].as_str().unwrap(),
            &hints.iter().map(|s| s.to_string()).collect::<Vec<_>>(),
            &strings(&identity["card_type"]["core_types"]),
            &strings(&identity["card_type"]["subtypes"]),
        );
        let actual = json!({
            "abilities": parsed.abilities,
            "triggers": parsed.triggers,
            "static_abilities": parsed.statics,
            "replacements": parsed.replacements,
            "parse_warnings": parsed.parse_warnings,
            "casting_options": parsed.casting_options,
        });
        for field in [
            "abilities",
            "triggers",
            "static_abilities",
            "replacements",
            "parse_warnings",
            "casting_options",
        ] {
            let expected = after.get(field).cloned().unwrap_or_else(|| {
                assert_eq!(field, "casting_options");
                json!([])
            });
            assert_eq!(actual[field], expected, "{key}: {field}");
        }
        assert_eq!(actual["parse_warnings"], json!([]), "{key} warning");
    }
}
