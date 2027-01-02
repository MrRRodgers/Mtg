use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::json;

#[test]
fn champion_graveyard_activation_zone_and_variable_target_count() {
    let text = "{3}{B}{B}, {T}, Sacrifice X other creatures: Return X target creature cards from your graveyard to the battlefield.\n{5}{B}{B}: Put this card from your graveyard on top of your library.";
    let parsed = parse_oracle_text(text, "Champion of Stray Souls", &[], &["Creature".into()], &["Skeleton".into(), "Warrior".into()]);
    assert_eq!(parsed.abilities.len(), 2);
    let first = serde_json::to_value(&parsed.abilities[0]).unwrap();
    assert_eq!(first["multi_target"]["min"], json!({"type":"Ref","qty":{"type":"Variable","name":"X"}}));
    assert_eq!(first["multi_target"]["max"], first["multi_target"]["min"]);
    assert_eq!(first["effect"]["origin"], "Graveyard");
    assert_eq!(first["effect"]["destination"], "Battlefield");
    assert!(first["activation_zone"].is_null());
    let second = serde_json::to_value(&parsed.abilities[1]).unwrap();
    assert_eq!(second["activation_zone"], "Graveyard");
    assert_eq!(second["effect"]["target"]["type"], "SelfRef");
    assert_eq!(second["effect"]["position"]["type"], "Top");
    let actual = json!({"abilities":parsed.abilities,"triggers":parsed.triggers,"static_abilities":parsed.statics,"replacements":parsed.replacements,"parse_warnings":parsed.parse_warnings,"casting_options":parsed.casting_options});
    let expected: serde_json::Value = serde_json::from_str(include_str!("commander_champion_expected.json")).unwrap();
    assert_eq!(actual, expected);
    println!("CHAMPION_RULES:{}", actual);
}

#[test]
fn top_of_library_nonself_near_miss_does_not_gain_graveyard_activation() {
    let parsed = parse_oracle_text("{5}{B}{B}: Put target creature card from your graveyard on top of your library.", "Fixture", &[], &["Creature".into()], &[]);
    assert_eq!(parsed.abilities.len(), 1);
    let ability = serde_json::to_value(&parsed.abilities[0]).unwrap();
    assert!(ability["activation_zone"].is_null());
}
