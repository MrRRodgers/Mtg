use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::parser::oracle_ir::diagnostic::OracleDiagnostic;
use phase_parser::types::statics::StaticMode;

#[test]
fn forced_extra_vote_remains_reported_as_missing_decline_path() {
    let parsed = parse_oracle_text(
        "While voting, you may vote an additional time. (The votes can be for different choices or for the same choice.)",
        "Ballot Broker",
        &[], &["Creature".to_string()], &[],
    );
    assert!(parsed
        .statics
        .iter()
        .any(|s| matches!(s.mode, StaticMode::GrantsExtraVote)));
    assert!(parsed.parse_warnings.iter().any(|warning| matches!(warning, OracleDiagnostic::SwallowedClause { detector, .. } if detector == "Optional_YouMay")), "a forced extra ballot must still report the missing optional decline path: {:?}", parsed.parse_warnings);
}
