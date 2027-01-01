use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::{json, Value};

#[test]
fn djinn_exact_noncombat_activation_gate() {
    let review: Value = serde_json::from_str(include_str!("commander_djinn_expected.json")).unwrap();
    let id = &review["identity"];
    let strings = |v: &Value| v.as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_owned()).collect::<Vec<_>>();
    let parsed = parse_oracle_text(id["oracle_text"].as_str().unwrap(), id["name"].as_str().unwrap(),
        &strings(&id["keywords"]), &strings(&id["card_type"]["core_types"]), &strings(&id["card_type"]["subtypes"]));
    let actual = json!({"abilities":parsed.abilities,"triggers":parsed.triggers,"static_abilities":parsed.statics,"replacements":parsed.replacements,"parse_warnings":parsed.parse_warnings,"casting_options":parsed.casting_options});
    println!("DJINN_RULES:{}", actual);
    for field in ["abilities","triggers","static_abilities","replacements","parse_warnings","casting_options"] {
        let expected = review["after"].get(field).cloned().unwrap_or_else(|| { assert_eq!(field,"casting_options"); json!([]) });
        assert_eq!(actual[field],expected,"native parser diverged in {field}");
    }
}

#[test]
fn negative_combat_restriction_is_complete_and_not_sorcery_speed() {
    let s = "Flying\n{T}: Draw a card. You cannot activate this ability during combat.";
    let parsed = parse_oracle_text(s,"Fixture", &["Flying".to_owned()], &["Creature".to_owned()], &[]);
    let a=serde_json::to_value(&parsed.abilities[0]).unwrap();
    assert_eq!(a["effect"]["type"],"Draw");
    let phases=a["activation_restrictions"][0]["data"]["condition"]["condition"]["phases"].as_array().unwrap();
    assert_eq!(phases.len(),5);
    assert_eq!(a["activation_restrictions"][0]["data"]["condition"]["type"],"Not");
    let malformed="{T}: Draw a card. You can't activate this ability during combat or during upkeep.";
    let parsed=parse_oracle_text(malformed,"Fixture",&[],&["Creature".to_owned()],&[]);
    let a=serde_json::to_value(&parsed.abilities[0]).unwrap();
    assert!(a.get("activation_restrictions").is_none() || a["activation_restrictions"].as_array().is_some_and(|v| v.is_empty()),"must not strip a partial unsupported restriction");
}
