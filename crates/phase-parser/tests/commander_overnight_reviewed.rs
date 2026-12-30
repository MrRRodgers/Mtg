// Every reviewed face without production-synthesized keyword abilities must reparse natively.
// Vizier of Many Faces is checked in phase-engine's commander_overnight_vizier
// test via the exact production oracle-gen face builder, including Embalm.
// These are the exact rules that
// passed its isolated four-player gameplay candidate. No hand-written record
// may be published solely because its runtime experiment passed.
use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::{json, Value};

#[test]
fn overnight_reviewed_rules_equal_actual_parser_output() {
    let manifest: Value = serde_json::from_str(include_str!("../../../scripts/commander-reviewed-rules.json")).unwrap();
    let strings = |v: &Value| v.as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect::<Vec<_>>();
    for key in ["altered ego", "dark salvation", "empty the laboratory", "ghouls' night out", "kynaios and tiro of meletis", "stitcher geralf", "zombie master", "wand of orcus"] {
        let patch = manifest["patches"].as_array().unwrap().iter()
            .find(|p| p["key"] == key).unwrap_or_else(|| panic!("missing reviewed {key}"));
        let id = &patch["identity"];
        let after = &patch["after"];
        let parsed = parse_oracle_text(id["oracle_text"].as_str().unwrap(),
            id["name"].as_str().unwrap(), &[], &strings(&id["card_type"]["core_types"]),
            &strings(&id["card_type"]["subtypes"]));
        let actual = json!({"abilities":parsed.abilities,"triggers":parsed.triggers,
            "static_abilities":parsed.statics,"replacements":parsed.replacements,
            "parse_warnings":parsed.parse_warnings,"casting_options":parsed.casting_options});
        for field in ["abilities", "triggers", "static_abilities", "replacements", "parse_warnings", "casting_options"] {
            let expected = after.get(field).cloned().unwrap_or_else(|| {
                assert_eq!(field, "casting_options"); json!([])
            });
            assert_eq!(actual[field], expected, "{key}: {field}");
        }
        assert_eq!(actual["parse_warnings"], json!([]), "{key}: unexpected warning");
    }
}
