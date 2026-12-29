// Reparse each verified third-batch Oracle face in release CI; the parser's
// actual generated rules must equal the pinned reviewed manifest.
use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::{json,Value};
#[test]
fn third_batch_reviewed_rules_equal_actual_parser_output() {
    let manifest:Value=serde_json::from_str(include_str!("../../../scripts/commander-reviewed-rules.json")).unwrap();
    let strings=|v:&Value|v.as_array().unwrap().iter().map(|x|x.as_str().unwrap().to_string()).collect::<Vec<_>>();
    for key in ["bathe in light","desert warfare","druidic satchel","ever-watching threshold"] {
        let patch=manifest["patches"].as_array().unwrap().iter().find(|p|p["key"]==key).unwrap_or_else(||panic!("missing reviewed {key}"));
        let id=&patch["identity"];let after=&patch["after"];
        let r=parse_oracle_text(id["oracle_text"].as_str().unwrap(),id["name"].as_str().unwrap(),&[],&strings(&id["card_type"]["core_types"]),&strings(&id["card_type"]["subtypes"]));
        let actual=json!({"abilities":r.abilities,"triggers":r.triggers,"static_abilities":r.statics,"replacements":r.replacements,"parse_warnings":r.parse_warnings,"casting_options":r.casting_options});
        for field in ["abilities","triggers","static_abilities","replacements","parse_warnings","casting_options"] {
            let expected=after.get(field).cloned().unwrap_or_else(||{assert_eq!(field,"casting_options");json!([])});
            assert_eq!(actual[field],expected,"{key}: {field}");
        }
        assert_eq!(actual["parse_warnings"],json!([]),"{key} warning");
    }
}
