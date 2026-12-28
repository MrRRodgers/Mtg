use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{
    Comparator, ContinuousModification, Duration, Effect, EffectScope, FilterProp, PlayerFilter,
    QuantityExpr, QuantityRef, TapStateChange, TargetFilter, TriggerCondition, TypedFilter,
};
use phase_parser::types::statics::StaticMode;
use phase_parser::types::triggers::TriggerMode;

const ORACLE: &str = "When this enchantment enters, suspect target creature an opponent controls. As long as this enchantment remains on the battlefield, that creature is also goaded.\nAt the beginning of combat on your turn, if two or more players have lost the game, gain control of all goaded and/or suspected creatures until end of turn. Untap them. They gain haste until end of turn.";

#[test]
fn hot_pursuit_printed_abilities_are_exact_and_typed() {
    let parsed = parse_oracle_text(ORACLE, "Hot Pursuit", &[], &["Enchantment".into()], &[]);
    assert_eq!(parsed.triggers.len(), 2);
    let etb = parsed
        .triggers
        .iter()
        .find(|t| t.mode == TriggerMode::ChangesZone)
        .unwrap()
        .execute
        .as_deref()
        .unwrap();
    assert!(
        matches!(
            &*etb.effect,
            Effect::Suspect {
                scope: EffectScope::Single,
                ..
            }
        ),
        "{etb:?}"
    );
    let goad = etb.sub_ability.as_deref().unwrap();
    assert!(
        matches!(&*goad.effect,Effect::GenericEffect{duration:Some(Duration::WhileHostOnBattlefield),static_abilities,..} if static_abilities.iter().any(|s|s.modifications.contains(&ContinuousModification::AddStaticMode{mode:StaticMode::Goaded}))),
        "{goad:?}"
    );
    let combat = parsed
        .triggers
        .iter()
        .find(|t| t.mode == TriggerMode::Phase)
        .unwrap();
    assert_eq!(
        combat.condition,
        Some(TriggerCondition::QuantityComparison {
            lhs: QuantityExpr::Ref {
                qty: QuantityRef::PlayerCount {
                    filter: PlayerFilter::HasLostTheGame
                }
            },
            comparator: Comparator::GE,
            rhs: QuantityExpr::Fixed { value: 2 }
        })
    );
    let mass = combat.execute.as_deref().unwrap();
    let union = TargetFilter::Or {
        filters: vec![
            TargetFilter::Typed(TypedFilter::creature().properties(vec![FilterProp::Goaded])),
            TargetFilter::Typed(TypedFilter::creature().properties(vec![FilterProp::Suspected])),
        ],
    };
    assert!(
        matches!(&*mass.effect, Effect::GainControlAll{target} if *target==union),
        "{mass:?}"
    );
    assert_eq!(mass.duration, Some(Duration::UntilEndOfTurn));
    let untap = mass.sub_ability.as_deref().unwrap();
    assert!(
        matches!(
            &*untap.effect,
            Effect::SetTapState {
                scope: EffectScope::All,
                state: TapStateChange::Untap,
                target: TargetFilter::TrackedSet { .. }
            }
        ),
        "{untap:?}"
    );
    let haste = untap.sub_ability.as_deref().unwrap();
    assert!(
        matches!(
            &*haste.effect,
            Effect::GenericEffect {
                duration: Some(Duration::UntilEndOfTurn),
                target: Some(TargetFilter::TrackedSet { .. }),
                ..
            }
        ),
        "{haste:?}"
    );
}
