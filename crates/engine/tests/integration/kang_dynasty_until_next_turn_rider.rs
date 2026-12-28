//! Kang Dynasty — "until your next turn" delayed combat-damage rider (Gap C).
//!
//! Verified Oracle text (`client/public/card-data.json`,
//! `jq '.["kang dynasty"].oracle_text'`), chapters I/II:
//!   "For each opponent, tap up to one target creature that player controls. Goad
//!    those creatures. Until your next turn, whenever any of those creatures deals
//!    combat damage to a player, draw a card."
//!
//! Pins:
//!   - Gap A: "any of those creatures" → `ParentTarget`, `DamageDone`/`CombatOnly`,
//!     recipient a player; inner `Draw`.
//!   - Gap C: the rider's stated "until your next turn" duration lands on the
//!     `WheneverEvent`'s `expiry` (`UntilControllersNextTurn`), NOT the enclosing
//!     ability's `duration`. This is load-bearing: goaded creatures attack on
//!     opponents' turns AFTER the creating turn's cleanup (CR 701.15a), so a
//!     default `EndOfTurn` `WheneverEvent` would be purged before it could fire.

use engine::game::ability_utils::build_resolved_from_def;
use engine::game::effects::resolve_ability_chain;
use engine::game::scenario::{GameRunner, GameScenario, P0, P1};
use engine::parser::oracle_effect::parse_effect_chain;
use engine::types::ability::{
    AbilityDefinition, AbilityKind, DamageKindFilter, DelayedTriggerCondition, Effect,
    QuantityExpr, TargetFilter, TargetRef, TriggerDefinition, TurnGate, WheneverEventExpiry,
};
use engine::types::game_state::GameState;
use engine::types::phase::Phase;
use engine::types::triggers::TriggerMode;

/// Chapters I/II effect chain (the tap/goad/rider clause).
const KANG_CHAPTER: &str = "For each opponent, tap up to one target creature that \
    player controls. Goad those creatures. Until your next turn, whenever any of \
    those creatures deals combat damage to a player, draw a card.";

fn find_delayed(ability: &AbilityDefinition) -> &Effect {
    let mut cur = ability;
    loop {
        if matches!(&*cur.effect, Effect::CreateDelayedTrigger { .. }) {
            return &cur.effect;
        }
        cur = cur
            .sub_ability
            .as_deref()
            .expect("CreateDelayedTrigger must appear in the chapter chain");
    }
}

#[test]
fn chapter_rider_parses_until_next_turn_expiry_and_parent_target() {
    let def = parse_effect_chain(KANG_CHAPTER, AbilityKind::Spell);
    let Effect::CreateDelayedTrigger {
        condition, effect, ..
    } = find_delayed(&def)
    else {
        unreachable!("find_delayed returns a CreateDelayedTrigger");
    };
    let DelayedTriggerCondition::WheneverEvent { trigger, expiry } = condition else {
        panic!("expected WheneverEvent, got {condition:?}");
    };

    // Gap A.
    assert_eq!(trigger.mode, TriggerMode::DamageDone, "not Unknown");
    assert_eq!(trigger.damage_kind, DamageKindFilter::CombatOnly);
    assert_eq!(
        trigger.valid_source,
        Some(TargetFilter::ParentTarget),
        "'any of those creatures' → ParentTarget"
    );
    assert_eq!(trigger.valid_target, Some(TargetFilter::Player));

    // Gap C: the duration is carried on the WheneverEvent expiry (symbolic at
    // parse time), NOT on the ability's `duration`.
    assert_eq!(
        *expiry,
        WheneverEventExpiry::UntilControllersNextTurn {
            after: TurnGate::AfterCreationTurn,
            ends: engine::types::ability::NextTurnExpiryBoundary::Start,
        },
        "'until your next turn' → WheneverEventExpiry::UntilControllersNextTurn"
    );

    // Inner effect: draw a card.
    assert!(
        matches!(&*effect.effect, Effect::Draw { .. }),
        "inner effect draws"
    );
}

/// Scope-evidence class guard (PR #6884): "until your next turn, whenever …"
/// delayed triggers on cards OTHER than Kang Dynasty. The parse-diff showed 12
/// such cards whose CreateDelayedTrigger `duration` field changed — this pins the
/// two signatures so the class behavior can't silently regress:
///   - Sig 1 (Don't Move / A Display / Davriel class): a plain inner effect →
///     the "until your next turn" moves ENTIRELY to the WheneverEvent expiry and
///     the creator ability keeps no `duration`.
///   - Sig 2 (Jace, Architect of Thought / Tamiyo class): an inner "… until end
///     of turn" buff → the "until your next turn" still moves to the expiry, and
///     the residual `UntilEndOfTurn` surfaces on the creator ability.
///
/// In BOTH cases the load-bearing fix is identical and correct: the expiry is
/// `UntilControllersNextTurn`, so the trigger fires on opponents' turns instead
/// of being purged at the creating turn's cleanup (the pre-fix default-EndOfTurn
/// behavior, CR 603.7b).
#[test]
fn until_next_turn_delayed_trigger_relocates_duration_to_expiry_across_class() {
    fn delayed_ability(def: &AbilityDefinition) -> &AbilityDefinition {
        let mut cur = def;
        loop {
            if matches!(&*cur.effect, Effect::CreateDelayedTrigger { .. }) {
                return cur;
            }
            cur = cur
                .sub_ability
                .as_deref()
                .expect("class fixture must contain a CreateDelayedTrigger");
        }
    }

    // Sig 1: plain inner effect (Don't Move's "destroy it").
    let sig1 = parse_effect_chain(
        "Until your next turn, whenever a creature becomes tapped, destroy it.",
        AbilityKind::Spell,
    );
    let sig1_ability = delayed_ability(&sig1);
    let Effect::CreateDelayedTrigger { condition, .. } = &*sig1_ability.effect else {
        unreachable!();
    };
    let DelayedTriggerCondition::WheneverEvent { expiry, .. } = condition else {
        panic!("expected WheneverEvent, got {condition:?}");
    };
    assert_eq!(
        *expiry,
        WheneverEventExpiry::UntilControllersNextTurn {
            after: TurnGate::AfterCreationTurn,
            ends: engine::types::ability::NextTurnExpiryBoundary::Start,
        },
        "sig1: 'until your next turn' must land on the expiry"
    );
    assert_eq!(
        sig1_ability.duration, None,
        "sig1: a plain inner effect leaves no residual duration on the creator ability"
    );

    // Sig 2: inner "… until end of turn" buff (Jace, Architect of Thought's +1).
    let sig2 = parse_effect_chain(
        "Until your next turn, whenever a creature an opponent controls attacks, \
         it gets -1/-0 until end of turn.",
        AbilityKind::Spell,
    );
    let sig2_ability = delayed_ability(&sig2);
    let Effect::CreateDelayedTrigger { condition, .. } = &*sig2_ability.effect else {
        unreachable!();
    };
    let DelayedTriggerCondition::WheneverEvent { expiry, .. } = condition else {
        panic!("expected WheneverEvent, got {condition:?}");
    };
    assert_eq!(
        *expiry,
        WheneverEventExpiry::UntilControllersNextTurn {
            after: TurnGate::AfterCreationTurn,
            ends: engine::types::ability::NextTurnExpiryBoundary::Start,
        },
        "sig2: 'until your next turn' must STILL land on the expiry, not be shadowed \
         by the inner 'until end of turn'"
    );
    assert_eq!(
        sig2_ability.duration,
        Some(engine::types::ability::Duration::UntilEndOfTurn),
        "sig2: the inner buff's residual 'until end of turn' surfaces on the creator ability"
    );
}

/// Turn-structure pump (auto no-attacks/blocks, drain trigger order, no-op
/// cleanup discard, pass priority).
fn pump(runner: &mut GameRunner) -> bool {
    use engine::types::game_state::WaitingFor;
    use engine::types::GameAction;
    match runner.state().waiting_for.clone() {
        WaitingFor::DeclareAttackers { .. } => runner
            .act(GameAction::DeclareAttackers {
                attacks: vec![],
                bands: vec![],
            })
            .is_ok(),
        WaitingFor::DeclareBlockers { .. } => runner
            .act(GameAction::DeclareBlockers {
                assignments: vec![],
            })
            .is_ok(),
        WaitingFor::OrderTriggers { .. } => {
            engine::game::triggers::drain_order_triggers_with_identity(runner.state_mut());
            true
        }
        WaitingFor::DiscardChoice { .. } => runner
            .act(GameAction::SelectCards { cards: vec![] })
            .is_ok(),
        WaitingFor::Priority { .. } => runner.act(GameAction::PassPriority).is_ok(),
        _ => false,
    }
}

fn advance_past_turn(runner: &mut GameRunner, from_turn: u32) {
    for _ in 0..400 {
        if runner.state().turn_number > from_turn {
            return;
        }
        if !pump(runner) {
            break;
        }
    }
    assert!(
        runner.state().turn_number > from_turn,
        "stalled advancing past turn {from_turn} (now turn {}, phase {:?})",
        runner.state().turn_number,
        runner.state().phase
    );
}

/// Build the Kang-shaped rider programmatically (its shape is pinned by the
/// parse test above) and install it via the production `resolve_ability_chain`.
fn install_kang_rider(state: &mut GameState, source: engine::types::identifiers::ObjectId) {
    let mut trigger = TriggerDefinition::new(TriggerMode::DamageDone);
    trigger.damage_kind = DamageKindFilter::CombatOnly;
    // SelfRef source keeps the empty-set guard out of scope (it applies only to a
    // pre-bind ParentTarget source); Gap C retention/purge is independent of the
    // source filter.
    trigger.valid_source = Some(TargetFilter::SelfRef);
    trigger.valid_target = Some(TargetFilter::Player);
    let inner = AbilityDefinition::new(
        AbilityKind::Spell,
        Effect::Draw {
            count: QuantityExpr::Fixed { value: 1 },
            target: TargetFilter::Controller,
        },
    );
    let def = AbilityDefinition::new(
        AbilityKind::Spell,
        Effect::CreateDelayedTrigger {
            condition: DelayedTriggerCondition::WheneverEvent {
                trigger: Box::new(trigger),
                expiry: WheneverEventExpiry::UntilControllersNextTurn {
                    after: TurnGate::AfterCreationTurn,
                    ends: engine::types::ability::NextTurnExpiryBoundary::Start,
                },
            },
            effect: Box::new(inner),
            uses_tracked_set: false,
        },
    );
    let resolved = build_resolved_from_def(&def, source, P0);
    let mut events = Vec::new();
    resolve_ability_chain(state, &resolved, &mut events, 0)
        .expect("Kang rider installs via resolve_ability_chain");
}

/// Gap C (load-bearing): an "until your next turn" `WheneverEvent` SURVIVES the
/// creating turn's cleanup (retention disjunct) and is PURGED at the controller's
/// next turn's untap. Reverting the retention disjunct drops it at the creating
/// turn's cleanup (fails the survives-assert); reverting the untap purge leaks it
/// forever (fails the purged-assert).
#[test]
fn until_next_turn_rider_survives_intervening_turn_then_purges() {
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let source = scenario
        .add_enchantment_from_oracle(P0, "Kang Dynasty", "Enchantment.")
        .id();
    // Stock both libraries so multi-turn draw steps don't cause a draw-from-empty
    // loss that would end the game before the purge boundary.
    for i in 0..12 {
        scenario.add_card_to_library_top(P0, &format!("P0 Lib {i}"));
        scenario.add_card_to_library_top(P1, &format!("P1 Lib {i}"));
    }
    let mut runner = scenario.build();

    let creation_turn = runner.state().turn_number;
    install_kang_rider(runner.state_mut(), source);
    assert_eq!(
        runner.state().delayed_triggers.len(),
        1,
        "rider installed on the creating turn"
    );

    // Cross P0's cleanup into the opponent's (intervening) turn.
    advance_past_turn(&mut runner, creation_turn);
    assert_eq!(
        runner.state().delayed_triggers.len(),
        1,
        "CR 603.7b: an until-your-next-turn WheneverEvent survives the creating \
         turn's cleanup (fires on the opponent's turn)"
    );

    // Cross the opponent's turn into P0's next turn (untap purges it).
    let opponent_turn = runner.state().turn_number;
    advance_past_turn(&mut runner, opponent_turn);
    assert_eq!(
        runner.state().active_player,
        P0,
        "advanced to the controller's next turn"
    );
    assert!(
        runner.state().delayed_triggers.is_empty(),
        "CR 603.7b / CR 502.4: the rider is purged at the controller's next turn's \
         untap step (does not leak into later turns)"
    );
}

fn hand_len(runner: &GameRunner, player: engine::types::player::PlayerId) -> usize {
    runner
        .state()
        .players
        .iter()
        .find(|p| p.id == player)
        .map(|p| p.hand.len())
        .unwrap_or(0)
}

/// Advance (auto-passing/declining everything) until `player` is the active player
/// AND the engine is waiting for them to declare attackers — WITHOUT auto-declining
/// that declaration, so the caller can drive a real attack.
fn advance_to_declare_attackers(runner: &mut GameRunner, player: engine::types::player::PlayerId) {
    use engine::types::game_state::WaitingFor;
    for _ in 0..400 {
        if runner.state().active_player == player
            && matches!(
                runner.state().waiting_for,
                WaitingFor::DeclareAttackers { .. }
            )
        {
            return;
        }
        if !pump(runner) {
            break;
        }
    }
    panic!(
        "never reached {player:?}'s declare-attackers (now turn {}, active {:?}, phase {:?}, wf {:?})",
        runner.state().turn_number,
        runner.state().active_player,
        runner.state().phase,
        runner.state().waiting_for,
    );
}

/// Gap C FIRING through the FULL PRODUCTION PARSER→RESOLVER SEAM (HIGH review
/// follow-up): resolves Kang's ACTUAL parsed chapter — "For each opponent, tap up
/// to one target creature that player controls. Goad those creatures. Until your
/// next turn, whenever any of those creatures deals combat damage to a player,
/// draw a card." — supplying a real chosen creature as the tap target. This
/// exercises the complete pipeline the PR changes: `parse_effect_chain` → the
/// tap/goad clauses → parent-target propagation of the chosen creature into the
/// delayed trigger's `ParentTarget` source → the delayed-trigger resolver's expiry
/// stamping. Then it drives that goaded creature through unblocked combat against
/// the controller on the intervening (opponent's) turn and asserts the controller
/// DREW, then crosses into the controller's next turn and proves the rider expired.
///
/// A revert of the `UntilControllersNextTurn` expiry purges the rider at the
/// creating turn's cleanup so it never fires (draw assertion fails); a revert of
/// the untap purge leaks it (expiry assertion fails); a break in parent-target
/// propagation leaves the rider's source unbound (`Any` → the empty-set guard
/// skips install, or it over-fires) — none of which the synthetic fixture caught.
#[test]
fn kang_parsed_chapter_rider_fires_on_intervening_turn_then_expires() {
    use super::rules::AttackTarget;
    use engine::types::GameAction;

    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let source = scenario
        .add_enchantment_from_oracle(P0, "Kang Dynasty", "Enchantment.")
        .id();
    // P1's creature is the "target creature that player controls" — tapped and
    // goaded by the chapter, and the rider's `ParentTarget` source. It attacks P0
    // (its controller's opponent, per goad) on P1's turn.
    let goaded = scenario.add_creature(P1, "Goaded Bear", 2, 2).id();
    for i in 0..12 {
        scenario.add_card_to_library_top(P0, &format!("P0 Lib {i}"));
        scenario.add_card_to_library_top(P1, &format!("P1 Lib {i}"));
    }
    let mut runner = scenario.build();

    // Resolve Kang's PARSED chapter chain (not a synthetic rider): the chosen
    // creature is supplied as the tap target and must propagate to the rider's
    // `ParentTarget` source through the intervening tap/goad clauses.
    let def = parse_effect_chain(KANG_CHAPTER, AbilityKind::Spell);
    let mut resolved = build_resolved_from_def(&def, source, P0);
    resolved.targets = vec![TargetRef::Object(goaded)];
    let mut events = Vec::new();
    resolve_ability_chain(runner.state_mut(), &resolved, &mut events, 0)
        .expect("Kang parsed chapter resolves");

    // The parsed chain resolved end to end: the target was tapped + goaded and
    // exactly one rider installed, bound to that creature (not `Any`).
    assert_eq!(
        runner.state().delayed_triggers.len(),
        1,
        "parsed chapter installed exactly one rider"
    );
    assert!(
        runner.state().objects[&goaded].tapped,
        "the parsed tap/goad clause tapped the chosen creature"
    );
    let DelayedTriggerCondition::WheneverEvent { trigger, .. } =
        &runner.state().delayed_triggers[0].condition
    else {
        panic!("expected a WheneverEvent rider");
    };
    assert_eq!(
        trigger.valid_source,
        Some(TargetFilter::SpecificObject { id: goaded }),
        "parent-target propagation bound the rider's source to the chosen creature \
         (not Any, not unbound)"
    );

    // Advance into P1's (intervening) turn, stopping at P1's declare-attackers.
    advance_to_declare_attackers(&mut runner, P1);
    let p0_hand_before = hand_len(&runner, P0);
    let p0_life_before = runner.life(P0);

    // P1's goaded creature attacks P0, unblocked (P0 controls no creatures).
    runner
        .act(GameAction::DeclareAttackers {
            attacks: vec![(goaded, AttackTarget::Player(P0))],
            bands: vec![],
        })
        .expect("P1 declares the goaded attacker against P0");

    // Drive blockers/combat-damage/the fired rider through the production pump
    // until the controller draws (the rider resolved) or the flow stalls.
    let mut drew = false;
    for _ in 0..200 {
        if hand_len(&runner, P0) > p0_hand_before {
            drew = true;
            break;
        }
        if !pump(&mut runner) {
            break;
        }
    }

    assert!(
        drew,
        "the ParentTarget rider FIRED on the opponent's turn: the goaded creature \
         dealt combat damage to a player, so the controller drew a card"
    );
    assert_eq!(
        hand_len(&runner, P0),
        p0_hand_before + 1,
        "exactly one draw from the single combat-damage occurrence"
    );
    assert_eq!(
        runner.life(P0),
        p0_life_before - 2,
        "CR 120.2a: the goaded 2/2 dealt its combat damage to P0 (attack resolved)"
    );

    // Cross into the controller's next turn: the multi-fire rider is purged at untap.
    let opponent_turn = runner.state().turn_number;
    advance_past_turn(&mut runner, opponent_turn);
    assert_eq!(
        runner.state().active_player,
        P0,
        "advanced to the controller's next turn"
    );
    assert!(
        runner.state().delayed_triggers.is_empty(),
        "CR 603.7b / CR 502.4: the rider is purged at the controller's next turn's untap"
    );
}

const NUKA_NUKE: &str = "Equipped creature gets +3/+0 and has intimidate. (It can't be blocked except by artifact creatures and/or creatures that share a color with it.)\nWhenever equipped creature attacks, until the end of defending player's next turn, that player gets two rad counters whenever they cast a spell.\nEquip {3}";

#[test]
fn commander_nuka_nuke_launcher_defender_multifire_and_exact_expiry() {
    use engine::game::combat::AttackTarget;
    use engine::game::object_reads::Reader;
    use engine::game::triggers::process_triggers;
    use engine::game::zone_pipeline::{move_object_for_test, ZoneMoveRequest};
    use engine::types::ability::ChosenAttribute;
    use engine::types::card_type::CoreType;
    use engine::types::counter::CounterType;
    use engine::types::game_state::WaitingFor;
    use engine::types::identifiers::ObjectId;
    use engine::types::keywords::KeywordKind;
    use engine::types::mana::{ManaCost, ManaType, ManaUnit};
    use engine::types::player::{PlayerCounterKind, PlayerId};
    use engine::types::zones::Zone;
    const P2: PlayerId = PlayerId(2);
    const P3: PlayerId = PlayerId(3);

    fn rads(r: &GameRunner, p: PlayerId) -> u32 {
        r.state()
            .players
            .iter()
            .find(|s| s.id == p)
            .unwrap()
            .player_counter(&PlayerCounterKind::Rad)
    }
    fn cast_for(r: &mut GameRunner, p: PlayerId, card: ObjectId, gain_rad: bool) {
        // Give the caster normal priority through real passes, not a forced
        // state rewrite. This also exercises casting on intervening turns.
        for _ in 0..64 {
            if matches!(r.state().waiting_for, WaitingFor::Priority { player } if player == p)
                && r.state().stack.is_empty()
            {
                break;
            }
            assert!(
                pump(r),
                "stalled before caster's priority: {:?}",
                r.state().waiting_for
            );
        }
        assert!(matches!(r.state().waiting_for, WaitingFor::Priority { player } if player == p));
        let before: Vec<_> = [P0, P1, P2, P3].iter().map(|seat| rads(r, *seat)).collect();
        r.cast(card).resolve();
        r.advance_until_stack_empty();
        assert_eq!(
            r.state().objects[&card].zone,
            Zone::Graveyard,
            "the real instant cast resolved"
        );
        for (i, seat) in [P0, P1, P2, P3].iter().enumerate() {
            assert_eq!(
                rads(r, *seat),
                before[i] + if gain_rad && *seat == p { 2 } else { 0 },
                "rads incorrectly awarded to {seat:?}"
            );
        }
    }

    for target_kind in 0..3 {
        let mut sc = GameScenario::new_n_player(4, 42);
        sc.at_phase(Phase::PreCombatMain);
        let equip = sc
            .add_artifact_from_oracle(P0, "Nuka-Nuke Launcher", NUKA_NUKE)
            .with_subtypes(vec!["Equipment"])
            .id();
        let attacker = sc.add_creature(P0, "Equipped attacker", 2, 2).id();
        let ally = sc
            .add_creature(P0, "Different defender attacker", 2, 2)
            .id();
        let walker = sc
            .add_planeswalker_from_oracle(P2, "Defender Walker", "Jace", 10, "")
            .id();
        let siege = sc.add_creature(P1, "Defender Siege", 0, 1).id();
        for seat in [P0, P1, P2, P3] {
            for _ in 0..24 {
                sc.add_card_to_library_top(seat, "Plains");
            }
        }
        sc.with_mana_pool(
            P0,
            (0..3)
                .map(|_| ManaUnit::new(ManaType::Colorless, ObjectId(0), false, vec![]))
                .collect(),
        );
        let cast_p1 = sc
            .add_spell_to_hand_from_oracle(P1, "Zero cost instant", true, "You gain 1 life.")
            .with_mana_cost(ManaCost::zero())
            .id();
        let cast_cards: Vec<_> = (0..4)
            .map(|_| {
                sc.add_spell_to_hand_from_oracle(P2, "Zero cost instant", true, "You gain 1 life.")
                    .with_mana_cost(ManaCost::zero())
                    .id()
            })
            .collect();

        let mut r = sc.build();
        {
            let obj = r.state_mut().objects.get_mut(&siege).unwrap();
            obj.card_types.core_types = vec![CoreType::Battle];
            obj.card_types.subtypes = vec!["Siege".to_string()];
            obj.base_card_types = obj.card_types.clone();
            obj.set_power(None);
            obj.set_toughness(None);
            obj.set_copiable_base_power(None);
            obj.set_copiable_base_toughness(None);
            obj.set_defense(Some(10));
            obj.base_defense = Some(10);
            obj.counters_mut(Reader::Outside)
                .insert(CounterType::Defense, 10);
            obj.chosen_attributes.push(ChosenAttribute::Player(P2));
        }
        // Actual equip payment and application of printed continuous abilities.
        r.activate(equip, 0).target_object(attacker).resolve();
        assert_eq!(r.state().objects[&attacker].power(Reader::Outside), Some(5));
        assert!(engine::game::keywords::has_keyword_kind(
            &r.state().objects[&attacker],
            KeywordKind::Intimidate
        ));
        let target = match target_kind {
            0 => AttackTarget::Player(P2),
            1 => AttackTarget::Planeswalker(walker),
            _ => AttackTarget::Battle(siege),
        };
        advance_to_declare_attackers(&mut r, P0);
        r.declare_attackers(&[(ally, AttackTarget::Player(P1)), (attacker, target)])
            .expect("legal two-way attack");
        r.advance_until_stack_empty();
        assert_eq!(
            r.state().delayed_triggers.len(),
            1,
            "equipped attack creates one and only one watcher"
        );
        let watch = &r.state().delayed_triggers[0];
        assert_eq!(
            watch.controller, P0,
            "controller stays equipment controller"
        );
        let DelayedTriggerCondition::WheneverEvent { trigger, expiry } = &watch.condition else {
            panic!("expected multi-fire watcher")
        };
        assert_eq!(
            trigger.valid_target,
            Some(TargetFilter::SpecificPlayer { id: P2 })
        );
        assert_eq!(
            *expiry,
            WheneverEventExpiry::UntilEndOfDefendingPlayersNextTurn {
                after: TurnGate::After(r.state().turn_number),
                player: Some(P2)
            }
        );

        // Removal after registration must not kill the delayed watcher.
        let mut ev = vec![];
        assert!(!move_object_for_test(
            r.state_mut(),
            ZoneMoveRequest::effect(equip, Zone::Graveyard, equip),
            &mut ev
        ));
        process_triggers(r.state_mut(), &ev);
        assert_eq!(r.state().objects[&equip].zone, Zone::Graveyard);
        cast_for(&mut r, P2, cast_cards[0], true);
        cast_for(&mut r, P2, cast_cards[1], true);
        cast_for(&mut r, P1, cast_p1, false);
        let t = r.state().turn_number;
        advance_past_turn(&mut r, t);
        assert_eq!(r.state().active_player, P1);
        assert_eq!(
            r.state().delayed_triggers.len(),
            1,
            "survives creation cleanup"
        );
        let t = r.state().turn_number;
        advance_past_turn(&mut r, t);
        assert_eq!(r.state().active_player, P2);
        assert_eq!(
            r.state().delayed_triggers.len(),
            1,
            "survives intervening cleanup"
        );
        cast_for(&mut r, P2, cast_cards[2], true);
        let t = r.state().turn_number;
        advance_past_turn(&mut r, t);
        assert_eq!(r.state().active_player, P3);
        assert!(
            r.state().delayed_triggers.is_empty(),
            "expires after actual defender's next cleanup"
        );
        cast_for(&mut r, P2, cast_cards[3], false);
    }
}
