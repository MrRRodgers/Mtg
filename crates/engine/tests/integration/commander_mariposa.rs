use engine::game::scenario::{GameScenario, P0};
use engine::types::actions::GameAction;
use engine::types::format::FormatConfig;
use engine::types::game_state::WaitingFor;
use engine::types::identifiers::ObjectId;
use engine::types::mana::{ManaCost, ManaType, ManaUnit};
use engine::types::phase::Phase;
use engine::types::player::PlayerCounterKind;
use engine::types::zones::Zone;

const ORACLE: &str = "You may have this land enter tapped. If you do, you get two rad counters.
{T}: Add {C}.
{5}, {T}: Draw a card. This ability costs {1} less to activate for each rad counter you have.";

#[test]
fn mariposa_real_optional_entry_and_rad_discount_four_seats() {
    for accept in [true, false] {
        let mut scenario = GameScenario::new_with_format(FormatConfig::commander(), 4, 42);
        scenario.at_phase(Phase::PreCombatMain);
        let land = scenario
            .add_land_to_hand(P0, "Mariposa Military Base")
            .from_oracle_text(ORACLE)
            .id();
        let untapper = scenario
            .add_spell_to_hand_from_oracle(P0, "Untap fixture", true, "Untap target permanent.")
            .with_mana_cost(ManaCost::zero())
            .id();
        scenario.add_land_to_library_top(P0, "Drawn card");
        scenario.with_mana_pool(
            P0,
            vec![ManaUnit::new(ManaType::Colorless, ObjectId(999), false, vec![]); 4],
        );
        let mut r = scenario.build();
        r.state_mut().players[P0.0 as usize].add_player_counters(&PlayerCounterKind::Rad, 1);
        let card_id = r.state().objects[&land].card_id;
        r.act(GameAction::PlayLand {
            object_id: land,
            card_id,
        })
        .expect("legal land drop");
        assert!(
            matches!(r.state().waiting_for, WaitingFor::ReplacementChoice {player,..} if player==P0)
        );
        assert_eq!(
            r.state().players[P0.0 as usize].player_counter(&PlayerCounterKind::Rad),
            1
        );
        r.act(GameAction::ChooseReplacement {
            index: if accept { 0 } else { 1 },
        })
        .expect("optional entry choice");
        assert_eq!(r.state().objects[&land].zone, Zone::Battlefield);
        assert_eq!(r.state().objects[&land].tapped, accept);
        assert_eq!(
            r.state().players[P0.0 as usize].player_counter(&PlayerCounterKind::Rad),
            if accept { 3 } else { 1 }
        );
        for player in &r.state().players[1..] {
            assert_eq!(player.player_counter(&PlayerCounterKind::Rad), 0);
        }
        assert!(r.state().stack.is_empty());
        if accept {
            r.cast(untapper).target_object(land).resolve();
        }
        let before = r.state().players[P0.0 as usize].mana_pool.total();
        let lib = r.state().players[P0.0 as usize].library.len();
        r.activate(land, 1).resolve();
        assert!(r.state().objects[&land].tapped);
        assert_eq!(r.state().players[P0.0 as usize].library.len(), lib - 1);
        assert_eq!(
            r.state().players[P0.0 as usize].mana_pool.total(),
            before - if accept { 2 } else { 4 }
        );
    }
}

#[test]
fn mariposa_decline_entry_can_tap_for_colorless() {
    let mut scenario = GameScenario::new_with_format(FormatConfig::commander(), 4, 42);
    scenario.at_phase(Phase::PreCombatMain);
    let land = scenario
        .add_land_to_hand(P0, "Mariposa Military Base")
        .from_oracle_text(ORACLE)
        .id();
    let mut r = scenario.build();
    let card_id = r.state().objects[&land].card_id;
    r.act(GameAction::PlayLand {
        object_id: land,
        card_id,
    })
    .expect("legal land drop");
    r.act(GameAction::ChooseReplacement { index: 1 })
        .expect("decline");
    r.activate(land, 0).resolve();
    assert_eq!(r.state().players[P0.0 as usize].mana_pool.total(), 1);
    assert!(r.state().objects[&land].tapped);
}
