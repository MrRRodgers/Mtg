// Review gate: fresh production oracle-gen output is the authority for the
// reviewed per-face definitions. Supply its candidate manifest before publishing.
use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::{json, Value};

#[test]
fn fresh_engine_reviewed_faces_equal_native_parser_output() {
    let path = std::env::var_os("COMMANDER_FRESH_REVIEWED_MANIFEST")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../scripts/commander-reviewed-rules.json"));
    let manifest: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    let strings = |v: &Value| v.as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_owned()).collect::<Vec<_>>();
    let mut mismatches = vec![];
    for key in ["laboratory drudge", "call the coppercoats"] {
        let matches: Vec<_> = manifest["patches"].as_array().unwrap().iter()
            .filter(|p| p["key"] == key).collect();
        assert_eq!(matches.len(), 1, "{key}: exactly one reviewed identity");
        let patch = matches[0];
        let id = &patch["identity"];
        let after = &patch["after"];
        let parsed = parse_oracle_text(id["oracle_text"].as_str().unwrap(), id["name"].as_str().unwrap(),
            &strings(&id["keywords"]), &strings(&id["card_type"]["core_types"]), &strings(&id["card_type"]["subtypes"]));
        let actual = json!({"abilities":parsed.abilities,"triggers":parsed.triggers,"static_abilities":parsed.statics,"replacements":parsed.replacements,"parse_warnings":parsed.parse_warnings,"casting_options":parsed.casting_options});
        for field in ["abilities", "triggers", "static_abilities", "replacements", "parse_warnings", "casting_options"] {
            let expected = after.get(field).cloned().unwrap_or_else(|| { assert_eq!(field,"casting_options"); json!([]) });
            if actual[field] != expected {
                eprintln!("MISMATCH {key}: {field}\nCANDIDATE {}\nACTUAL {}", serde_json::to_string(&expected).unwrap(), serde_json::to_string(&actual[field]).unwrap());
                mismatches.push(format!("{key}: {field}"));
            }
        }
        assert_eq!(actual["parse_warnings"], json!([]), "{key}: no warning");
        assert!(!serde_json::to_string(&actual).unwrap().contains("\"type\":\"Unimplemented\""), "{key}: no hidden fallback");
        if key == "laboratory drudge" {
            let triggers = actual["triggers"].as_array().unwrap();
            assert_eq!(triggers.len(), 1);
            let trig = &triggers[0];
            assert_eq!(trig["mode"], "Phase");
            assert_eq!(trig["phase"], "End");
            assert!(trig["condition"].is_null() && trig["constraint"].is_null(), "unconditional trigger; resolution condition only");
            let body = &trig["execute"];
            assert_eq!(body["condition"], json!({"type":"ControllerCastOrActivatedFromGraveyardThisTurn"}));
            assert_eq!(body["effect"], json!({"type":"Draw","count":{"type":"Fixed","value":1},"target":{"type":"Controller"}}));
            assert!(body["duration"].is_null(), "this-turn history is not duration");
        }
        if key == "call the coppercoats" {
            let expected: Value = serde_json::from_str(include_str!("commander_coppercoats_experimental.json")).unwrap();
            assert_eq!(id, &expected["identity"]);
            for field in ["abilities","triggers","static_abilities","replacements","parse_warnings","casting_options"] {
                let e = expected["after"].get(field).cloned().unwrap_or_else(|| { assert_eq!(field,"casting_options"); json!([]) });
                assert_eq!(actual[field], e, "fresh parser diverged from experimental Coppercoats behavior in {field}");
            }
        }
    }
    assert!(mismatches.is_empty(), "fresh manifest field mismatches {mismatches:?}");
}
