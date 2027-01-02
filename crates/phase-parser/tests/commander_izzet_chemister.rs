use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{
    CardPlayMode, CastFromZoneDriver, Effect, ResolutionCastPool, ResolutionCastWindow,
    TargetFilter,
};

const ORACLE: &str = "Haste\n{R}, {T}: Exile target instant or sorcery card from your graveyard.\n{1}{R}, {T}, Sacrifice this creature: Cast any number of cards exiled with this creature without paying their mana costs.";

#[test]
fn izzet_chemister_uses_source_linked_resolution_window() {
    let parsed = parse_oracle_text(
        ORACLE,
        "Izzet Chemister",
        &["Haste".into()],
        &["Creature".into()],
        &["Goblin".into(), "Wizard".into()],
    );
    assert_eq!(parsed.abilities.len(), 2);
    assert!(matches!(
        parsed.abilities[0].effect.as_ref(),
        Effect::ChangeZone { .. }
    ));
    assert!(
        matches!(
            parsed.abilities[1].effect.as_ref(),
            Effect::CastFromZone {
                target: TargetFilter::ExiledBySource,
                mode: CardPlayMode::Cast,
                without_paying_mana_cost: true,
                driver: CastFromZoneDriver::ResolutionWindow {
                    bounds: ResolutionCastWindow {
                        pool: ResolutionCastPool::SourceLinked,
                        max_casts: None,
                        max_total_mv: None
                    },
                },
                ..
            }
        ),
        "{:?}",
        parsed.abilities[1]
    );
    assert!(
        parsed.parse_warnings.is_empty(),
        "{:?}",
        parsed.parse_warnings
    );
}
