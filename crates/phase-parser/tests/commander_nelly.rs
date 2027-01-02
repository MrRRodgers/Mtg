use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{
    ControllerRef, DamageKindFilter, DamageReceivedGrouping, Effect, PlayerFilter, TargetFilter,
    TypedFilter,
};
use phase_parser::types::triggers::TriggerMode;

#[test]
fn nelly_borca_binds_damage_dealing_controller_not_recipient() {
    let parsed = parse_oracle_text(
        "Vigilance\nWhenever Nelly Borca attacks, suspect target creature. Then goad all suspected creatures.\nWhenever one or more creatures an opponent controls deal combat damage to one or more of your opponents, you and the controller of those creatures each draw a card.",
        "Nelly Borca, Impulsive Accuser", &[], &["Creature".into()], &["Human".into(), "Detective".into()],
    );
    let trigger = &parsed.triggers[1];
    assert_eq!(trigger.mode, TriggerMode::DamageDoneOnceByController);
    assert_eq!(
        trigger.damage_received_grouping,
        DamageReceivedGrouping::PerSourceController
    );
    assert_eq!(trigger.damage_kind, DamageKindFilter::CombatOnly);
    assert_eq!(
        trigger.valid_source,
        Some(TargetFilter::Typed(
            TypedFilter::creature().controller(ControllerRef::Opponent)
        ))
    );
    let effect = trigger.execute.as_deref().expect("draw effect");
    assert!(
        matches!(
            &*effect.effect,
            Effect::Draw {
                target: TargetFilter::ScopedPlayer,
                ..
            }
        ),
        "{effect:?}"
    );
    assert_eq!(
        effect.player_scope,
        Some(PlayerFilter::AnyOf {
            filters: vec![
                PlayerFilter::Controller,
                PlayerFilter::TriggeringSourceController
            ]
        })
    );
}
