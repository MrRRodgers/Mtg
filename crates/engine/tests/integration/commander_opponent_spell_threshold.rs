//! CR 601.2b + 102.2: Mindbreak Trap requires three casts from one opponent.
//! History uses the production ledger writer; the legal action gate and actual
//! cast pipeline use the parsed card, not a synthetic condition.
use engine::ai_support::legal_actions;
use engine::game::restrictions::record_spell_cast;
use engine::game::scenario::{GameRunner, GameScenario, P0};
use engine::types::actions::GameAction;
use engine::types::format::FormatConfig;
use engine::types::game_state::CastingVariant;
use engine::types::identifiers::ObjectId;
use engine::types::mana::{ManaCost, ManaCostShard};
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
use engine::types::zones::Zone;

const TRAP: &str = "If an opponent cast three or more spells this turn, you may pay {0} rather than pay this spell's mana cost.\nExile any number of target spells.";

fn scenario(history: [usize; 4]) -> (GameRunner, ObjectId, ObjectId) {
    let mut s = GameScenario::new_with_format(FormatConfig::commander(), 4, 42);
    s.at_phase(Phase::PreCombatMain);
    let trap = s
        .add_spell_to_hand_from_oracle(P0, "Mindbreak Trap", true, TRAP)
        .with_mana_cost(ManaCost::Cost {
            generic: 2,
            shards: vec![ManaCostShard::Blue; 2],
        })
        .id();
    let scorn = s.add_spell_to_hand_from_oracle(P0, "Ertai's Scorn", true,
        "This spell costs {U} less to cast if an opponent cast two or more spells this turn.\nCounter target spell.")
        .with_mana_cost(ManaCost::Cost { generic: 1, shards: vec![ManaCostShard::Blue; 2] })
        .id();
    let witnesses: Vec<_> = (0..4)
        .map(|seat| {
            s.add_spell_to_hand(PlayerId(seat), "Cast-history witness", true)
                .with_mana_cost(ManaCost::zero())
                .id()
        })
        .collect();
    let mut r = s.build();
    for (seat, count) in history.into_iter().enumerate() {
        let id = witnesses[seat];
        let obj = r.state().objects[&id].clone();
        for _ in 0..count {
            record_spell_cast(
                r.state_mut(),
                PlayerId(seat as u8),
                &obj,
                CastingVariant::Normal,
            )
            .expect("cast journal should record each actual cast occurrence");
        }
    }
    (r, trap, scorn)
}

fn offered(r: &GameRunner, id: ObjectId) -> bool {
    legal_actions(r.state())
        .iter()
        .any(|a| matches!(a, GameAction::CastSpell { object_id, .. } if *object_id == id))
}

#[test]
fn mindbreak_trap_no_free_cast_when_three_opponents_cast_once_each() {
    let (r, trap, _) = scenario([0, 1, 1, 1]);
    assert!(
        !offered(&r, trap),
        "combined three spells is not sufficient"
    );
}

#[test]
fn mindbreak_trap_no_free_cast_after_own_three_spells() {
    let (r, trap, _) = scenario([3, 0, 0, 0]);
    assert!(!offered(&r, trap), "your own casts never qualify");
}

#[test]
fn mindbreak_trap_free_cast_after_single_opponent_casts_three() {
    let (mut r, trap, _) = scenario([0, 0, 3, 1]);
    assert!(offered(&r, trap), "third cast by one opponent qualifies");
    // CR 115.1: any number of targets includes zero. The player starts with
    // no mana; only the elected zero-mana alternative makes this cast legal.
    r.cast(trap).accept_optional().resolve();
    assert_eq!(r.state().objects[&trap].zone, Zone::Graveyard);
}

#[test]
fn mindbreak_trap_does_not_treat_two_plus_one_as_three_by_one_opponent() {
    let (r, trap, _) = scenario([0, 2, 1, 0]);
    assert!(!offered(&r, trap));
}

#[test]
fn ertais_scorn_reduces_only_if_one_opponent_cast_twice() {
    use engine::game::casting::effective_spell_cost;
    let (split, _, scorn) = scenario([0, 1, 1, 0]);
    assert_eq!(
        effective_spell_cost(split.state(), P0, scorn),
        Some(ManaCost::Cost {
            generic: 1,
            shards: vec![ManaCostShard::Blue; 2]
        })
    );
    let (same, _, scorn) = scenario([0, 2, 0, 0]);
    assert_eq!(
        effective_spell_cost(same.state(), P0, scorn),
        Some(ManaCost::Cost {
            generic: 1,
            shards: vec![ManaCostShard::Blue]
        })
    );
}
