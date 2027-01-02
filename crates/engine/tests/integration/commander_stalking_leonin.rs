use engine::game::scenario::{GameScenario, P0, P1};
use engine::game::visibility::{filter_state_for_unseated_viewer, filter_state_for_viewer};
use engine::types::format::FormatConfig;
use engine::types::mana::ManaCost;
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
const P2: PlayerId = PlayerId(2);
const P3: PlayerId = PlayerId(3);
use engine::types::zones::Zone;

const LEONIN: &str = "When this creature enters, secretly choose an opponent.\nReveal the player you chose: Exile target creature that's attacking you if it's controlled by the chosen player. Activate only once.";

#[test]
fn real_etb_answer_stays_private_and_is_replaced_by_new_incarnation() {
    let mut scenario = GameScenario::new_with_format(FormatConfig::commander(), 4, 42);
    scenario.at_phase(Phase::PreCombatMain);
    let leonin = scenario
        .add_creature_to_hand_from_oracle(P0, "Stalking Leonin", 3, 3, LEONIN)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let bounce = scenario
        .add_spell_to_hand_from_oracle(
            P0,
            "Bounce",
            false,
            "Return target creature to its owner's hand.",
        )
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let mut r = scenario.build();
    r.cast(leonin).choose_option("2").resolve();
    let object = &r.state().objects[&leonin];
    assert_eq!(object.zone, Zone::Battlefield);
    let incarnation = object.incarnation;
    let binding = object
        .secret_linked_opponent
        .as_ref()
        .expect("ETB must own private choice");
    assert_eq!(
        (binding.chooser, binding.opponent, binding.incarnation),
        (P0, P2, incarnation)
    );
    assert!(object.chosen_attributes.is_empty());
    assert!(r.state().last_named_choice.is_none());
    assert_eq!(
        filter_state_for_viewer(r.state(), P0).objects[&leonin].secret_linked_opponent,
        object.secret_linked_opponent
    );
    for viewer in [P1, P2, P3] {
        assert!(filter_state_for_viewer(r.state(), viewer).objects[&leonin]
            .secret_linked_opponent
            .is_none());
    }
    assert!(filter_state_for_unseated_viewer(r.state()).objects[&leonin]
        .secret_linked_opponent
        .is_none());
    for seat in [P1, P2, P3] {
        let expected = engine::ai_support::ai_decision_state_for_seat(r.state(), seat).objects
            [&leonin]
            .secret_linked_opponent;
        for hidden_answer in [P1, P2, P3] {
            let mut alternate = r.state().clone();
            alternate
                .objects
                .get_mut(&leonin)
                .unwrap()
                .secret_linked_opponent
                .as_mut()
                .unwrap()
                .opponent = hidden_answer;
            let projected = engine::ai_support::ai_decision_state_for_seat(&alternate, seat);
            assert_eq!(
                projected.objects[&leonin].secret_linked_opponent, expected,
                "bot may not depend on the actual secret"
            );
            assert_eq!(
                engine::ai_support::ai_decision_state_for_seat(&alternate, P0).objects[&leonin]
                    .secret_linked_opponent
                    .unwrap()
                    .opponent,
                hidden_answer,
                "chooser keeps their own secret"
            );
            assert_eq!(
                alternate.objects[&leonin]
                    .secret_linked_opponent
                    .unwrap()
                    .opponent,
                hidden_answer,
                "projection never changes actual state"
            );
        }
    }
    r.cast(bounce).target_object(leonin).resolve();
    assert_eq!(r.state().objects[&leonin].zone, Zone::Hand);
    assert!(r.state().objects[&leonin].secret_linked_opponent.is_none());
    r.cast(leonin).choose_option("1").resolve();
    let object = &r.state().objects[&leonin];
    assert_ne!(object.incarnation, incarnation);
    let binding = object
        .secret_linked_opponent
        .as_ref()
        .expect("fresh choice");
    assert_eq!(
        (binding.chooser, binding.opponent, binding.incarnation),
        (P0, P1, object.incarnation)
    );
    assert!(filter_state_for_viewer(r.state(), P1).objects[&leonin]
        .secret_linked_opponent
        .is_none());
}

#[test]
fn paid_reveal_is_public_once_and_exiles_only_chosen_players_direct_attacker() {
    use engine::game::combat::AttackTarget;
    use engine::types::ability::AbilityCost;
    use engine::types::ability::TargetRef;
    use engine::types::actions::GameAction;
    use engine::types::game_state::{CastPaymentMode, WaitingFor};
    for (choice, exiles) in [("1", true), ("2", false)] {
        let mut s = GameScenario::new_n_player(4, 42);
        s.at_phase(Phase::PreCombatMain);
        for p in [P0, P1, P2, P3] {
            s.with_library_top(p, &["Library"; 20]);
        }
        let leonin = s
            .add_creature_to_hand_from_oracle(P0, "Stalking Leonin", 3, 3, LEONIN)
            .with_mana_cost(ManaCost::generic(0))
            .id();
        let walker = s
            .add_planeswalker_from_oracle(P0, "Walker", "Jace", 5, "")
            .id();
        let creatures = (0..4)
            .map(|i| s.add_creature(P1, &format!("Attacker {i}"), 1, 1).id())
            .collect::<Vec<_>>();
        let mut r = s.build();
        r.cast(leonin).choose_option(choice).resolve();
        let index = r.state().objects[&leonin]
            .abilities
            .iter()
            .position(|a| matches!(a.cost.as_ref(), Some(AbilityCost::RevealChosenOpponent)))
            .expect("typed reveal cost");
        r.state_mut().active_player = P1;
        r.state_mut().priority_player = P1;
        r.state_mut().waiting_for = WaitingFor::Priority { player: P1 };
        r.advance_to_combat();
        let attacks = [
            (creatures[0], AttackTarget::Player(P0)),
            (creatures[1], AttackTarget::Player(P0)),
            (creatures[2], AttackTarget::Planeswalker(walker)),
            (creatures[3], AttackTarget::Player(P2)),
        ];
        r.declare_attackers(&attacks).unwrap();
        for _ in 0..4 {
            if r.state().priority_player == P0 {
                break;
            }
            r.act(GameAction::PassPriority).unwrap();
        }
        assert_eq!(r.state().priority_player, P0);
        r.act(GameAction::ActivateAbility {
            source_id: leonin,
            ability_index: index,
            payment_mode: CastPaymentMode::Auto,
        })
        .unwrap();
        let WaitingFor::TargetSelection { target_slots, .. } = &r.state().waiting_for else {
            panic!("expected target prompt, got {:?}", r.state().waiting_for);
        };
        let legal = &target_slots[0].legal_targets;
        assert_eq!(legal.len(), 2);
        assert!(legal.contains(&TargetRef::Object(creatures[0])));
        assert!(legal.contains(&TargetRef::Object(creatures[1])));
        assert!(
            !legal.contains(&TargetRef::Object(creatures[2])),
            "planeswalker attacker is not attacking you"
        );
        assert!(
            !legal.contains(&TargetRef::Object(creatures[3])),
            "attacker is attacking a different player"
        );
        for viewer in [P1, P2, P3] {
            assert!(filter_state_for_viewer(r.state(), viewer).objects[&leonin]
                .secret_linked_opponent
                .is_none());
        }
        assert!(
            r.state().objects[&leonin].chosen_attributes.is_empty(),
            "announcing is not paying reveal cost"
        );
        r.act(GameAction::CancelCast).unwrap();
        assert!(
            r.state().objects[&leonin].secret_linked_opponent.is_some(),
            "cancel before payment keeps private choice"
        );
        assert!(r.state().objects[&leonin].chosen_attributes.is_empty());
        r.activate(leonin, index)
            .target_object(creatures[0])
            .resolve();
        assert_eq!(
            r.state().objects[&creatures[0]].zone,
            if exiles {
                Zone::Exile
            } else {
                Zone::Battlefield
            }
        );
        let object = &r.state().objects[&leonin];
        assert!(object.secret_linked_opponent.is_none());
        let revealed = if exiles { P1 } else { P2 };
        assert!(
            object.chosen_attributes.is_empty(),
            "linked reveal must not seed unrelated chosen-player rules"
        );
        assert_eq!(object.revealed_linked_opponent.unwrap().opponent, revealed);
        for viewer in [P0, P1, P2, P3] {
            assert_eq!(
                filter_state_for_viewer(r.state(), viewer).objects[&leonin]
                    .revealed_linked_opponent
                    .unwrap()
                    .opponent,
                revealed
            );
        }
        // No second activation can pay this exact incarnation's exhausted reveal cost.
        r.state_mut().priority_player = P0;
        r.state_mut().waiting_for = WaitingFor::Priority { player: P0 };
        assert!(r
            .act(GameAction::ActivateAbility {
                source_id: leonin,
                ability_index: index,
                payment_mode: CastPaymentMode::Auto
            })
            .is_err());
    }
}

#[test]
fn changed_controller_cannot_reveal_previous_choosers_private_answer() {
    use engine::game::combat::AttackTarget;
    use engine::types::ability::AbilityCost;
    use engine::types::actions::GameAction;
    use engine::types::game_state::{CastPaymentMode, WaitingFor};
    let mut s = GameScenario::new_n_player(4, 42);
    s.at_phase(Phase::PreCombatMain);
    for p in [P0, P1, P2, P3] {
        s.with_library_top(p, &["Library"; 20]);
    }
    let leonin = s
        .add_creature_to_hand_from_oracle(P0, "Stalking Leonin", 3, 3, LEONIN)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let steal = s
        .add_spell_to_hand_from_oracle(P1, "Steal", false, "Gain control of target creature.")
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let attackers = (0..2)
        .map(|i| s.add_creature(P2, &format!("Attacker {i}"), 1, 1).id())
        .collect::<Vec<_>>();
    let mut r = s.build();
    r.cast(leonin).choose_option("2").resolve();
    let incarnation = r.state().objects[&leonin].incarnation;
    r.state_mut().active_player = P1;
    r.state_mut().priority_player = P1;
    r.state_mut().waiting_for = WaitingFor::Priority { player: P1 };
    r.cast(steal).target_object(leonin).resolve();
    assert_eq!(r.state().objects[&leonin].controller, P1);
    assert_eq!(r.state().objects[&leonin].incarnation, incarnation);
    assert!(filter_state_for_viewer(r.state(), P0).objects[&leonin]
        .secret_linked_opponent
        .is_some());
    assert!(filter_state_for_viewer(r.state(), P1).objects[&leonin]
        .secret_linked_opponent
        .is_none());
    let index = r.state().objects[&leonin]
        .abilities
        .iter()
        .position(|a| matches!(a.cost.as_ref(), Some(AbilityCost::RevealChosenOpponent)))
        .unwrap();
    r.state_mut().active_player = P2;
    r.state_mut().priority_player = P2;
    r.state_mut().waiting_for = WaitingFor::Priority { player: P2 };
    r.advance_to_combat();
    r.declare_attackers(&[
        (attackers[0], AttackTarget::Player(P1)),
        (attackers[1], AttackTarget::Player(P1)),
    ])
    .unwrap();
    for _ in 0..4 {
        if r.state().priority_player == P1 {
            break;
        }
        r.act(GameAction::PassPriority).unwrap();
    }
    assert_eq!(r.state().priority_player, P1);
    assert!(r
        .act(GameAction::ActivateAbility {
            source_id: leonin,
            ability_index: index,
            payment_mode: CastPaymentMode::Auto
        })
        .is_err());
    assert!(
        r.state().objects[&leonin].secret_linked_opponent.is_some(),
        "rejected activation must not reveal"
    );
}

#[test]
fn paid_reveal_resolves_from_stack_after_source_leaves() {
    use engine::game::combat::AttackTarget;
    use engine::types::ability::{AbilityCost, TargetRef};
    use engine::types::actions::GameAction;
    use engine::types::game_state::{CastPaymentMode, WaitingFor};
    let mut s = GameScenario::new_n_player(4, 42);
    s.at_phase(Phase::PreCombatMain);
    for p in [P0, P1, P2, P3] {
        s.with_library_top(p, &["Library"; 20]);
    }
    let leonin = s
        .add_creature_to_hand_from_oracle(P0, "Stalking Leonin", 3, 3, LEONIN)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let bounce = s
        .add_spell_to_hand_from_oracle(
            P0,
            "Bounce",
            true,
            "Return target creature to its owner's hand.",
        )
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let attackers = (0..2)
        .map(|i| s.add_creature(P1, &format!("Attacker {i}"), 1, 1).id())
        .collect::<Vec<_>>();
    let mut r = s.build();
    r.cast(leonin).choose_option("1").resolve();
    let index = r.state().objects[&leonin]
        .abilities
        .iter()
        .position(|a| matches!(a.cost.as_ref(), Some(AbilityCost::RevealChosenOpponent)))
        .unwrap();
    r.state_mut().active_player = P1;
    r.state_mut().priority_player = P1;
    r.state_mut().waiting_for = WaitingFor::Priority { player: P1 };
    r.advance_to_combat();
    r.declare_attackers(&[
        (attackers[0], AttackTarget::Player(P0)),
        (attackers[1], AttackTarget::Player(P0)),
    ])
    .unwrap();
    for _ in 0..4 {
        if r.state().priority_player == P0 {
            break;
        }
        r.act(GameAction::PassPriority).unwrap();
    }
    assert_eq!(r.state().priority_player, P0);
    r.act(GameAction::ActivateAbility {
        source_id: leonin,
        ability_index: index,
        payment_mode: CastPaymentMode::Auto,
    })
    .unwrap();
    let paid = r
        .act(GameAction::SelectTargets {
            targets: vec![TargetRef::Object(attackers[0])],
        })
        .unwrap();
    assert!(
        paid.events.iter().any(|event| matches!(
            event,
            engine::types::events::GameEvent::ChosenOpponentRevealed {
                player: P0,
                opponent: P1
            }
        )),
        "reveal is a public event at activation payment"
    );
    use engine::types::log::{LogSegment, LogVisibility};
    assert!(paid.log_entries.iter().any(|entry|
        entry.presentation.visibility==LogVisibility::Public
        && entry.segments.iter().any(|segment| matches!(segment,LogSegment::Text(text) if text.contains("reveals their chosen opponent")))
        && entry.segments.iter().any(|segment|matches!(segment,LogSegment::PlayerName{player_id:P1,..}))
    ),"paid reveal must be visibly announced in public game log");

    assert_eq!(
        r.state().stack.len(),
        1,
        "activation has been placed before bounce"
    );
    assert!(
        r.state().objects[&leonin].secret_linked_opponent.is_none(),
        "cost paid before resolving"
    );
    r.cast(bounce).target_object(leonin).resolve();
    r.advance_until_stack_empty();
    assert_eq!(r.state().objects[&leonin].zone, Zone::Hand);
    assert_eq!(
        r.state().objects[&attackers[0]].zone,
        Zone::Exile,
        "stack must remember revealed player independent of source"
    );
}

#[test]
fn characteristic_copy_cannot_spend_other_pairs_choice_and_two_leonins_are_independent() {
    use engine::game::combat::AttackTarget;
    use engine::types::ability::{AbilityCost, CharacteristicSetRef};
    use engine::types::actions::GameAction;
    use engine::types::game_state::{CastPaymentMode, WaitingFor};
    let mut s = GameScenario::new_n_player(4, 42);
    s.at_phase(Phase::PreCombatMain);
    for p in [P0, P1, P2, P3] {
        s.with_library_top(p, &["Library"; 20]);
    }
    let first = s
        .add_creature_to_hand_from_oracle(P0, "Stalking Leonin", 3, 3, LEONIN)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let second = s
        .add_creature_to_hand_from_oracle(P0, "Stalking Leonin", 3, 3, LEONIN)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let mirror = s
        .add_spell_to_hand_from_oracle(
            P0,
            "Mirrorweave",
            true,
            "Each other creature becomes a copy of target nonlegendary creature until end of turn.",
        )
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let blank = s.add_creature(P0, "Blank", 2, 2).id();
    let attackers = (0..2)
        .map(|i| s.add_creature(P1, &format!("Attacker {i}"), 1, 1).id())
        .collect::<Vec<_>>();
    let mut r = s.build();
    r.cast(first).choose_option("2").resolve();
    r.cast(second).choose_option("1").resolve();
    assert_eq!(
        r.state().objects[&first]
            .secret_linked_opponent
            .unwrap()
            .opponent,
        P2
    );
    assert_eq!(
        r.state().objects[&second]
            .secret_linked_opponent
            .unwrap()
            .opponent,
        P1
    );
    let incarnation = r.state().objects[&first].incarnation;
    r.cast(mirror).target_object(second).resolve();
    assert_eq!(r.state().objects[&first].incarnation, incarnation);
    assert!(matches!(
        r.state().objects[&first].characteristic_set(),
        CharacteristicSetRef::Copied(_)
    ));
    assert!(matches!(
        r.state().objects[&blank].characteristic_set(),
        CharacteristicSetRef::Copied(_)
    ));
    assert_eq!(
        r.state().objects[&second].characteristic_set(),
        CharacteristicSetRef::Own
    );
    assert_eq!(
        r.state().objects[&first]
            .secret_linked_opponent
            .unwrap()
            .characteristic_set,
        CharacteristicSetRef::Own
    );
    assert!(
        r.state().objects[&blank].secret_linked_opponent.is_none(),
        "already-present creature becoming copy has no choice"
    );
    let index = |r: &engine::game::scenario::GameRunner, source| {
        r.state().objects[&source]
            .abilities
            .iter()
            .position(|a| matches!(a.cost.as_ref(), Some(AbilityCost::RevealChosenOpponent)))
            .expect("copy exposes typed cost")
    };
    r.state_mut().active_player = P1;
    r.state_mut().priority_player = P1;
    r.state_mut().waiting_for = WaitingFor::Priority { player: P1 };
    r.advance_to_combat();
    r.declare_attackers(&[
        (attackers[0], AttackTarget::Player(P0)),
        (attackers[1], AttackTarget::Player(P0)),
    ])
    .unwrap();
    for _ in 0..4 {
        if r.state().priority_player == P0 {
            break;
        }
        r.act(GameAction::PassPriority).unwrap();
    }
    assert_eq!(r.state().priority_player, P0);
    for source in [first, blank] {
        let ability_index = index(&r, source);
        assert!(r
            .act(GameAction::ActivateAbility {
                source_id: source,
                ability_index,
                payment_mode: CastPaymentMode::Auto
            })
            .is_err());
    }
    let ability_index = index(&r, second);
    r.activate(second, ability_index)
        .target_object(attackers[0])
        .resolve();
    assert_eq!(r.state().objects[&attackers[0]].zone, Zone::Exile);
    assert!(r.state().objects[&first].secret_linked_opponent.is_some());
    assert!(r.state().objects[&second].secret_linked_opponent.is_none());
}

#[test]
fn countering_the_paid_ability_does_not_restore_reveal_cost() {
    use engine::game::combat::AttackTarget;
    use engine::types::ability::{AbilityCost, TargetRef};
    use engine::types::actions::GameAction;
    use engine::types::game_state::{CastPaymentMode, WaitingFor};
    let mut s = GameScenario::new_n_player(4, 42);
    s.at_phase(Phase::PreCombatMain);
    for p in [P0, P1, P2, P3] {
        s.with_library_top(p, &["Library"; 20]);
    }
    let leonin = s
        .add_creature_to_hand_from_oracle(P0, "Stalking Leonin", 3, 3, LEONIN)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let stifle = s
        .add_spell_to_hand_from_oracle(
            P0,
            "Stifle",
            true,
            "Counter target activated or triggered ability.",
        )
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let attackers = (0..2)
        .map(|i| s.add_creature(P1, &format!("Attacker {i}"), 1, 1).id())
        .collect::<Vec<_>>();
    let mut r = s.build();
    r.cast(leonin).choose_option("1").resolve();
    let index = r.state().objects[&leonin]
        .abilities
        .iter()
        .position(|a| matches!(a.cost.as_ref(), Some(AbilityCost::RevealChosenOpponent)))
        .unwrap();
    r.state_mut().active_player = P1;
    r.state_mut().priority_player = P1;
    r.state_mut().waiting_for = WaitingFor::Priority { player: P1 };
    r.advance_to_combat();
    r.declare_attackers(&[
        (attackers[0], AttackTarget::Player(P0)),
        (attackers[1], AttackTarget::Player(P0)),
    ])
    .unwrap();
    for _ in 0..4 {
        if r.state().priority_player == P0 {
            break;
        }
        r.act(GameAction::PassPriority).unwrap();
    }
    assert_eq!(r.state().priority_player, P0);
    r.act(GameAction::ActivateAbility {
        source_id: leonin,
        ability_index: index,
        payment_mode: CastPaymentMode::Auto,
    })
    .unwrap();
    r.act(GameAction::ChooseTarget {
        target: Some(TargetRef::Object(attackers[0])),
    })
    .unwrap();
    let activation = r.state().stack.last().expect("activation on stack").id;
    assert!(r.state().objects[&leonin].secret_linked_opponent.is_none());
    r.cast(stifle).target_object(activation).resolve();
    r.advance_until_stack_empty();
    assert_eq!(r.state().objects[&attackers[0]].zone, Zone::Battlefield);
    assert_eq!(r.state().objects[&stifle].zone, Zone::Graveyard);
    r.state_mut().priority_player = P0;
    r.state_mut().waiting_for = WaitingFor::Priority { player: P0 };
    assert!(r
        .act(GameAction::ActivateAbility {
            source_id: leonin,
            ability_index: index,
            payment_mode: CastPaymentMode::Auto
        })
        .is_err());
}

#[test]
fn bot_projection_cannot_restore_foreign_private_choice_from_recovery_checkpoint() {
    use engine::types::ability::{Effect, ResolvedAbility};
    use engine::types::game_state::{
        PaymentRecoveryCheckpoint, PaymentTransactionRoot, ResolutionPaymentTransaction,
    };
    let mut s = GameScenario::new_n_player(4, 42);
    s.at_phase(Phase::PreCombatMain);
    let leonin = s
        .add_creature_to_hand_from_oracle(P0, "Stalking Leonin", 3, 3, LEONIN)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let mut r = s.build();
    r.cast(leonin).choose_option("1").resolve();
    let mut state = r.state().clone();
    // Target the recovery projection boundary only; do not execute this fixture
    // payment descriptor. The stored choice came from an actual resolved ETB.
    let checkpoint = PaymentRecoveryCheckpoint {
        state: Box::new(state.clone()),
        events: vec![],
        log_entries: vec![],
        consumed: 0,
    };
    state.payment_transaction = Some(Box::new(ResolutionPaymentTransaction {
        wire_version: 1,
        owner: P0,
        root: PaymentTransactionRoot::Resolution(Box::new(ResolvedAbility::new(
            Effect::NoOp,
            vec![],
            leonin,
            P0,
        ))),
        transcript: vec![],
        base_waiting_for: state.waiting_for.clone(),
        resolving_trigger_context: None,
        recovered: Some(Box::new(checkpoint)),
    }));
    let mut alternate = state.clone();
    alternate
        .objects
        .get_mut(&leonin)
        .unwrap()
        .secret_linked_opponent
        .as_mut()
        .unwrap()
        .opponent = P2;
    alternate
        .payment_transaction
        .as_mut()
        .unwrap()
        .recovered
        .as_mut()
        .unwrap()
        .state
        .objects
        .get_mut(&leonin)
        .unwrap()
        .secret_linked_opponent
        .as_mut()
        .unwrap()
        .opponent = P2;
    let a = engine::ai_support::ai_decision_state_for_seat(&state, P3);
    let b = engine::ai_support::ai_decision_state_for_seat(&alternate, P3);
    let nested = |s: &engine::types::game_state::GameState| {
        s.payment_transaction
            .as_ref()
            .unwrap()
            .recovered
            .as_ref()
            .unwrap()
            .state
            .objects[&leonin]
            .secret_linked_opponent
            .unwrap()
            .opponent
    };
    assert_eq!(
        nested(&a),
        nested(&b),
        "recovered payment simulation must use independent hypothesis"
    );
    assert_eq!(nested(&state), P1);
    assert_eq!(nested(&alternate), P2);
}

#[test]
fn exact_triggered_link_grammar_does_not_promote_other_as_enters_secret_opponent_cards() {
    use engine::parser::oracle::parse_oracle_text;
    let guardian="Flying\nAs this creature enters, secretly choose an opponent.\nReveal the player you chose: You and target permanent you control each gain protection from the chosen player until end of turn. Activate only once.";
    let emissary="Flying, haste\nAs this creature enters, secretly choose an opponent.\nReveal the player you chose: Choose new targets for target spell or ability if it's controlled by the chosen player and if it targets you or a permanent you control. Activate only once.";
    for (name, text) in [
        ("Guardian Archon", guardian),
        ("Emissary of Grudges", emissary),
    ] {
        let parsed = parse_oracle_text(text, name, &[], &["Creature".to_string()], &[]);
        let encoded = serde_json::to_string(&parsed).unwrap();
        assert!(
            !encoded.contains("RevealChosenOpponent"),
            "{name} different reader cannot be promoted"
        );
        assert!(
            !encoded.contains("SecretLinkedOpponent"),
            "{name} uses an as-enters producer not a triggered entrant"
        );
    }
}

#[test]
fn doubled_etb_reveal_all_house_rule_matches_any_once() {
    use engine::game::combat::AttackTarget;
    use engine::types::ability::{AbilityCost, ChoiceType};
    use engine::types::actions::GameAction;
    use engine::types::game_state::{CastPaymentMode, WaitingFor};
    const PANHARMONICON:&str="If an artifact or creature entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.";
    for (selected, exiles) in [
        (["1", "2"], true),
        (["2", "1"], true),
        (["2", "3"], false),
        (["1", "1"], true),
    ] {
        let mut s = GameScenario::new_n_player(4, 42);
        s.at_phase(Phase::PreCombatMain);
        for p in [P0, P1, P2, P3] {
            s.with_library_top(p, &["Library"; 20]);
        }
        s.add_artifact_from_oracle(P0, "Panharmonicon", PANHARMONICON);
        let leonin = s
            .add_creature_to_hand_from_oracle(P0, "Stalking Leonin", 3, 3, LEONIN)
            .with_mana_cost(ManaCost::generic(0))
            .id();
        let attackers = (0..2)
            .map(|i| s.add_creature(P1, &format!("Attacker {i}"), 1, 1).id())
            .collect::<Vec<_>>();
        let mut r = s.build();
        r.cast(leonin).resolve();
        let mut choices = 0;
        for _ in 0..100 {
            match &r.state().waiting_for {
                WaitingFor::NamedChoice {
                    player: P0,
                    choice_type: ChoiceType::SecretLinkedOpponent,
                    ..
                } => {
                    let choice = selected
                        .get(choices)
                        .expect("exactly two real ETB prompts")
                        .to_string();
                    r.act(GameAction::ChooseOption { choice }).unwrap();
                    choices += 1;
                }
                WaitingFor::OrderTriggers { triggers, .. } => {
                    let order = (0..triggers.len()).collect();
                    r.act(GameAction::OrderTriggers { order }).unwrap();
                }
                WaitingFor::Priority { .. } if choices == 2 && r.state().stack.is_empty() => break,
                WaitingFor::Priority { .. } => {
                    r.act(GameAction::PassPriority).unwrap();
                }
                unexpected => panic!("unexpected prompt {unexpected:?}"),
            }
        }
        assert_eq!(choices, 2, "actual Panharmonicon must double ETB");
        let object = &r.state().objects[&leonin];
        assert_eq!(
            object.secret_linked_opponent.unwrap().opponent,
            PlayerId(selected[0].parse().unwrap()),
            "first secret preserved, not overwritten"
        );
        assert_eq!(object.additional_secret_linked_opponents.len(), 1);
        assert_eq!(
            object.additional_secret_linked_opponents[0].opponent,
            PlayerId(selected[1].parse().unwrap()),
            "second secret preserved independently"
        );
        assert!(object.linked_opponent_house_rule_applies);
        for viewer in [P1, P2, P3] {
            let view = filter_state_for_viewer(r.state(), viewer);
            let object = &view.objects[&leonin];
            assert!(object.secret_linked_opponent.is_none());
            assert!(object.additional_secret_linked_opponents.is_empty());
            assert!(
                object.linked_opponent_house_rule_applies,
                "house rule flag is public, no secret revealed"
            );
        }
        // Serialize both secrets and the label, then resume the actual state.
        let saved = serde_json::to_string(r.state()).unwrap();
        let restored = serde_json::from_str(&saved).unwrap();
        r = engine::game::scenario::GameRunner::from_state(restored);
        let object = &r.state().objects[&leonin];
        assert_eq!(object.additional_secret_linked_opponents.len(), 1);
        for seat in [P1, P2, P3] {
            let original = engine::ai_support::ai_decision_state_for_seat(r.state(), seat);
            let mut alternate = r.state().clone();
            let object = alternate.objects.get_mut(&leonin).unwrap();
            object.secret_linked_opponent.as_mut().unwrap().opponent = P3;
            object.additional_secret_linked_opponents[0].opponent = P1;
            let projected = engine::ai_support::ai_decision_state_for_seat(&alternate, seat);
            assert_eq!(
                original.objects[&leonin].secret_linked_opponent,
                projected.objects[&leonin].secret_linked_opponent
            );
            assert_eq!(
                original.objects[&leonin].additional_secret_linked_opponents,
                projected.objects[&leonin].additional_secret_linked_opponents
            );
        }
        let index = object
            .abilities
            .iter()
            .position(|a| matches!(a.cost.as_ref(), Some(AbilityCost::RevealChosenOpponent)))
            .unwrap();
        r.state_mut().active_player = P1;
        r.state_mut().priority_player = P1;
        r.state_mut().waiting_for = WaitingFor::Priority { player: P1 };
        r.advance_to_combat();
        r.declare_attackers(&[
            (attackers[0], AttackTarget::Player(P0)),
            (attackers[1], AttackTarget::Player(P0)),
        ])
        .unwrap();
        for _ in 0..4 {
            if r.state().priority_player == P0 {
                break;
            }
            r.act(GameAction::PassPriority).unwrap();
        }
        assert_eq!(r.state().priority_player, P0);
        r.act(GameAction::ActivateAbility {
            source_id: leonin,
            ability_index: index,
            payment_mode: CastPaymentMode::Auto,
        })
        .unwrap();
        for viewer in [P1, P2, P3] {
            let view = filter_state_for_viewer(r.state(), viewer);
            assert!(view.objects[&leonin].secret_linked_opponent.is_none());
            assert!(view.objects[&leonin]
                .additional_secret_linked_opponents
                .is_empty());
        }
        r.act(GameAction::CancelCast).unwrap();
        assert_eq!(
            r.state().objects[&leonin]
                .additional_secret_linked_opponents
                .len(),
            1
        );
        r.act(GameAction::ActivateAbility {
            source_id: leonin,
            ability_index: index,
            payment_mode: CastPaymentMode::Auto,
        })
        .unwrap();
        let paid = r
            .act(GameAction::ChooseTarget {
                target: Some(engine::types::ability::TargetRef::Object(attackers[0])),
            })
            .unwrap();
        let actual: Vec<_> = paid
            .events
            .iter()
            .filter_map(|event| match event {
                engine::types::events::GameEvent::ChosenOpponentRevealed {
                    player: P0,
                    opponent,
                } => Some(*opponent),
                _ => None,
            })
            .collect();
        assert_eq!(
            actual,
            selected
                .map(|value| PlayerId(value.parse().unwrap()))
                .to_vec()
        );
        for viewer in [P0, P1, P2, P3] {
            let view = filter_state_for_viewer(r.state(), viewer);
            let object = &view.objects[&leonin];
            assert!(object.secret_linked_opponent.is_none());
            assert!(object.additional_secret_linked_opponents.is_empty());
            assert_eq!(object.revealed_linked_opponent.unwrap().opponent, actual[0]);
            assert_eq!(
                object.additional_revealed_linked_opponents[0].opponent,
                actual[1]
            );
            assert!(object.chosen_attributes.is_empty());
        }
        // The paid stack snapshot also survives serialization and remains exact.
        let saved = serde_json::to_string(r.state()).unwrap();
        r = engine::game::scenario::GameRunner::from_state(serde_json::from_str(&saved).unwrap());
        r.advance_until_stack_empty();
        assert_eq!(
            r.state().objects[&attackers[0]].zone,
            if exiles {
                Zone::Exile
            } else {
                Zone::Battlefield
            }
        );
        assert_eq!(r.state().objects[&attackers[1]].zone, Zone::Battlefield);
        r.state_mut().priority_player = P0;
        r.state_mut().waiting_for = WaitingFor::Priority { player: P0 };
        assert!(r
            .act(GameAction::ActivateAbility {
                source_id: leonin,
                ability_index: index,
                payment_mode: CastPaymentMode::Auto
            })
            .is_err());
    }
}

#[test]
fn repeat_house_rule_remains_disclosed_not_false_official_support() {
    use engine::game::coverage::{
        card_face_gaps, card_face_has_unimplemented_parts, REPEATED_SECRET_LINKED_OPPONENT_GAP,
    };
    use engine::parser::oracle::parse_oracle_text;
    use engine::types::card::CardFace;
    let parsed = parse_oracle_text(
        LEONIN,
        "Stalking Leonin",
        &[],
        &["Creature".to_string()],
        &[],
    );
    let face = CardFace {
        name: "Stalking Leonin".to_string(),
        oracle_text: Some(LEONIN.to_string()),
        abilities: parsed.abilities,
        triggers: parsed.triggers,
        ..CardFace::default()
    };
    let gaps = card_face_gaps(&face);
    assert!(
        gaps.iter()
            .any(|gap| gap == REPEATED_SECRET_LINKED_OPPONENT_GAP),
        "{gaps:?}"
    );
    assert!(card_face_has_unimplemented_parts(&face));
}
