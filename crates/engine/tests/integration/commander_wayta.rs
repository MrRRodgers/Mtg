use engine::ai_support::legal_actions;
use engine::game::object_reads::Reader;
use engine::game::scenario::{GameRunner, GameScenario, P0};
use engine::types::ability::TargetRef;
use engine::types::actions::GameAction;
use engine::types::game_state::{CastPaymentMode, WaitingFor};
use engine::types::identifiers::ObjectId;
use engine::types::mana::{ManaType, ManaUnit};
use engine::types::phase::Phase;
use engine::types::player::PlayerId;

const WAYTA: &str = "Haste\n{2}{G}, {T}: Target creature you control fights another target creature. This ability costs {2} less to activate if it targets two creatures you control.\nIf a creature you control being dealt damage causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.";
const RIPJAW: &str = "Whenever this creature is dealt damage, draw a card.";
const GROUNDS: &str = "Activated abilities of creatures you control cost {2} less to activate. This effect can't reduce the mana in that cost to less than one mana.";

struct Board {
    r: GameRunner,
    dog: ObjectId,
    own: ObjectId,
    own_two: ObjectId,
    enemy: ObjectId,
}

fn board(green: usize, generic: usize, reducer: bool, other_own: bool) -> Board {
    let mut s = GameScenario::new_n_player(4, 42);
    s.at_phase(Phase::PreCombatMain);
    let dog = s
        .add_creature_from_oracle(P0, "Wayta, Trainer Prodigy", 1, 5, WAYTA)
        .id();
    let own = if other_own {
        s.add_creature_from_oracle(P0, "Ripjaw Raptor", 4, 5, RIPJAW)
            .id()
    } else {
        dog
    };
    let own_two = if other_own {
        s.add_creature(P0, "Friendly creature", 3, 6).id()
    } else {
        dog
    };
    let enemy = s
        .add_creature_from_oracle(PlayerId(3), "Enemy Ripjaw Raptor", 2, 6, RIPJAW)
        .id();
    s.add_creature(PlayerId(1), "Unselected first enemy", 7, 7);
    s.add_creature(PlayerId(2), "Unselected second enemy", 6, 6);
    if reducer {
        s.add_enchantment_from_oracle(P0, "Training Grounds", GROUNDS);
    }
    for player in [P0, PlayerId(3)] {
        for name in ["Draw A", "Draw B", "Draw C"] {
            s.add_card_to_library_top(player, name);
        }
    }
    s.with_mana_pool(
        P0,
        (0..green)
            .map(|_| ManaUnit::new(ManaType::Green, ObjectId(0), false, vec![]))
            .chain(
                (0..generic)
                    .map(|_| ManaUnit::new(ManaType::Colorless, ObjectId(0), false, vec![])),
            )
            .collect(),
    );
    let mut r = s.build();
    r.state_mut()
        .objects
        .get_mut(&dog)
        .unwrap()
        .has_summoning_sickness = false;
    Board {
        r,
        dog,
        own,
        own_two,
        enemy,
    }
}

fn offered(b: &Board) -> bool {
    legal_actions(b.r.state()).iter().any(|action| {
        matches!(action,
            GameAction::ActivateAbility { source_id, ability_index: 0, .. } if *source_id == b.dog
        )
    })
}

fn pool(b: &Board) -> usize {
    b.r.state().players[0].mana_pool.total()
}

fn announce(b: &mut Board) {
    assert!(offered(b));
    let result =
        b.r.act(GameAction::ActivateAbility {
            source_id: b.dog,
            ability_index: 0,
            payment_mode: CastPaymentMode::Auto,
        })
        .unwrap();
    assert!(result.disposition.is_applied());
    assert!(matches!(
        b.r.state().waiting_for,
        WaitingFor::TargetSelection { .. }
    ));
    assert!(
        !b.r.state().objects[&b.dog].tapped,
        "tap cost must wait until target settlement"
    );
}

#[test]
fn wayta_real_four_player_fight_committed_target_discount_and_damage_triggers() {
    for (generic, reducer, own_pair, expected_spend) in [
        (0, false, true, 1),
        (2, false, true, 1),
        (2, false, false, 3),
        (0, true, false, 1),
        (0, true, true, 1),
    ] {
        let mut b = board(1, generic, reducer, true);
        let hand0 = b.r.state().players[0].hand.len();
        let hand3 = b.r.state().players[3].hand.len();
        let first = b.own;
        let second = if own_pair { b.own_two } else { b.enemy };
        assert!(offered(&b));
        let before = pool(&b);
        announce(&mut b);
        assert_eq!(pool(&b), before, "no mana before target declaration");
        let chosen =
            b.r.act(GameAction::SelectTargets {
                targets: vec![TargetRef::Object(first), TargetRef::Object(second)],
            })
            .unwrap();
        assert!(chosen.disposition.is_applied(), "{chosen:?}");
        assert!(
            b.r.state().objects[&b.dog].tapped,
            "Wayta pays tap exactly once"
        );
        assert_eq!(
            pool(&b),
            before - expected_spend,
            "discount uses BOTH committed targets"
        );
        assert_eq!(
            b.r.state().stack.len(),
            1,
            "fight stays on the stack before priority passes"
        );
        b.r.advance_until_stack_empty();
        assert!(b.r.state().stack.is_empty());
        assert_eq!(
            b.r.state().objects[&first].damage_marked(Reader::Outside),
            if own_pair { 3 } else { 2 }
        );
        assert_eq!(
            b.r.state().objects[&second].damage_marked(Reader::Outside),
            4
        );
        assert_eq!(
            b.r.state().players[0].hand.len(),
            hand0 + 2,
            "own Ripjaw damage causes two triggers, not twice the damage"
        );
        assert_eq!(
            b.r.state().players[3].hand.len(),
            hand3 + usize::from(!own_pair),
            "opponent Ripjaw triggers only once"
        );
    }
}

#[test]
fn wayta_affordability_and_target_distinctness_reject_and_restore() {
    assert!(
        !offered(&board(0, 4, false, true)),
        "generic mana cannot replace required G"
    );
    assert!(
        !offered(&board(1, 0, false, false)),
        "only one controlled creature cannot use the discount"
    );
    let mut b = board(1, 0, false, true);
    announce(&mut b);
    // Picking one's own creature and a hostile target is legal targeting but
    // not a payable activation; no mana, tap, or stack entry may survive.
    let result =
        b.r.act(GameAction::SelectTargets {
            targets: vec![TargetRef::Object(b.own), TargetRef::Object(b.enemy)],
        })
        .unwrap();
    assert!(
        !result.disposition.is_applied(),
        "must reject full-cost pair when only G available"
    );
    assert!(matches!(b.r.state().waiting_for, WaitingFor::Priority { player } if player == P0));
    assert_eq!(pool(&b), 1);
    assert!(!b.r.state().objects[&b.dog].tapped);
    assert!(b.r.state().stack.is_empty());

    announce(&mut b);
    // "Another" disallows using the same creature as both targets.
    let duplicate = b.r.act(GameAction::SelectTargets {
        targets: vec![TargetRef::Object(b.own), TargetRef::Object(b.own)],
    });
    assert!(duplicate.is_err() || !duplicate.unwrap().disposition.is_applied());
    assert_eq!(pool(&b), 1);
    assert!(!b.r.state().objects[&b.dog].tapped);
    assert!(b.r.state().stack.is_empty());
}
