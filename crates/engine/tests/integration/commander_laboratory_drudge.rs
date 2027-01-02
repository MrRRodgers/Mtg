//! Four-player Commander legal action witness for Laboratory Drudge.
//! Not yet compiled; use the exact engine review with this file.
use engine::ai_support::legal_actions;
use engine::game::scenario::{GameRunner, GameScenario, P0, P1};
use engine::types::ability::{AbilityCondition, Effect};
use engine::types::actions::GameAction;
use engine::types::format::FormatConfig;
use engine::types::game_state::WaitingFor;
use engine::types::identifiers::ObjectId;
use engine::types::mana::{ManaColor, ManaCost, ManaCostShard};
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
use engine::types::zones::Zone;
const ORACLE: &str = "At the beginning of each end step, draw a card if you've cast a spell from a graveyard or activated an ability of a card in a graveyard this turn.";
fn board() -> (GameRunner, ObjectId, ObjectId, ObjectId, ObjectId) {
    let mut s = GameScenario::new_with_format(FormatConfig::commander(), 4, 67);
    s.at_phase(Phase::PostCombatMain);
    for player in [P0, P1, PlayerId(2), PlayerId(3)] {
        s.with_library_top(player, &["A", "B", "C", "D", "E", "F"]);
        for _ in 0..4 {
            s.add_basic_land(player, ManaColor::Blue);
        }
        s.add_basic_land(player, ManaColor::Black);
    }
    s.add_creature_from_oracle(P0, "Laboratory Drudge", 3, 4, ORACLE);
    let flash = s
        .add_spell_to_graveyard(P0, "Think Twice", true)
        .with_mana_cost(ManaCost::Cost {
            shards: vec![ManaCostShard::Blue],
            generic: 1,
        })
        .from_oracle_text("Draw a card.\nFlashback {2}{U}")
        .id();
    let hand = s
        .add_spell_to_hand_from_oracle(P0, "Hand spell", true, "Draw a card.")
        .id();
    let enemy = s
        .add_spell_to_graveyard(P1, "Think Twice", true)
        .with_mana_cost(ManaCost::Cost {
            shards: vec![ManaCostShard::Blue],
            generic: 1,
        })
        .from_oracle_text("Draw a card.\nFlashback {2}{U}")
        .id();
    let zombie = s
        .add_creature_to_graveyard(P0, "Dregscape Zombie", 2, 1)
        .from_oracle_text("Unearth {B}")
        .id();
    (s.build(), flash, hand, enemy, zombie)
}
fn end_trigger(r: &mut GameRunner) {
    r.advance_to_phase(Phase::End);
    assert_eq!(r.state().phase, Phase::End);
    assert_eq!(
        r.state().stack.len(),
        1,
        "trigger must exist independently of qualifying history"
    );
}
fn pass_to(r: &mut GameRunner, seat: PlayerId) {
    for _ in 0..4 {
        if matches!(r.state().waiting_for,WaitingFor::Priority{player} if player==seat) {
            return;
        }
        r.act(GameAction::PassPriority).unwrap();
    }
    panic!("no priority for {seat:?}");
}
fn cast(r: &mut GameRunner, id: ObjectId) {
    assert!(legal_actions(r.state())
        .iter()
        .any(|a| matches!(a,GameAction::CastSpell{object_id,..} if *object_id==id)));
    r.cast(id).resolve();
}
#[test]
fn exact_oracle_has_resolution_only_condition() {
    let p = engine::parser::oracle::parse_oracle_text(
        ORACLE,
        "Laboratory Drudge",
        &[],
        &["Creature".into()],
        &["Zombie".into(), "Horror".into()],
    );
    assert!(p.parse_warnings.is_empty(), "{:?}", p.parse_warnings);
    assert_eq!(p.triggers.len(), 1);
    assert!(p.triggers[0].condition.is_none());
    let execute = p.triggers[0].execute.as_ref().unwrap();
    assert!(matches!(&*execute.effect, Effect::Draw { .. }));
    assert_eq!(
        execute.condition,
        Some(AbilityCondition::ControllerCastOrActivatedFromGraveyardThisTurn)
    );
}
#[test]
fn no_graveyard_history_or_hand_spell_does_not_draw() {
    for cast_hand in [false, true] {
        let (mut r, _, hand, _, _) = board();
        if cast_hand {
            cast(&mut r, hand);
        }
        let n = r.state().players[0].hand.len();
        end_trigger(&mut r);
        r.advance_until_stack_empty();
        assert_eq!(r.state().players[0].hand.len(), n);
    }
}
#[test]
fn graveyard_spell_cast_in_response_counts_after_trigger_exists() {
    let (mut r, flash, _, _, _) = board();
    end_trigger(&mut r);
    pass_to(&mut r, P0);
    let n = r.state().players[0].hand.len();
    cast(&mut r, flash);
    assert_eq!(r.state().objects[&flash].zone, Zone::Exile);
    r.advance_until_stack_empty();
    assert_eq!(r.state().players[0].hand.len(), n + 2);
}
#[test]
fn other_seat_graveyard_spell_does_not_count() {
    let (mut r, _, _, enemy, _) = board();
    end_trigger(&mut r);
    pass_to(&mut r, P1);
    let n = r.state().players[0].hand.len();
    cast(&mut r, enemy);
    r.advance_until_stack_empty();
    assert_eq!(r.state().objects[&enemy].zone, Zone::Exile);
    assert_eq!(r.state().players[0].hand.len(), n);
}
#[test]
fn unearth_counts_after_card_moves_out_of_graveyard() {
    let (mut r, _, _, _, zombie) = board();
    let index = legal_actions(r.state())
        .into_iter()
        .find_map(|a| match a {
            GameAction::ActivateAbility {
                source_id,
                ability_index,
                ..
            } if source_id == zombie => Some(ability_index),
            _ => None,
        })
        .expect("legal unearth");
    r.activate(zombie, index).resolve();
    assert_eq!(r.state().objects[&zombie].zone, Zone::Battlefield);
    let n = r.state().players[0].hand.len();
    r.advance_to_phase(Phase::End);
    assert_eq!(r.state().phase, Phase::End);
    r.advance_until_stack_empty();
    assert_eq!(r.state().players[0].hand.len(), n + 1);
}
