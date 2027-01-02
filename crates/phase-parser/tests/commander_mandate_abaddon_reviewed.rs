use phase_parser::parser::oracle::parse_oracle_text;
use serde_json::json;

#[test]
fn mandate_reads_one_announced_creatures_current_power() {
    let text = "Choose target creature you control. Destroy all creatures with power less than that creature's power.";
    let parsed = parse_oracle_text(text, "Mandate of Abaddon", &[], &["Sorcery".into()], &[]);
    let actual = json!({"abilities":parsed.abilities,"triggers":parsed.triggers,"static_abilities":parsed.statics,"replacements":parsed.replacements,"parse_warnings":parsed.parse_warnings,"casting_options":parsed.casting_options});
    let expected: serde_json::Value = serde_json::from_str(include_str!("commander_mandate_abaddon_expected.json")).unwrap();
    assert_eq!(actual, expected);
    let head=&actual["abilities"][0];
    assert_eq!(head["effect"]["target"]["controller"], "You");
    let prop=&head["sub_ability"]["effect"]["target"]["properties"][0];
    assert_eq!(prop["comparator"],"LT");
    assert_eq!(prop["value"]["qty"]["scope"],json!({"type":"Target"}));
    assert_eq!(prop["value"]["qty"]["target_slot"],"ReadsAnnounced");
    println!("MANDATE_RULES:{}", actual);
}

#[test]
fn mandate_rewrite_does_not_claim_opponent_target_near_miss() {
    let parsed = parse_oracle_text("Choose target creature an opponent controls. Destroy all creatures with power less than that creature's power.", "Fixture", &[], &["Sorcery".into()], &[]);
    let actual=serde_json::to_value(&parsed.abilities).unwrap();
    assert_eq!(actual[0]["effect"]["target"]["controller"], "Opponent");
    assert_ne!(actual[0]["sub_ability"]["effect"]["target"]["properties"][0]["comparator"],"LT");
}
