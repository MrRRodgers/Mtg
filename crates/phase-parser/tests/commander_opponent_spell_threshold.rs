//! CR 601.2b / 102.2: singular opponent history is existential, not a table sum.
use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{
    Comparator, CountScope, ParsedCondition, PlayerFilter, PlayerRelation, QuantityExpr,
    QuantityRef, SpellCastingOptionKind, StaticCondition, TurnWindow,
};

#[test]
fn mindbreak_trap_alternative_cost_checks_one_opponents_cast_history() {
    let parsed = parse_oracle_text(
        "If an opponent cast three or more spells this turn, you may pay {0} rather than pay this spell's mana cost.\nExile any number of target spells.",
        "Mindbreak Trap", &[], &["Instant".into()], &["Trap".into()],
    );
    let [option] = parsed.casting_options.as_slice() else {
        panic!("unexpected casting options: {:?}", parsed.casting_options)
    };
    assert_eq!(option.kind, SpellCastingOptionKind::AlternativeCost);
    assert_eq!(
        option.condition,
        Some(ParsedCondition::QuantityComparison {
            lhs: QuantityExpr::Ref {
                qty: QuantityRef::PlayerCount {
                    filter: PlayerFilter::PlayerAttribute {
                        relation: PlayerRelation::Opponent,
                        attr: Box::new(QuantityRef::SpellsCast {
                            scope: CountScope::ScopedPlayer,
                            filter: None,
                            window: TurnWindow::ThisTurn,
                        }),
                        comparator: Comparator::GE,
                        value: Box::new(QuantityExpr::Fixed { value: 3 }),
                    },
                },
            },
            comparator: Comparator::GE,
            rhs: QuantityExpr::Fixed { value: 1 },
        })
    );
    assert!(
        parsed.parse_warnings.is_empty(),
        "{:?}",
        parsed.parse_warnings
    );
}

#[test]
fn ertais_scorn_cost_reduction_uses_the_same_per_opponent_condition() {
    let parsed = parse_oracle_text(
        "This spell costs {U} less to cast if an opponent cast two or more spells this turn.\nCounter target spell.",
        "Ertai's Scorn", &[], &["Instant".into()], &[],
    );
    assert!(
        parsed.statics.iter().any(|def| def.condition
            == Some(StaticCondition::QuantityComparison {
                lhs: QuantityExpr::Ref {
                    qty: QuantityRef::PlayerCount {
                        filter: PlayerFilter::PlayerAttribute {
                            relation: PlayerRelation::Opponent,
                            attr: Box::new(QuantityRef::SpellsCast {
                                scope: CountScope::ScopedPlayer,
                                filter: None,
                                window: TurnWindow::ThisTurn,
                            }),
                            comparator: Comparator::GE,
                            value: Box::new(QuantityExpr::Fixed { value: 2 }),
                        }
                    }
                },
                comparator: Comparator::GE,
                rhs: QuantityExpr::Fixed { value: 1 },
            })),
        "{:?}",
        parsed.statics
    );
    assert!(
        parsed.parse_warnings.is_empty(),
        "{:?}",
        parsed.parse_warnings
    );
}
