use engine::game::scenario::{GameScenario, P0};
use engine::types::counter::CounterType;
use engine::types::mana::ManaCost;
use engine::types::phase::Phase;
use engine::types::zones::Zone;

#[test]
fn neoform_sacrifices_and_searches_exact_mana_value_with_entry_counter() {
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let sacrifice = scenario
        .add_creature(P0, "Two mana creature", 2, 2)
        .with_mana_cost(ManaCost::generic(2))
        .id();
    let found = scenario
        .add_creature_to_library_top(P0, "Three mana creature", 2, 2)
        .with_mana_cost(ManaCost::generic(3))
        .id();
    let decoy = scenario
        .add_creature_to_library_top(P0, "Four mana creature", 4, 4)
        .with_mana_cost(ManaCost::generic(4))
        .id();
    let neoform = scenario.add_spell_to_hand_from_oracle(
        P0, "Neoform", false,
        "As an additional cost to cast this spell, sacrifice a creature.\nSearch your library for a creature card with mana value equal to 1 plus the sacrificed creature's mana value, put that card onto the battlefield with an additional +1/+1 counter on it, then shuffle.",
    ).with_mana_cost(ManaCost::generic(0)).id();
    let mut runner = scenario.build();
    let outcome = runner
        .cast(neoform)
        .sacrifice_with(&[sacrifice])
        .search_first_legal()
        .resolve();
    assert_eq!(runner.state().objects[&sacrifice].zone, Zone::Graveyard);
    assert_eq!(runner.state().objects[&found].zone, Zone::Battlefield);
    assert_eq!(runner.state().objects[&decoy].zone, Zone::Library);
    outcome.assert_counters(found, CounterType::Plus1Plus1, 1);
    assert!(runner.state().stack.is_empty());
}

#[test]
fn picard_taps_seven_officers_then_delivers_spacecraft_with_seven_charge_counters() {
    use engine::types::counter::parse_counter_type;
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let picard = scenario.add_creature_from_oracle(
        P0, "Captain Jean-Luc Picard", 2, 3,
        "Other creatures you control get +1/+1.\nWhenever you cast a creature or Spacecraft spell, create a 1/1 red Officer creature token.\nTap seven untapped Officers you control: Search your library for a Spacecraft card, put it onto the battlefield with seven charge counters on it, then shuffle.",
    ).with_subtypes(vec!["Human", "Officer"]).id();
    let officers: Vec<_> = (0..7)
        .map(|i| {
            scenario
                .add_creature(P0, &format!("Officer {i}"), 1, 1)
                .with_subtypes(vec!["Officer"])
                .id()
        })
        .collect();
    let found = scenario
        .add_creature_to_library_top(P0, "Test Spacecraft", 0, 1)
        .as_artifact()
        .with_subtypes(vec!["Spacecraft"])
        .id();
    let decoy = scenario
        .add_creature_to_library_top(P0, "Not a Spacecraft", 1, 1)
        .as_artifact()
        .id();
    let mut runner = scenario.build();
    let outcome = runner
        .activate(picard, 0)
        .pay_with(&officers)
        .search_first_legal()
        .resolve();
    assert_eq!(runner.state().objects[&found].zone, Zone::Battlefield);
    assert_eq!(runner.state().objects[&decoy].zone, Zone::Library);
    assert!(officers.iter().all(|id| runner.state().objects[id].tapped));
    outcome.assert_counters(found, parse_counter_type("charge"), 7);
    assert!(runner.state().stack.is_empty());
}

#[test]
fn vision_quest_library_delivery_gets_announced_x_counters_haste_and_one_shuffle() {
    use engine::types::events::{GameEvent, PlayerActionKind};
    use engine::types::identifiers::ObjectId;
    use engine::types::keywords::Keyword;
    use engine::types::mana::{ManaCostShard, ManaType, ManaUnit};
    for x in [3u32, 4] {
        let mut scenario = GameScenario::new();
        scenario.at_phase(Phase::PreCombatMain);
        let found = scenario
            .add_creature_to_library_top(P0, "Artifact creature", 2, 2)
            .as_artifact_creature()
            .with_mana_cost(ManaCost::generic(2))
            .id();
        let decoy = scenario
            .add_creature_to_library_top(P0, "Too expensive", 6, 6)
            .as_artifact_creature()
            .with_mana_cost(ManaCost::generic(6))
            .id();
        let spell = scenario.add_spell_to_hand_from_oracle(
            P0, "Vision Quest", false,
            "Search your library and/or graveyard for an artifact creature card with mana value X or less and put it onto the battlefield with X additional +1/+1 counters on it. If X is 4 or greater, it gains haste until end of turn. If you search your library this way, shuffle.",
        ).with_mana_cost(ManaCost::Cost { shards: vec![ManaCostShard::X, ManaCostShard::Blue, ManaCostShard::Red], generic: 0 }).id();
        let mut mana =
            vec![ManaUnit::new(ManaType::Colorless, ObjectId(999), false, vec![]); x as usize];
        mana.push(ManaUnit::new(ManaType::Blue, ObjectId(999), false, vec![]));
        mana.push(ManaUnit::new(ManaType::Red, ObjectId(999), false, vec![]));
        scenario.with_mana_pool(P0, mana);
        let mut runner = scenario.build();
        let outcome = runner.cast(spell).x(x).search_first_legal().resolve();
        assert_eq!(runner.state().objects[&found].zone, Zone::Battlefield);
        assert_eq!(runner.state().objects[&decoy].zone, Zone::Library);
        outcome.assert_counters(found, CounterType::Plus1Plus1, x);
        assert_eq!(
            runner.state().objects[&found].has_keyword(&Keyword::Haste),
            x >= 4
        );
        assert_eq!(
            outcome
                .events()
                .iter()
                .filter(|e| matches!(
                    e,
                    GameEvent::PlayerPerformedAction {
                        player_id: P0,
                        action: PlayerActionKind::ShuffledLibrary,
                        ..
                    }
                ))
                .count(),
            1
        );
        assert!(runner.state().stack.is_empty());
    }
}
