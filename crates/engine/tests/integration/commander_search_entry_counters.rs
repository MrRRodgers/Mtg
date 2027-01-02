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

/// CR 608.2d / 701.23a: choosing zones is separate from finding a card.
/// Exercise the printed card through real public actions in a four-seat game,
/// including a saved and resumed graveyard-only election.
#[test]
fn vision_quest_elects_zones_before_searching_and_preserves_x_and_shuffle() {
    use engine::game::object_reads::Reader;
    use engine::game::scenario::GameRunner;
    use engine::types::ability::{Effect, SearchZoneSelection};
    use engine::types::actions::GameAction;
    use engine::types::events::{GameEvent, PlayerActionKind};
    use engine::types::game_state::{PersistedGameState, PersistedRestoreFinalization, WaitingFor};
    use engine::types::identifiers::ObjectId;
    use engine::types::keywords::Keyword;
    use engine::types::mana::{ManaCostShard, ManaType, ManaUnit};

    for (selected, find, expected_shuffle, restore) in [
        (vec![Zone::Graveyard], true, 0, true),
        (vec![Zone::Library], true, 1, false),
        (vec![Zone::Graveyard, Zone::Library], true, 1, false),
        (vec![Zone::Library], false, 1, false),
    ] {
        let mut scenario =
            GameScenario::new_with_format(engine::types::format::FormatConfig::commander(), 4, 42);
        scenario.at_phase(Phase::PreCombatMain);
        let library = scenario
            .add_creature_to_library_top(P0, "Library artifact", 2, 2)
            .as_artifact_creature()
            .with_mana_cost(ManaCost::generic(2))
            .id();
        let grave = scenario
            .add_creature_to_graveyard(P0, "Grave artifact", 2, 2)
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
        let mut mana = vec![ManaUnit::new(ManaType::Colorless, ObjectId(999), false, vec![]); 4];
        mana.push(ManaUnit::new(ManaType::Blue, ObjectId(999), false, vec![]));
        mana.push(ManaUnit::new(ManaType::Red, ObjectId(999), false, vec![]));
        scenario.with_mana_pool(P0, mana);
        let mut runner = scenario.build();
        let outcome = runner.cast(spell).x(4).resolve();
        let mut events = outcome.events().to_vec();
        let WaitingFor::ChooseOneOfBranch {
            player, branches, ..
        } = &runner.state().waiting_for
        else {
            panic!(
                "must elect before any library search: {:?}",
                runner.state().waiting_for
            );
        };
        assert_eq!(*player, P0);
        assert_eq!(branches.len(), 3);
        assert!(runner.state().active_library_searches.is_empty());
        assert!(runner.state().active_search_decision_controls.is_empty());
        assert!(!events.iter().any(|event| matches!(
            event,
            GameEvent::HiddenSearchViewed { .. }
                | GameEvent::PlayerPerformedAction {
                    action: PlayerActionKind::SearchedLibrary,
                    ..
                }
        )));
        let index = branches
            .iter()
            .position(|branch| {
                matches!(branch.effect.as_ref(),
            Effect::SearchLibrary { source_zones, zone_selection: SearchZoneSelection::Elected, .. }
            if *source_zones == selected)
            })
            .expect("printed zone set is an option");
        if restore {
            let json = serde_json::to_string(&PersistedGameState::capture(runner.state().clone()))
                .unwrap();
            let state = serde_json::from_str::<PersistedGameState>(&json)
                .unwrap()
                .prepare_for_restore(PersistedRestoreFinalization::DeferUntilRehydrated)
                .unwrap()
                .finalize_after_rehydration(|_| Ok(()))
                .unwrap();
            runner = GameRunner::from_state(state);
        }
        events.extend(
            runner
                .act(GameAction::ChooseBranch { index })
                .unwrap()
                .events,
        );
        let WaitingFor::SearchChoice {
            cards,
            library_owner,
            ..
        } = &runner.state().waiting_for
        else {
            panic!(
                "chosen zones must offer candidates: {:?}",
                runner.state().waiting_for
            );
        };
        assert_eq!(cards.contains(&library), selected.contains(&Zone::Library));
        assert_eq!(cards.contains(&grave), selected.contains(&Zone::Graveyard));
        assert!(!cards.contains(&decoy));
        assert_eq!(
            *library_owner,
            selected.contains(&Zone::Library).then_some(P0)
        );
        let chosen = if selected.contains(&Zone::Graveyard) {
            grave
        } else {
            library
        };
        events.extend(
            runner
                .act(GameAction::SelectCards {
                    cards: if find { vec![chosen] } else { vec![] },
                })
                .unwrap()
                .events,
        );
        if find {
            assert_eq!(runner.state().objects[&chosen].zone, Zone::Battlefield);
            assert_eq!(
                runner.state().objects[&chosen]
                    .counters(Reader::Outside)
                    .get(&CounterType::Plus1Plus1),
                Some(&4)
            );
            assert!(runner.state().objects[&chosen].has_keyword(&Keyword::Haste));
        } else {
            assert_eq!(runner.state().objects[&chosen].zone, Zone::Library);
        }
        assert_eq!(runner.state().objects[&decoy].zone, Zone::Library);
        let count = |kind| {
            events.iter().filter(|e| matches!(e, GameEvent::PlayerPerformedAction { player_id: P0, action, .. } if *action == kind)).count()
        };
        assert_eq!(count(PlayerActionKind::SearchedLibrary), expected_shuffle);
        assert_eq!(count(PlayerActionKind::ShuffledLibrary), expected_shuffle);
        assert!(runner.state().stack.is_empty());
        assert!(runner.state().resolution_stack.is_empty());
        assert!(runner.state().active_library_searches.is_empty());
    }
}

/// The printed Finale payoff is independent of the selected search zone and
/// of whether the hidden search finds anything (CR 608.2c).
#[test]
fn finale_of_devastation_x10_payoff_is_independent_of_search_zone_and_find() {
    use engine::game::object_reads::Reader;
    use engine::types::ability::{Effect, SearchZoneSelection};
    use engine::types::actions::GameAction;
    use engine::types::events::{GameEvent, PlayerActionKind};
    use engine::types::game_state::WaitingFor;
    use engine::types::identifiers::ObjectId;
    use engine::types::keywords::Keyword;
    use engine::types::mana::{ManaCostShard, ManaType, ManaUnit};
    for (x, zone, find) in [
        (9u32, Zone::Graveyard, true),
        (10, Zone::Graveyard, true),
        (10, Zone::Library, false),
        (10, Zone::Library, true),
    ] {
        let mut scenario =
            GameScenario::new_with_format(engine::types::format::FormatConfig::commander(), 4, 42);
        scenario.at_phase(Phase::PreCombatMain);
        let existing = scenario.add_creature(P0, "Already here", 2, 3).id();
        let opponent = scenario
            .add_creature(engine::game::scenario::P1, "Opponent creature", 2, 3)
            .id();
        let library = scenario
            .add_creature_to_library_top(P0, "Library creature", 3, 3)
            .with_mana_cost(ManaCost::generic(3))
            .id();
        let grave = scenario
            .add_creature_to_graveyard(P0, "Grave creature", 3, 3)
            .with_mana_cost(ManaCost::generic(3))
            .id();
        let too_large = scenario
            .add_creature_to_library_top(P0, "Eleven mana creature", 7, 7)
            .with_mana_cost(ManaCost::generic(11))
            .id();
        let spell = scenario.add_spell_to_hand_from_oracle(P0, "Finale of Devastation", false,
            "Search your library and/or graveyard for a creature card with mana value X or less and put it onto the battlefield. If you search your library this way, shuffle. If X is 10 or more, creatures you control get +X/+X and gain haste until end of turn."
        ).with_mana_cost(ManaCost::Cost { shards: vec![ManaCostShard::X, ManaCostShard::Green, ManaCostShard::Green], generic: 0 }).id();
        let mana =
            vec![ManaUnit::new(ManaType::Green, ObjectId(999), false, vec![]); (x + 2) as usize];
        scenario.with_mana_pool(P0, mana);
        let mut runner = scenario.build();
        let outcome = runner.cast(spell).x(x).resolve();
        let mut events = outcome.events().to_vec();
        let WaitingFor::ChooseOneOfBranch { branches, .. } = &runner.state().waiting_for else {
            panic!("no zone election");
        };
        let index = branches.iter().position(|branch| matches!(branch.effect.as_ref(), Effect::SearchLibrary { source_zones, zone_selection: SearchZoneSelection::Elected,.. } if source_zones.as_slice() == [zone])).unwrap();
        events.extend(
            runner
                .act(GameAction::ChooseBranch { index })
                .unwrap()
                .events,
        );
        let WaitingFor::SearchChoice { cards, .. } = &runner.state().waiting_for else {
            panic!("no search choice");
        };
        let chosen = if zone == Zone::Graveyard {
            grave
        } else {
            library
        };
        assert_eq!(cards.as_slice(), &[chosen]);
        assert!(!cards.contains(&too_large));
        events.extend(
            runner
                .act(GameAction::SelectCards {
                    cards: if find { vec![chosen] } else { vec![] },
                })
                .unwrap()
                .events,
        );
        let amount = if x >= 10 { x as i32 } else { 0 };
        let state = runner.state();
        let obj = &state.objects[&existing];
        assert_eq!(
            (obj.power(Reader::Outside), obj.toughness(Reader::Outside)),
            (Some(2 + amount), Some(3 + amount)),
            "existing creature x={x} zone={zone:?} find={find}"
        );
        assert_eq!(obj.has_keyword(&Keyword::Haste), x >= 10);
        assert_eq!(state.objects[&opponent].power(Reader::Outside), Some(2));
        if find {
            let obj = &state.objects[&chosen];
            assert_eq!(obj.zone, Zone::Battlefield);
            assert_eq!(
                (obj.power(Reader::Outside), obj.toughness(Reader::Outside)),
                (Some(3 + amount), Some(3 + amount))
            );
            assert_eq!(obj.has_keyword(&Keyword::Haste), x >= 10);
        } else {
            assert_eq!(state.objects[&chosen].zone, Zone::Library);
        }
        let count = |kind| {
            events.iter().filter(|e| matches!(e, GameEvent::PlayerPerformedAction { player_id: P0, action, .. } if *action == kind)).count()
        };
        assert_eq!(
            count(PlayerActionKind::SearchedLibrary),
            usize::from(zone == Zone::Library)
        );
        assert_eq!(
            count(PlayerActionKind::ShuffledLibrary),
            usize::from(zone == Zone::Library)
        );
        assert!(state.stack.is_empty() && state.resolution_stack.is_empty());
    }
}

#[test]
fn contaminated_drink_draws_announced_x_and_rounds_rad_up_for_controller_only() {
    use engine::types::identifiers::ObjectId;
    use engine::types::mana::{ManaCostShard, ManaType, ManaUnit};
    use engine::types::player::PlayerCounterKind;
    for x in [0u32, 1, 2, 3, 4, 5] {
        let mut scenario =
            GameScenario::new_with_format(engine::types::format::FormatConfig::commander(), 4, 42);
        scenario.at_phase(Phase::PreCombatMain);
        for n in 0..8 {
            scenario.add_land_to_library_top(P0, &format!("Draw card {n}"));
        }
        let spell = scenario
            .add_spell_to_hand_from_oracle(
                P0,
                "Contaminated Drink",
                true,
                "Draw X cards, then you get half X rad counters, rounded up.",
            )
            .with_mana_cost(ManaCost::Cost {
                shards: vec![ManaCostShard::X, ManaCostShard::Blue, ManaCostShard::Black],
                generic: 0,
            })
            .id();
        let mut mana =
            vec![ManaUnit::new(ManaType::Colorless, ObjectId(999), false, vec![]); x as usize];
        mana.push(ManaUnit::new(ManaType::Blue, ObjectId(999), false, vec![]));
        mana.push(ManaUnit::new(ManaType::Black, ObjectId(999), false, vec![]));
        scenario.with_mana_pool(P0, mana);
        let mut runner = scenario.build();
        let initial_library = runner.state().players[P0.0 as usize].library.len();
        runner.cast(spell).x(x).resolve();
        assert_eq!(runner.state().objects[&spell].zone, Zone::Graveyard);
        assert_eq!(
            runner.state().players[P0.0 as usize].library.len(),
            initial_library - x as usize
        );
        assert_eq!(
            runner.state().players[P0.0 as usize].player_counter(&PlayerCounterKind::Rad),
            (x + 1) / 2
        );
        for player in &runner.state().players[1..] {
            assert_eq!(player.player_counter(&PlayerCounterKind::Rad), 0);
        }
        assert!(runner.state().stack.is_empty());
    }
}
