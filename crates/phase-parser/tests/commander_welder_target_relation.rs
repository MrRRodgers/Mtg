use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{AbilityDefinition, Effect, FilterProp, TargetFilter};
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
        parsed.parse_warnings.is_empty(),
        "Welder must parse cleanly: {parsed:?}"
    );
    assert!(parsed.abilities.iter().any(|ability| matches!(&*ability.effect, Effect::SacrificeAndReturn { target_b: TargetFilter::Typed(filter), .. } if filter.properties.contains(&FilterProp::InZone { zone: Zone::Graveyard }))));
    assert!(
        parsed.abilities.iter().any(has_relation),
        "the explicit same-player relationship must survive lowering: {parsed:?}"
    );
}

#[test]
fn welder_does_not_claim_partial_or_different_instructions_as_supported_exchange() {
    for text in [
        "{T}: Choose target artifact a player controls and target artifact card in that player's graveyard. That player sacrifices the artifact and returns the artifact card to the battlefield.",
        "{T}: Choose target artifact a player controls and target artifact card in that player's graveyard. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to their hand.",
    ] {
        let parsed = parse_oracle_text(text, "Fixture", &[], &["Creature".into()], &[]);
        assert!(!parsed.abilities.iter().any(|ability| matches!(&*ability.effect, Effect::SacrificeAndReturn { .. })));
    }
}

#[test]
fn independent_slot_return_fixture_keeps_the_legacy_slot_resolution_regression_reachable() {
    let parsed = parse_oracle_text(
        "{T}: Choose target artifact a player controls and target artifact card in that player's graveyard. Return the artifact card to the battlefield.",
        "Slot Return Fixture", &[], &["Creature".into()], &[],
    );
    assert!(
        std::iter::successors(parsed.abilities.first(), |ability| ability
            .sub_ability
            .as_deref())
        .any(|ability| matches!(
            &*ability.effect,
            Effect::ChangeZone {
                origin: None,
                target: TargetFilter::ParentTargetSlot { .. },
                ..
            }
        )),
        "{parsed:?}"
    );
}
