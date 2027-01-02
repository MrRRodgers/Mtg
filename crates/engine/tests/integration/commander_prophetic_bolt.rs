use engine::game::engine::apply;
use engine::game::scenario::{GameScenario, P0, P1};
use engine::game::visibility::filter_state_for_viewer;
use engine::types::actions::GameAction;
use engine::types::game_state::WaitingFor;
use engine::types::identifiers::ObjectId;
use engine::types::mana::{ManaColor, ManaCost, ManaCostShard};
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
use engine::types::zones::Zone;

const ORACLE: &str = "Prophetic Bolt deals 4 damage to any target. Look at the top four cards of your library. Put one of those cards into your hand and the rest on the bottom of your library in any order.";

fn select(cards: Vec<ObjectId>) -> GameAction {
    GameAction::SelectCards { cards }
}

#[test]
fn prophetic_bolt_keeps_one_and_offers_private_bottom_arrangement() {
    for size in [1usize, 2, 3, 6] {
        let mut s = GameScenario::new_n_player(4, 42);
        s.at_phase(Phase::PreCombatMain);
        for color in [ManaColor::Blue, ManaColor::Red, ManaColor::Blue, ManaColor::Red, ManaColor::Blue] {
            s.add_basic_land(P0, color);
        }
        let bolt = s
            .add_spell_to_hand_from_oracle(P0, "Prophetic Bolt", true, ORACLE)
            .with_mana_cost(ManaCost::Cost { shards: vec![ManaCostShard::Blue, ManaCostShard::Red], generic: 3 })
            .id();
        for i in 0..size {
            s.add_creature_to_library_top(P0, &format!("Library creature {i}"), 2, 2);
        }
        let mut r = s.build();
        let life = r.state().players[1].life;
        let initial = r.state().players[0].library.iter().copied().collect::<Vec<_>>();
        assert_eq!(initial.len(), size);
        r.cast(bolt).target_player(P1).commit();
        r.advance_until_stack_empty();
        assert_eq!(r.state().players[1].life, life - 4);
        let looked = initial[..size.min(4)].to_vec();
        assert!(matches!(&r.state().waiting_for, WaitingFor::DigChoice { player: P0, cards, keep_count: 1, up_to: false, .. } if cards == &looked));
        let keep = *looked.last().unwrap();
        let rest = looked[..looked.len()-1].to_vec();
        r.act(select(vec![keep])).unwrap();
        if rest.len() >= 2 {
            assert!(matches!(&r.state().waiting_for, WaitingFor::DigRestSplitChoice { player: P0, library_owner: P0, cards, top_count: 0, bottom_count, completion: Some(_), .. } if cards == &rest && *bottom_count == rest.len()));
            let own = filter_state_for_viewer(r.state(), P0);
            assert!(matches!(&own.waiting_for, WaitingFor::DigRestSplitChoice { cards, completion: None, .. } if cards == &rest));
            for viewer in [P1, PlayerId(2), PlayerId(3)] {
                let view = filter_state_for_viewer(r.state(), viewer);
                assert!(matches!(&view.waiting_for, WaitingFor::DigRestSplitChoice { cards, completion: None, .. } if cards == &vec![ObjectId(0); rest.len()]));
                for id in &rest {
                    assert_eq!(view.objects[id].name, "Hidden Card");
                }
            }
            assert!(apply(r.state_mut(), P1, select(rest.clone())).is_err());
            assert!(r.act(select(vec![rest[0]; rest.len()])).is_err());
            r.act(select(rest.iter().rev().copied().collect())).unwrap();
        }
        assert!(matches!(r.state().waiting_for, WaitingFor::Priority { .. }));
        assert_eq!(r.state().objects[&bolt].zone, Zone::Graveyard);
        assert!(r.state().players[0].hand.contains(&keep));
        let expected = initial[looked.len()..].iter().chain(rest.iter().rev()).copied().collect::<Vec<_>>();
        assert!(r.state().players[0].library.iter().eq(expected.iter()));
        assert!(r.state().stack.is_empty() && r.state().resolution_stack.is_empty());
        assert!(r.state().private_look_ids.is_empty() && r.state().revealed_cards.is_empty());
    }
}
