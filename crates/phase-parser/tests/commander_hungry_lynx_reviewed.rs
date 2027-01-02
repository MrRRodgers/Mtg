use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::json;

#[test]
fn hungry_lynx_cats_include_noncreature_kindred_permanents() {
    let text = "Cats you control have protection from Rats. (They can't be blocked, targeted, or dealt damage by Rats.)\nAt the beginning of your end step, target opponent creates a 1/1 black Rat creature token with deathtouch.\nWhenever a Rat dies, put a +1/+1 counter on each Cat you control.";
    let parsed = parse_oracle_text(text, "Hungry Lynx", &[], &["Creature".into()], &["Cat".into()]);
    let actual = json!({"abilities":parsed.abilities,"triggers":parsed.triggers,"static_abilities":parsed.statics,"replacements":parsed.replacements,"parse_warnings":parsed.parse_warnings,"casting_options":parsed.casting_options});
    let expected: serde_json::Value = serde_json::from_str(include_str!("commander_hungry_lynx_expected.json")).unwrap();
    assert_eq!(actual, expected);
    assert_eq!(actual["static_abilities"][0]["affected"]["type_filters"], json!([{"Subtype":"Cat"}]));
    println!("HUNGRY_LYNX_RULES:{}", actual);
}

#[test]
fn explicit_cat_creatures_remain_creature_constrained() {
    let parsed = parse_oracle_text("Cat creatures you control have protection from Rats.", "Fixture", &[], &["Creature".into()], &["Cat".into()]);
    let static_def = serde_json::to_value(&parsed.statics[0]).unwrap();
    assert_eq!(static_def["affected"]["type_filters"], json!(["Creature",{"Subtype":"Cat"}]));
    let parsed = parse_oracle_text("Other Cats you control have protection from Dogs.", "Fixture", &[], &["Creature".into()], &["Cat".into()]);
    let static_def = serde_json::to_value(&parsed.statics[0]).unwrap();
    assert_eq!(static_def["affected"]["type_filters"], json!([{"Subtype":"Cat"}]));
    assert_eq!(static_def["affected"]["properties"], json!([{"type":"Another"}]));
}
