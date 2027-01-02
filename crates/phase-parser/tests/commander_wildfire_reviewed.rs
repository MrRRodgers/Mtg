// Exact canonical candidate verified against previous/new engine and full four-player gameplay.
use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::{json, Value};

#[test]
fn wildfire_reviewed_face_equals_native_parser_and_archived_candidate() {
    let path = std::env::var_os("COMMANDER_WILDFIRE_REVIEWED_MANIFEST").map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scripts/commander-reviewed-rules.json"));
    let manifest: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    let archived: Value = serde_json::from_str(include_str!("commander_wildfire_expected.json")).unwrap();
    let patches: Vec<_> = manifest["patches"].as_array().unwrap().iter()
        .filter(|p| p["key"] == "wildfire devils").collect();
    assert_eq!(patches.len(),1);
    let p = patches[0];
    assert_eq!(p,&archived,"canonical export diverged from the archived exact candidate");
    assert_eq!(p["key"],"wildfire devils");
    assert_eq!(p["clear_confirmed_misparse"],"wrong_player");
    let id=&p["identity"];
    let strings=|v:&Value| v.as_array().unwrap().iter().map(|x|x.as_str().unwrap().to_owned()).collect::<Vec<_>>();
    let parsed = parse_oracle_text(id["oracle_text"].as_str().unwrap(),id["name"].as_str().unwrap(),
        &strings(&id["keywords"]),&strings(&id["card_type"]["core_types"]),&strings(&id["card_type"]["subtypes"]));
    let actual=json!({"abilities":parsed.abilities,"triggers":parsed.triggers,"static_abilities":parsed.statics,"replacements":parsed.replacements,"parse_warnings":parsed.parse_warnings,"casting_options":parsed.casting_options});
    for field in ["abilities","triggers","static_abilities","replacements","parse_warnings","casting_options"] {
        let expected=p["after"].get(field).cloned().unwrap_or_else(|| {assert_eq!(field,"casting_options");json!([])});
        assert_eq!(actual[field],expected,"native parser diverged in {field}");
    }
    assert_eq!(actual["parse_warnings"],json!([]));
    assert!(!serde_json::to_string(&actual).unwrap().contains("\"type\":\"Unimplemented\""));
}
