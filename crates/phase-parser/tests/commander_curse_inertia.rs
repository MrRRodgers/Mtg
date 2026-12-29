use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{
    Effect, EffectScope, PlayerFilter, TapStateChange, TargetFilter, TypeFilter,
};
use phase_parser::types::triggers::TriggerMode;

const ORACLE: &str = "Enchant player\nWhenever a player attacks enchanted player with one or more creatures, that attacking player may tap or untap target permanent of their choice.";

#[test]
fn curse_of_inertia_preserves_attacker_target_and_direction_choice() {
    let parsed = parse_oracle_text(
        ORACLE,
        "Curse of Inertia",
        &["Enchant".into()],
        &["Enchantment".into()],
        &["Aura".into(), "Curse".into()],
    );
    assert_eq!(parsed.triggers.len(), 1);
    let trigger = &parsed.triggers[0];
    assert_eq!(trigger.mode, TriggerMode::Attacks);
    assert!(trigger.batched);
    let target = trigger.execute.as_deref().expect("attack trigger");
    assert!(
        matches!(
            target.effect.as_ref(),
            Effect::TargetOnly { target: TargetFilter::Typed(filter) }
            if filter.type_filters.contains(&TypeFilter::Permanent)
        ),
        "{target:?}"
    );
    assert_eq!(target.target_chooser, Some(TargetFilter::TriggeringPlayer));
    assert!(target.optional);
    assert_eq!(target.optional_player, Some(TargetFilter::TriggeringPlayer));
    let choice = target.sub_ability.as_deref().expect("tap/untap choice");
    let Effect::ChooseOneOf {
        chooser, branches, ..
    } = choice.effect.as_ref()
    else {
        panic!("{choice:?}");
    };
    assert_eq!(*chooser, PlayerFilter::TriggeringPlayer);
    assert_eq!(branches.len(), 2);
    for (branch, expected) in branches
        .iter()
        .zip([TapStateChange::Tap, TapStateChange::Untap])
    {
        assert!(
            matches!(
                branch.effect.as_ref(),
                Effect::SetTapState {
                    target: TargetFilter::ParentTarget,
                    scope: EffectScope::Single,
                    state,
                } if *state == expected
            ),
            "{branch:?}"
        );
    }
    assert!(
        parsed.parse_warnings.is_empty(),
        "{:?}",
        parsed.parse_warnings
    );
}
