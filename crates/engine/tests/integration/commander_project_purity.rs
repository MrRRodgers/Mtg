//! Printed Struggle for Project Purity: both exclusive entrance modes.
use engine::game::combat::AttackTarget;
use engine::game::scenario::{GameRunner, GameScenario, P0, P1};
use engine::parser::oracle::parse_oracle_text;
use engine::types::ability::{
    AggregateFunction, DamageChannel, Effect, QuantityExpr, QuantityRef, TargetFilter,
};
use engine::types::actions::GameAction;
use engine::types::game_state::WaitingFor;
use engine::types::mana::ManaCost;
use engine::types::phase::Phase;
use engine::types::player::{PlayerCounterKind, PlayerId};
use engine::types::zones::Zone;

const P2: PlayerId = PlayerId(2);
const P3: PlayerId = PlayerId(3);
const CARD: &str="As this enchantment enters, choose Brotherhood or Enclave.\n• Brotherhood — At the beginning of your upkeep, each opponent draws a card. You draw a card for each card drawn this way.\n• Enclave — Whenever a player attacks you with one or more creatures, that player gets twice that many rad counters.";
const REFLECTION: &str = "If you would draw a card, draw two cards instead.";
const INSIGHT: &str="If you would draw a card except the first one you draw in each of your draw steps, draw two cards instead.";
const THIEF: &str="Flash\nIf an opponent would draw a card except the first one they draw in each of their draw steps, instead that player skips that draw and you draw a card.";
const NARSET: &str="Each opponent can't draw more than one card each turn.\n[−2]: Look at the top four cards of your library. You may reveal a noncreature, nonland card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.";

#[test]
fn purity_parser_scopes_aggregate_and_actual_defender() {
    let p = parse_oracle_text(
        CARD,
        "Struggle for Project Purity",
        &[],
        &["Enchantment".into()],
        &[],
    );
    assert_eq!(p.replacements.len(), 1);
    assert_eq!(p.triggers.len(), 2);
    let brother = p
        .triggers
        .iter()
        .find(|t| t.phase == Some(Phase::Upkeep))
        .unwrap();
    let tail = brother
        .execute
        .as_ref()
        .unwrap()
        .sub_ability
        .as_ref()
        .unwrap();
    assert!(
        matches!(
            &*tail.effect,
            Effect::Draw {
                count: QuantityExpr::Ref {
                    qty: QuantityRef::PreviousEffectAmount {
                        channel: DamageChannel::Total,
                        aggregate: AggregateFunction::Sum
                    }
                },
                target: TargetFilter::Controller
            }
        ),
        "{tail:?}"
    );
    let enclave = p.triggers.iter().find(|t| t.phase.is_none()).unwrap();
    assert_eq!(enclave.valid_target, Some(TargetFilter::Controller));
    assert!(enclave.batched);
}

fn step(r: &mut GameRunner) {
    match &r.state().waiting_for {
        WaitingFor::Priority { .. } => {
            r.act(GameAction::PassPriority).unwrap();
        }
        WaitingFor::DeclareAttackers { .. } => {
            r.declare_attackers(&[]).unwrap();
        }
        WaitingFor::ReplacementChoice { .. } => {
            r.act(GameAction::ChooseReplacement { index: 0 }).unwrap();
        }
        WaitingFor::DiscardToHandSize { cards, count, .. } => {
            let cards = cards.iter().take(*count).copied().collect();
            r.act(GameAction::SelectCards { cards }).unwrap();
        }
        WaitingFor::OrderTriggers { triggers, .. } => {
            let order = (0..triggers.len()).collect();
            r.act(GameAction::OrderTriggers { order }).unwrap();
        }
        other => panic!("unexpected prompt {other:?}"),
    }
}
fn cast_purity(s: &mut GameScenario) -> engine::types::identifiers::ObjectId {
    s.add_enchantment_to_hand_from_oracle(P0, "Struggle for Project Purity", CARD)
        .with_mana_cost(ManaCost::generic(0))
        .id()
}
fn library(s: &mut GameScenario) {
    for p in [P0, P1, P2, P3] {
        s.with_library_top(p, &["Library"; 30]);
    }
}
fn next_own_upkeep(r: &mut GameRunner) {
    let before = r.state().turn_number;
    for _ in 0..700 {
        if r.state().turn_number > before
            && r.state().active_player == P0
            && r.state().phase == Phase::Upkeep
        {
            return;
        }
        step(r);
    }
    panic!("next own upkeep not reached");
}
fn hands(r: &GameRunner) -> [usize; 4] {
    std::array::from_fn(|i| r.state().players[i].hand.len())
}

#[test]
fn purity_brotherhood_actual_draws_and_replacements() {
    for (case, expected) in [
        ("plain", [3, 1, 1, 1]),
        ("double", [4, 2, 1, 1]),
        ("double-paused", [6, 4, 1, 1]),
        ("prevent", [2, 0, 1, 1]),
        ("redirect", [3, 0, 0, 0]),
        ("enclave", [0, 0, 0, 0]),
    ] {
        println!("case {case}");
        let mut s = GameScenario::new_n_player(4, 42);
        s.at_phase(Phase::PreCombatMain);
        library(&mut s);
        if case == "double" || case == "double-paused" {
            s.add_enchantment_from_oracle(P1, "Thought Reflection", REFLECTION);
        }
        if case == "double-paused" {
            s.add_enchantment_from_oracle(P1, "Teferi's Ageless Insight", INSIGHT);
        }
        if case == "prevent" {
            s.add_planeswalker_from_oracle(P0, "Narset, Parter of Veils", "Narset", 5, NARSET);
        }
        if case == "redirect" {
            s.add_creature(P0, "Notion Thief", 3, 1)
                .from_oracle_text_with_keywords(&["Flash"], THIEF);
        }
        let card = cast_purity(&mut s);
        let mut r = s.build();
        r.cast(card)
            .choose_option(if case == "enclave" {
                "Enclave"
            } else {
                "Brotherhood"
            })
            .resolve();
        assert_eq!(r.state().objects[&card].zone, Zone::Battlefield);
        next_own_upkeep(&mut r);
        if case == "prevent" {
            r.state_mut().players[1].cards_drawn_this_turn = 1;
        }
        let before = hands(&r);
        if case != "enclave" {
            assert!(
                !r.state().stack.is_empty(),
                "missing Brotherhood trigger {case}"
            );
        }
        for _ in 0..180 {
            if r.state().stack.is_empty()
                && r.state().active_draw_sequence().is_none()
                && matches!(r.state().waiting_for, WaitingFor::Priority { .. })
            {
                break;
            }
            step(&mut r);
        }
        let after = hands(&r);
        let delta = std::array::from_fn::<_, 4, _>(|i| after[i] - before[i]);
        println!("verified {case}: {delta:?}");
        assert_eq!(delta, expected, "{case}");
    }
}

#[test]
fn purity_enclave_counts_only_creatures_attacking_you() {
    for (label, at_you, expected) in [
        ("Enclave", 2usize, 4),
        ("Enclave", 1, 2),
        ("Enclave", 0, 0),
        ("Brotherhood", 2, 0),
    ] {
        let mut s = GameScenario::new_n_player(4, 42);
        s.at_phase(Phase::PreCombatMain);
        library(&mut s);
        let card = cast_purity(&mut s);
        let walker = s
            .add_planeswalker_from_oracle(P0, "Walker", "Jace", 5, "")
            .id();
        let attackers = (0..4)
            .map(|i| s.add_creature(P1, &format!("Attacker {i}"), 1, 1).id())
            .collect::<Vec<_>>();
        let mut r = s.build();
        r.cast(card).choose_option(label).resolve();
        r.state_mut().active_player = P1;
        r.state_mut().priority_player = P1;
        r.state_mut().waiting_for = WaitingFor::Priority { player: P1 };
        r.advance_to_combat();
        let attacks = attackers
            .iter()
            .enumerate()
            .map(|(i, id)| {
                (
                    *id,
                    if i < at_you {
                        AttackTarget::Player(P0)
                    } else if i == 3 {
                        AttackTarget::Planeswalker(walker)
                    } else {
                        AttackTarget::Player(P2)
                    },
                )
            })
            .collect::<Vec<_>>();
        r.declare_attackers(&attacks).unwrap();
        r.advance_until_stack_empty();
        for p in [P0, P1, P2, P3] {
            assert_eq!(
                r.state().players[p.0 as usize].player_counter(&PlayerCounterKind::Rad),
                if p == P1 { expected } else { 0 },
                "label {label} at_you {at_you} player {p:?}"
            );
        }
    }
}
