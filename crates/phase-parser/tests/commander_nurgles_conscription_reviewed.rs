use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::json;

#[test]
fn nurgles_conscription_preserves_original_graveyard_owner() {
    let text = "Put target creature card from an opponent's graveyard onto the battlefield tapped under your control, then exile that player's graveyard.";
    let parsed = parse_oracle_text(text, "Nurgle's Conscription", &[], &["Instant".into()], &[]);
    let actual = json!({
        "abilities": parsed.abilities,
        "triggers": parsed.triggers,
        "static_abilities": parsed.statics,
        "replacements": parsed.replacements,
        "parse_warnings": parsed.parse_warnings,
        "casting_options": parsed.casting_options
    });
    let expected: serde_json::Value = serde_json::from_str(include_str!("commander_nurgles_conscription_expected.json")).unwrap();
    assert_eq!(actual, expected);
    assert_eq!(actual["abilities"][0]["sub_ability"]["effect"]["target"], json!({"type":"ParentTargetOwner"}));
    println!("NURGLE_RULES:{}", actual);
}

#[test]
fn explicitly_targeted_player_graveyard_is_still_a_player_target() {
    let parsed = parse_oracle_text("Exile target player's graveyard.", "Fixture", &[], &["Instant".into()], &[]);
    let actual = serde_json::to_value(parsed.abilities).unwrap();
    assert_eq!(actual[0]["effect"]["type"], "ChangeZoneAll");
    assert_eq!(actual[0]["effect"]["target"], json!({"type":"Player"}));
}
