use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{CopyRetargetPermission, Effect, SubAbilityLink, TargetFilter};

const ORACLE: &str = "You may choose new targets for target instant or sorcery spell. Then copy that spell. You may choose new targets for the copy.";

#[test]
fn wild_ricochet_copies_the_announced_stack_target() {
    let parsed = parse_oracle_text(ORACLE, "Wild Ricochet", &[], &["Instant".into()], &[]);
    assert_eq!(parsed.abilities.len(), 1);
    assert!(
        parsed.parse_warnings.is_empty(),
        "{:?}",
        parsed.parse_warnings
    );
    let retarget = &parsed.abilities[0];
    assert!(matches!(
        retarget.effect.as_ref(),
        Effect::ChangeTargets { target, forced_to: None, .. }
            if target.is_stack_exclusive()
    ));
    let copy = retarget
        .sub_ability
        .as_deref()
        .expect("mandatory second instruction");
    assert_eq!(copy.sub_link, SubAbilityLink::SequentialSibling);
    assert!(!copy.optional);
    assert!(
        matches!(
            copy.effect.as_ref(),
            Effect::CopySpell {
                target: TargetFilter::ParentTarget,
                retarget: CopyRetargetPermission::MayChooseNewTargets,
                ..
            }
        ),
        "{copy:?}"
    );
    assert!(copy.sub_ability.is_none());
}

#[test]
fn trigger_owned_copy_that_spell_keeps_the_event_source() {
    // CR 608.2k: delayed spell-cast triggers are not reading the earlier
    // spell’s own announced target.
    let parsed = parse_oracle_text(
        "Whenever you cast your first instant or sorcery spell each turn, copy that spell. You may choose new targets for the copy.",
        "Double Vision",
        &[],
        &["Enchantment".into()],
        &[],
    );
    assert_eq!(parsed.triggers.len(), 1);
    let copy = parsed.triggers[0].execute.as_deref().expect("copy trigger");
    assert!(
        matches!(
            copy.effect.as_ref(),
            Effect::CopySpell {
                target: TargetFilter::TriggeringSource,
                retarget: CopyRetargetPermission::MayChooseNewTargets,
                ..
            }
        ),
        "{copy:?}"
    );
}
