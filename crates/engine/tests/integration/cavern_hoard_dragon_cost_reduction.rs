//! Cavern-Hoard Dragon's spell-cost reduction uses the greatest artifact count
//! among opponents, not the caster's artifact count or the total artifact count.

use engine::game::casting::display_spell_cost;
use engine::game::object_reads::Reader;
use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::counter::CounterType;
use engine::types::identifiers::ObjectId;
use engine::types::mana::{ManaCost, ManaCostShard, ManaType, ManaUnit};
use engine::types::phase::Phase;
use engine::types::zones::Zone;
use engine::types::PlayerId;

const P2: PlayerId = PlayerId(2);

const ORACLE: &str = "This spell costs {X} less to cast, where X is the greatest number of artifacts an opponent controls.\n\
Flying, trample, haste\n\
Whenever this creature deals combat damage to a player, you create a Treasure token for each artifact that player controls.";

const INVESTIGATOR_ORACLE: &str = "This artifact enters with a number of suspect counters on it equal to the greatest number of creatures a player controls.\n\
{2}, {T}, Remove a suspect counter from this artifact: Draw a card.\n\
{2}, Sacrifice this artifact: Draw a card.";

fn printed_cost() -> ManaCost {
    ManaCost::Cost {
        shards: vec![ManaCostShard::Red, ManaCostShard::Red],
        generic: 7,
    }
}

fn reduced_cost() -> ManaCost {
    ManaCost::Cost {
        shards: vec![ManaCostShard::Red, ManaCostShard::Red],
        generic: 4,
    }
}

fn exact_payment() -> Vec<ManaUnit> {
    [
        ManaType::Colorless,
        ManaType::Colorless,
        ManaType::Colorless,
        ManaType::Colorless,
        ManaType::Red,
        ManaType::Red,
    ]
    .into_iter()
    .map(|kind| ManaUnit::new(kind, ObjectId(0), false, vec![]))
    .collect()
}

fn add_artifacts(scenario: &mut GameScenario, player: PlayerId, count: usize) {
    for index in 0..count {
        scenario
            .add_creature(player, &format!("Test Artifact {index}"), 1, 1)
            .as_artifact();
    }
}

#[test]
fn cavern_hoard_dragon_uses_greatest_opponent_artifact_count_when_cast() {
    let mut scenario = GameScenario::new_n_player(3, 42);
    scenario.at_phase(Phase::PreCombatMain);

    // P0=5, P1=1, P2=3. The correct per-opponent maximum is 3. Summing the
    // opponents would yield 4; including the caster would yield 5.
    add_artifacts(&mut scenario, P0, 5);
    add_artifacts(&mut scenario, P1, 1);
    add_artifacts(&mut scenario, P2, 3);
    let dragon = scenario
        .add_creature_to_hand_from_oracle(P0, "Cavern-Hoard Dragon", 6, 6, ORACLE)
        .with_mana_cost(printed_cost())
        .id();
    scenario.with_mana_pool(P0, exact_payment());

    let mut runner = scenario.build();
    assert_eq!(
        display_spell_cost(runner.state(), P0, dragon),
        Some(reduced_cost()),
        "the cost must be {{4}}{{R}}{{R}}: reduce {{7}}{{R}}{{R}} by the opponent's three artifacts"
    );

    let outcome = runner.cast(dragon).resolve();
    assert_eq!(
        outcome.zone_of(dragon),
        Zone::Battlefield,
        "the full Oracle card must be castable with exactly the reduced cost"
    );
}

#[test]
fn cavern_hoard_dragon_has_no_reduction_when_opponents_control_no_artifacts() {
    let mut scenario = GameScenario::new_n_player(3, 42);
    scenario.at_phase(Phase::PreCombatMain);
    add_artifacts(&mut scenario, P0, 5);
    let dragon = scenario
        .add_creature_to_hand_from_oracle(P0, "Cavern-Hoard Dragon", 6, 6, ORACLE)
        .with_mana_cost(printed_cost())
        .id();

    let runner = scenario.build();
    assert_eq!(
        display_spell_cost(runner.state(), P0, dragon),
        Some(printed_cost()),
        "the caster's five artifacts must not reduce the cost when both opponents control none"
    );
}

#[test]
fn investigators_journal_enters_with_greatest_per_player_creature_count() {
    let mut scenario = GameScenario::new_n_player(3, 42);
    scenario.at_phase(Phase::PreCombatMain);
    for (player, count) in [(P0, 2), (P1, 1), (P2, 3)] {
        for index in 0..count {
            scenario.add_creature(player, &format!("Test Creature {player:?} {index}"), 1, 1);
        }
    }
    let journal = scenario
        .add_artifact_to_hand_from_oracle(P0, "Investigator's Journal", INVESTIGATOR_ORACLE)
        .with_mana_cost(ManaCost::generic(2))
        .id();
    scenario.with_mana_pool(
        P0,
        vec![
            ManaUnit::new(ManaType::Colorless, ObjectId(0), false, vec![]),
            ManaUnit::new(ManaType::Colorless, ObjectId(0), false, vec![]),
        ],
    );

    let mut runner = scenario.build();
    let outcome = runner.cast(journal).resolve();
    assert_eq!(outcome.zone_of(journal), Zone::Battlefield);
    assert_eq!(
        outcome.state().objects[&journal]
            .counters(Reader::Outside)
            .get(&CounterType::Generic("suspect".to_string()))
            .copied(),
        Some(3),
        "the 2/1/3 creature distribution must yield max 3, not sum 6 or fixed 1"
    );
}

const MEGASLOTH: &str = "This spell costs {1} less to cast for each counter among players and permanents.\nTrample\nThis creature enters tapped.";

#[test]
fn lumbering_megasloth_mixed_counter_census_actual_four_seat_cast() {
    use engine::types::{keywords::Keyword, player::PlayerCounterKind};
    for (extra_ticket, expected_generic) in [(0, 2), (1, 1), (20, 0)] {
        let mut s = GameScenario::new_n_player(4, 42);
        s.at_phase(Phase::PreCombatMain);
        let p3 = PlayerId(3);
        let creature = s
            .add_creature(P0, "Counted creature", 2, 2)
            .with_plus_counters(1)
            .id();
        let land = s.add_land(P1, "Counted land").id();
        let artifact = s.add_artifact_from_oracle(P2, "Counted artifact", "").id();
        let enchantment = s
            .add_enchantment_from_oracle(p3, "Counted enchantment", "")
            .id();
        s.with_counter(land, CounterType::Generic("charge".into()), 1);
        s.with_counter(artifact, CounterType::Generic("charge".into()), 1);
        s.with_counter(enchantment, CounterType::Generic("quest".into()), 1);
        let graveyard = s
            .add_creature_to_graveyard(P0, "Excluded graveyard", 2, 2)
            .id();
        let exile = s.add_creature_to_exile(P1, "Excluded exile", 2, 2).id();
        s.with_counter(graveyard, CounterType::Plus1Plus1, 10);
        s.with_counter(exile, CounterType::Time, 10);
        let sloth = s
            .add_creature_to_hand_from_oracle(P0, "Lumbering Megasloth", 8, 8, MEGASLOTH)
            .with_mana_cost(ManaCost::Cost {
                generic: 10,
                shards: vec![ManaCostShard::Green, ManaCostShard::Green],
            })
            .from_oracle_text_with_keywords(&["Trample"], MEGASLOTH)
            .id();
        let cost = |generic| ManaCost::Cost {
            generic,
            shards: vec![ManaCostShard::Green, ManaCostShard::Green],
        };
        let mut mana = vec![ManaType::Green, ManaType::Green];
        mana.extend(std::iter::repeat_n(
            ManaType::Colorless,
            expected_generic as usize,
        ));
        s.with_mana_pool(
            P0,
            mana.into_iter()
                .map(|k| ManaUnit::new(k, ObjectId(0), false, vec![]))
                .collect(),
        );
        let mut r = s.build();
        r.state_mut().players[0].energy = 1;
        r.state_mut().players[1].add_player_counters(&PlayerCounterKind::Poison, 1);
        r.state_mut().players[2].add_player_counters(&PlayerCounterKind::Rad, 1);
        r.state_mut().players[3].add_player_counters(&PlayerCounterKind::Experience, 1);
        assert_eq!(
            display_spell_cost(r.state(), P0, sloth),
            Some(cost(2)),
            "initial census = 8, not other zones"
        );
        assert_eq!(r.state().objects[&creature].zone, Zone::Battlefield);
        // A live change on the fourth seat before casting must change the price.
        r.state_mut().players[3].add_player_counters(&PlayerCounterKind::Ticket, extra_ticket);
        assert_eq!(
            display_spell_cost(r.state(), P0, sloth),
            Some(cost(expected_generic))
        );
        let outcome = r.cast(sloth).resolve();
        assert_eq!(outcome.zone_of(sloth), Zone::Battlefield);
        let obj = &outcome.state().objects[&sloth];
        assert!(obj.has_keyword(&Keyword::Trample));
        assert!(obj.tapped, "printed tapped-entry replacement must survive");
        assert_eq!(obj.mana_cost.mana_value(), 12);
    }
}
