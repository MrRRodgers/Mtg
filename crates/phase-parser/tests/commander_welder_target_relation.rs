use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::AbilityDefinition;
use phase_parser::types::game_state_kinds::TargetSelectionConstraint;
use phase_parser::types::zones::Zone;

#[test]
fn welder_declares_controller_graveyard_owner_relationship() {
    let parsed = parse_oracle_text(
        "{T}: Choose target artifact a player controls and target artifact card in that player's graveyard. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield.",
        "Goblin Welder",
        &[],
        &["Creature".into()],
        &["Goblin".into(), "Artificer".into()],
    );
    fn has_relation(def: &AbilityDefinition) -> bool {
        def.target_constraints
            .contains(&TargetSelectionConstraint::ControllerOwnsZone {
                zone: Zone::Graveyard,
            })
            || def
                .sub_ability
                .as_ref()
                .is_some_and(|sub| has_relation(sub))
    }
    assert!(
        parsed.abilities.iter().any(has_relation),
        "the explicit same-player relationship must survive lowering: {parsed:?}"
    );
}
