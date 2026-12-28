use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{
    AggregateFunction, ControllerRef, DamageChannel, DamageKindFilter, Effect, PlayerFilter,
    QuantityExpr, QuantityRef, TargetFilter, TurnWindow, TypedFilter,
};

const ORACLE: &str = "Other creatures have \"Whenever this creature attacks, you may have it fight Grothama, All-Devouring.\"\nWhen Grothama leaves the battlefield, each player draws cards equal to the amount of damage dealt to Grothama this turn by sources they controlled.";

#[test]
fn grothama_full_oracle_maps_damage_sources_to_each_player() {
    let parsed = parse_oracle_text(
        ORACLE,
        "Grothama, All-Devouring",
        &[],
        &["Creature".into()],
        &["Wurm".into()],
    );
    let def = parsed
        .triggers
        .iter()
        .find_map(|t| t.execute.as_ref())
        .expect("Grothama leave trigger");
    assert_eq!(def.player_scope, Some(PlayerFilter::All));
    let Effect::Draw { count, .. } = def.effect.as_ref() else {
        panic!("draw must lower, not be dropped: {parsed:?}");
    };
    assert_eq!(
        *count,
        QuantityExpr::Ref {
            qty: QuantityRef::DamageDealtThisTurn {
                source: Box::new(TargetFilter::Typed(
                    TypedFilter::default().controller(ControllerRef::ScopedPlayer)
                )),
                target: Box::new(TargetFilter::SelfRef),
                aggregate: AggregateFunction::Sum,
                group_by: None,
                damage_kind: DamageKindFilter::Any,
                channel: DamageChannel::Total,
                window: TurnWindow::ThisTurn,
            }
        }
    );
    assert!(parsed.parse_warnings.is_empty(), "{parsed:?}");
}
