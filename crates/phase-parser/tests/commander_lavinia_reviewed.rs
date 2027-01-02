use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::{json, Value};

#[test]
fn lavinia_exact_caster_land_count_and_no_mana_trigger() {
    let p: Value = serde_json::from_str(include_str!("commander_lavinia_expected.json")).unwrap();
    let id=&p["identity"];
    let strings=|v:&Value| v.as_array().unwrap().iter().map(|x|x.as_str().unwrap().to_owned()).collect::<Vec<_>>();
    let parsed = parse_oracle_text(id["oracle_text"].as_str().unwrap(),id["name"].as_str().unwrap(),
        &strings(&id["keywords"]),&strings(&id["card_type"]["core_types"]),&strings(&id["card_type"]["subtypes"]));
    let actual=json!({"abilities":parsed.abilities,"triggers":parsed.triggers,"static_abilities":parsed.statics,"replacements":parsed.replacements,"parse_warnings":parsed.parse_warnings,"casting_options":parsed.casting_options});
    for field in ["abilities","triggers","static_abilities","replacements","parse_warnings","casting_options"] {
        assert_eq!(actual[field],p[field],"native parser diverged in {field}");
    }
}
