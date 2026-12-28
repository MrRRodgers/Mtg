use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{
    AbilityCondition, Effect, PlayerFilter, QuantityExpr, SubAbilityLink, TargetFilter,
};
use phase_parser::types::counter::CounterType;
use phase_parser::types::triggers::TriggerMode;

#[test]
fn cait_draw_and_discard_are_separate_ordered_player_scope_actions() {
    let parsed = parse_oracle_text(
        "During your turn, Cait has indestructible.\nWhenever Cait attacks, you and defending player each draw a card, then discard a card. Put two +1/+1 counters on Cait if you discarded the card with the greatest mana value among those cards or tied for greatest.",
        "Cait, Cage Brawler", &[], &["Creature".into()], &["Human".into(), "Warrior".into()],
    );
    assert_eq!(parsed.triggers.len(), 1);
    let trigger = &parsed.triggers[0];
    assert_eq!(trigger.mode, TriggerMode::Attacks);
    let draw = trigger.execute.as_deref().expect("draw");
    let scope = Some(PlayerFilter::AnyOf {
        filters: vec![PlayerFilter::Controller, PlayerFilter::DefendingPlayer],
    });
    assert_eq!(draw.player_scope, scope);
    assert!(
        matches!(
            &*draw.effect,
            Effect::Draw {
                target: TargetFilter::ScopedPlayer,
                count: QuantityExpr::Fixed { value: 1 }
            }
        ),
        "{draw:?}"
    );
    let discard = draw.sub_ability.as_deref().expect("discard");
    assert_eq!(discard.player_scope, scope);
    assert_eq!(discard.sub_link, SubAbilityLink::SequentialSibling);
    assert!(
        matches!(&*discard.effect, Effect::Discard { target: TargetFilter::ScopedPlayer, selection, count: QuantityExpr::Fixed { value: 1 }, .. } if selection.is_chosen())
    );
    let counters = discard.sub_ability.as_deref().expect("comparison");
    assert_eq!(counters.player_scope, None);
    assert!(matches!(
        &*counters.effect,
        Effect::PutCounter {
            target: TargetFilter::SelfRef,
            counter_type: CounterType::Plus1Plus1,
            count: QuantityExpr::Fixed { value: 2 }
        }
    ));
    assert!(
        matches!(counters.condition, Some(AbilityCondition::And { .. })),
        "{counters:?}"
    );
    assert!(trigger.condition.is_none());
}
