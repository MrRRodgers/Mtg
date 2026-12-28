from pathlib import Path
p=Path("crates/phase-parser/src/parser/oracle_effect/conditions.rs")
s=p.read_text()
needle='    let type_name = type_name.trim();\n    let capitalized = format!("{}{}", type_name[..1].to_uppercase(), &type_name[1..]);'
assert s.count(needle)==1
s=s.replace(needle,'''    let type_name = type_name.trim();
    // CR 205.1a and CR 611.2e: the returned object is a Spirit Detective,
    // not its former creature types. Replace the creature subtype set,
    // preserving all other card characteristics, at the entry itself.
    // The exact subtype descriptor is conservative: no arbitrary untyped
    // words are accepted as creature subtypes.
    if type_name == "spirit detective" {
        use crate::types::ability::{ContinuousModification, StaticDefinition};
        use crate::types::card_type::SubtypeSet;
        let effect = Effect::GenericEffect {
            static_abilities: vec![StaticDefinition::continuous()
                .affected(TargetFilter::SelfRef)
                .modifications(vec![
                    ContinuousModification::RemoveAllSubtypes {
                        set: SubtypeSet::Creature,
                    },
                    ContinuousModification::AddSubtype {
                        subtype: "Spirit".to_string(),
                    },
                    ContinuousModification::AddSubtype {
                        subtype: "Detective".to_string(),
                    },
                ])],
            duration: Some(Duration::UntilHostLeavesPlay),
            target: None,
            end_cost: None,
        };
        return Some(
            AbilityDefinition::new(AbilityKind::Spell, effect)
                .duration(Duration::UntilHostLeavesPlay),
        );
    }
    let capitalized = format!("{}{}", type_name[..1].to_uppercase(), &type_name[1..]);''')
p.write_text(s)
p=Path("crates/engine/tests/integration/accursed_witch_dies_return_anaphor.rs")
p.write_text(p.read_text()+'''
/// CR 611.2e/205.1a/400.7: the printed Otherworldly Escort returns as
/// Spirit Detective, not Human, with four charge counters, then stays dead
/// when that Spirit dies. The original identity returns after a zone change.
#[test]
fn commander_otherworldly_escort_spirit_entry_and_second_death() {
    const ORACLE: &str = "Flash\\nWhen this creature dies, if it's not a Spirit, return it to the battlefield under its owner's control with four charge counters on it. It's a Spirit Detective. (It's no longer a Human.)\\n{1}{W}, {T}, Remove a charge counter from this creature: Destroy target creature that dealt damage to you this turn.";
    let mut scenario = GameScenario::new_n_player(4, 42);
    scenario.at_phase(Phase::PreCombatMain);
    let escort = scenario.add_creature_from_oracle(P0, "Otherworldly Escort", 4, 3, ORACLE)
        .with_subtypes(vec!["Human", "Detective"]).id();
    let mut runner = scenario.build();
    runner.state_mut().all_creature_types = vec!["Human".to_string(), "Spirit".to_string(), "Detective".to_string()];
    let die = |runner: &mut engine::game::scenario::GameRunner| {
        let mut events = Vec::new();
        assert!(!move_object_for_test(
            runner.state_mut(),
            ZoneMoveRequest::effect(escort, Zone::Graveyard, escort),
            &mut events,
        ));
        process_triggers(runner.state_mut(), &events);
        runner.advance_until_stack_empty();
        runner.state_mut().layers_dirty.mark_full();
        engine::game::layers::evaluate_layers(runner.state_mut());
    };
    die(&mut runner);
    let returned = &runner.state().objects[&escort];
    assert_eq!(returned.zone, Zone::Battlefield);
    assert_eq!(returned.owner, P0);
    assert_eq!(returned.controller, P0);
    assert_eq!(returned.counters(Reader::Outside).get(&parse_counter_type("charge")), Some(&4));
    let subtypes = &returned.card_types.subtypes;
    assert!(subtypes.iter().any(|t| t.eq_ignore_ascii_case("Spirit")), "{subtypes:?}");
    assert!(subtypes.iter().any(|t| t.eq_ignore_ascii_case("Detective")), "{subtypes:?}");
    assert!(!subtypes.iter().any(|t| t.eq_ignore_ascii_case("Human")), "{subtypes:?}");
    assert_eq!(returned.power(Reader::Outside), Some(4));
    assert_eq!(returned.toughness(Reader::Outside), Some(3));
    die(&mut runner);
    assert!(runner.state().stack.is_empty());
    assert_eq!(runner.state().objects[&escort].zone, Zone::Graveyard);
}
''')
