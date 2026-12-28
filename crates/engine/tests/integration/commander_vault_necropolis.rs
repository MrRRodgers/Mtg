use engine::game::object_reads::Reader;
use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::counter::CounterType;
use engine::types::format::FormatConfig;
use engine::types::identifiers::ObjectId;
use engine::types::mana::{ManaCost, ManaCostShard, ManaType, ManaUnit};
use engine::types::phase::Phase;
use engine::types::player::PlayerCounterKind;
use engine::types::zones::Zone;

const VAULT: &str = "(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)
I — Each player gets three rad counters.
II — Create X 2/2 black Zombie Mutant creature tokens, where X is the total number of rad counters among players.
III — Put two +1/+1 counters on each creature you control that's a Zombie or Mutant.";

#[test]
fn vault_12_all_chapters_sum_only_live_player_rads_and_buff_own_zombies_mutants() {
    let mut scenario = GameScenario::new_with_format(FormatConfig::commander(), 4, 42);
    scenario.at_phase(Phase::PreCombatMain);
    let vault = scenario
        .add_spell_to_hand(P0, "Vault 12: The Necropolis", false)
        .as_enchantment()
        .with_subtypes(vec!["Saga"])
        .from_oracle_text(VAULT)
        .with_mana_cost(ManaCost::Cost {
            shards: vec![ManaCostShard::Black, ManaCostShard::Black],
            generic: 4,
        })
        .id();
    let chapter_two = scenario
        .add_spell_to_hand_from_oracle(
            P0,
            "Lore addition II",
            true,
            "Put a lore counter on target permanent.",
        )
        .with_mana_cost(ManaCost::zero())
        .id();
    let chapter_three = scenario
        .add_spell_to_hand_from_oracle(
            P0,
            "Lore addition III",
            true,
            "Put a lore counter on target permanent.",
        )
        .with_mana_cost(ManaCost::zero())
        .id();
    let decoy = scenario
        .add_creature(P0, "Unrelated creature", 2, 2)
        .with_plus_counters(5)
        .id();
    let own_zombie = scenario
        .add_creature(P0, "Own Zombie", 2, 2)
        .with_subtypes(vec!["Zombie"])
        .id();
    let opponent_zombie = scenario
        .add_creature(P1, "Opponent Zombie", 2, 2)
        .with_subtypes(vec!["Zombie"])
        .id();
    let mut mana = vec![ManaUnit::new(ManaType::Colorless, ObjectId(999), false, vec![]); 4];
    mana.extend(vec![
        ManaUnit::new(
            ManaType::Black,
            ObjectId(999),
            false,
            vec![]
        );
        2
    ]);
    scenario.with_mana_pool(P0, mana);
    let mut runner = scenario.build();
    for (i, initial) in [1, 2, 0, 4].into_iter().enumerate() {
        runner.state_mut().players[i].add_player_counters(&PlayerCounterKind::Rad, initial);
        runner.state_mut().players[i].add_player_counters(&PlayerCounterKind::Experience, 3);
    }
    runner.cast(vault).resolve();
    assert_eq!(runner.state().objects[&vault].zone, Zone::Battlefield);
    for (i, expected) in [4, 5, 3, 7].into_iter().enumerate() {
        assert_eq!(
            runner.state().players[i].player_counter(&PlayerCounterKind::Rad),
            expected
        );
    }
    runner.cast(chapter_two).target_object(vault).resolve();
    let tokens: Vec<_> = runner
        .state()
        .objects
        .values()
        .filter(|o| o.zone == Zone::Battlefield && o.is_token && o.controller == P0)
        .map(|o| o.id)
        .collect();
    assert_eq!(tokens.len(), 19);
    for id in &tokens {
        let token = &runner.state().objects[id];
        assert!(token.card_types.subtypes.iter().any(|s| s == "Zombie"));
        assert!(token.card_types.subtypes.iter().any(|s| s == "Mutant"));
        assert_eq!(
            (
                token.power(Reader::Outside),
                token.toughness(Reader::Outside)
            ),
            (Some(2), Some(2))
        );
    }
    runner.cast(chapter_three).target_object(vault).resolve();
    let counters = |id| {
        runner.state().objects[&id]
            .counters(Reader::Outside)
            .get(&CounterType::Plus1Plus1)
            .copied()
            .unwrap_or(0)
    };
    for id in tokens {
        assert_eq!(counters(id), 2);
    }
    assert_eq!(counters(own_zombie), 2);
    assert_eq!(counters(opponent_zombie), 0);
    assert_eq!(counters(decoy), 5);
    assert_eq!(runner.state().objects[&vault].zone, Zone::Graveyard);
    assert!(runner.state().stack.is_empty());
}
