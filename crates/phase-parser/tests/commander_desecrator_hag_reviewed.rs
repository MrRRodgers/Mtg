use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::json;

#[test]
fn desecrator_hag_uses_resolution_time_graveyard_maximum() {
    let text = "When this creature enters, return to your hand the creature card in your graveyard with the greatest power. If two or more cards are tied for greatest power, you choose one of them.";
    let parsed = parse_oracle_text(text, "Desecrator Hag", &[], &["Creature".into()], &["Hag".into()]);
    let actual = json!({
        "abilities": parsed.abilities,
        "triggers": parsed.triggers,
        "static_abilities": parsed.statics,
        "replacements": parsed.replacements,
        "parse_warnings": parsed.parse_warnings,
        "casting_options": parsed.casting_options
    });
    let expected: serde_json::Value = serde_json::from_str(include_str!("commander_desecrator_hag_expected.json")).unwrap();
    assert_eq!(actual, expected);
    println!("HAG_RULES:{}", actual);
}
#[test]
fn unrelated_targeted_graveyard_return_retains_its_target() {
    let parsed = parse_oracle_text("When this creature enters, return target creature card from your graveyard to your hand.", "Fixture", &[], &["Creature".into()], &[]);
    let a = serde_json::to_value(parsed.triggers).unwrap();
    assert_eq!(a[0]["execute"]["effect"]["type"], "ChangeZone");
    assert_eq!(a[0]["execute"]["effect"]["target"]["type"], "Typed");
}
