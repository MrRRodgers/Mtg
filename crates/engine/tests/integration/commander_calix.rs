//! Calix's genuine loyalty abilities, exercised through four-seat legal actions.
use engine::ai_support::legal_actions;
use engine::game::scenario::{GameRunner, GameScenario, P0, P1};
use engine::types::ability::{AbilityCost, DigRestOrder, DigSource, Duration, Effect, TargetRef};
use engine::types::actions::GameAction;
use engine::types::events::GameEvent;
use engine::types::format::FormatConfig;
use engine::types::game_state::{CastPaymentMode, ExileLinkKind, WaitingFor};
use engine::types::identifiers::ObjectId;
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
use engine::types::zones::Zone;

const CALIX: &str = "[+1]: Look at the top four cards of your library. You may reveal an enchantment card from among them and put that card into your hand. Put the rest on the bottom of your library in a random order.\n[−3]: Exile target creature or enchantment you don't control until target enchantment you control leaves the battlefield.\n[−7]: Return all enchantment cards from your graveyard to the battlefield.";
const P2: PlayerId = PlayerId(2);
const P3: PlayerId = PlayerId(3);

fn scenario(seed: u64) -> GameScenario {
    let mut s = GameScenario::new_with_format(FormatConfig::commander(), 4, seed);
    s.at_phase(Phase::PreCombatMain);
    for p in [P1, P2, P3] {
        s.with_library_top(p, &["Filler", "Filler"]);
    }
    s
}
fn calix(s: &mut GameScenario, loyalty: u32) -> ObjectId {
    s.add_planeswalker_from_oracle(P0, "Calix, Destiny's Hand", "Calix", loyalty, CALIX)
        .id()
}
fn activate(r: &mut GameRunner, id: ObjectId, index: usize) {
    let action = GameAction::ActivateAbility {
        source_id: id,
        ability_index: index,
        payment_mode: CastPaymentMode::Auto,
    };
    assert!(legal_actions(r.state()).iter().any(|a| matches!(a, GameAction::ActivateAbility { source_id, ability_index, .. } if *source_id == id && *ability_index == index)));
    r.act(action).unwrap();
}
fn choose(r: &mut GameRunner, id: ObjectId) {
    r.act(GameAction::ChooseTarget {
        target: Some(TargetRef::Object(id)),
    })
    .unwrap();
}
fn pass_to(r: &mut GameRunner, p: PlayerId) {
    for _ in 0..4 {
        if matches!(r.state().waiting_for, WaitingFor::Priority { player } if player == p) {
            return;
        }
        r.act(GameAction::PassPriority).unwrap();
    }
    panic!("priority didn't reach {:?}", p);
}

#[test]
fn calix_parser_lowers_all_three_exact_loyalty_abilities() {
    let parsed = engine::parser::oracle::parse_oracle_text(
        CALIX,
        "Calix, Destiny's Hand",
        &[],
        &["Legendary".into(), "Planeswalker".into()],
        &["Calix".into()],
    );
    assert!(
        parsed.parse_warnings.is_empty(),
        "{:?}",
        parsed.parse_warnings
    );
    assert_eq!(parsed.abilities.len(), 3);
    assert!(matches!(
        parsed.abilities[0].cost,
        Some(AbilityCost::Loyalty { amount: 1 })
    ));
    assert!(matches!(
        &*parsed.abilities[0].effect,
        Effect::Dig {
            keep_count: Some(1),
            up_to: true,
            destination: Some(Zone::Hand),
            rest_destination: Some(Zone::Library),
            rest_order: DigRestOrder::Random,
            reveal: false,
            source: DigSource::LibraryRevealChosen,
            ..
        }
    ));
    assert!(matches!(
        parsed.abilities[1].cost,
        Some(AbilityCost::Loyalty { amount: -3 })
    ));
    assert!(matches!(
        parsed.abilities[1].duration,
        Some(Duration::UntilTargetLeavesPlay {
            slot: 1,
            anchor: None
        })
    ));
    assert!(matches!(
        &*parsed.abilities[1].sub_ability.as_ref().unwrap().effect,
        Effect::TargetOnly { .. }
    ));
    assert!(matches!(
        &*parsed.abilities[2].effect,
        Effect::ChangeZoneAll {
            origin: Some(Zone::Graveyard),
            destination: Zone::Battlefield,
            ..
        }
    ));
}

#[test]
fn calix_plus_one_private_look_optional_reveal_and_random_bottom() {
    let mut orders = std::collections::BTreeSet::new();
    for seed in 1..=12 {
        let mut s = scenario(seed);
        let walker = calix(&mut s, 4);
        let deep1 = s.add_card_to_library_top(P0, "Deep one");
        let deep2 = s.add_card_to_library_top(P0, "Deep two");
        let no1 = s
            .add_creature_to_library_top(P0, "Nonenchantment one", 2, 2)
            .id();
        let no2 = s
            .add_creature_to_library_top(P0, "Nonenchantment two", 2, 2)
            .id();
        let yes1 = s
            .add_creature_to_library_top(P0, "Enchantment one", 2, 2)
            .as_enchantment()
            .id();
        let yes2 = s
            .add_creature_to_library_top(P0, "Enchantment two", 2, 2)
            .as_enchantment()
            .id();
        let mut r = s.build();
        activate(&mut r, walker, 0);
        r.advance_until_stack_empty();
        let WaitingFor::DigChoice {
            cards,
            selectable_cards,
            keep_count,
            up_to,
            ..
        } = &r.state().waiting_for
        else {
            panic!(
                "expected private DigChoice, got {:?}",
                r.state().waiting_for
            )
        };
        assert_eq!(*keep_count, 1);
        assert!(*up_to);
        assert_eq!(cards.len(), 4);
        assert!(
            cards.contains(&no1)
                && cards.contains(&no2)
                && cards.contains(&yes1)
                && cards.contains(&yes2)
        );
        assert!(selectable_cards.contains(&yes1) && selectable_cards.contains(&yes2));
        assert!(!selectable_cards.contains(&no1) && !selectable_cards.contains(&no2));
        assert!(
            cards
                .iter()
                .all(|id| !r.state().revealed_cards.contains(id)),
            "the entire initial look is private"
        );
        let opponent = engine::game::visibility::filter_state_for_viewer(r.state(), P1);
        let WaitingFor::DigChoice {
            cards: hidden,
            selectable_cards: hidden_selectable,
            ..
        } = &opponent.waiting_for
        else {
            panic!("opponent projection")
        };
        assert_eq!(hidden.len(), 4);
        assert_eq!(hidden_selectable.len(), 4, "eligibility count cannot leak");
        assert!(hidden
            .iter()
            .chain(hidden_selectable)
            .all(|id| *id == ObjectId(0)));

        let keep = seed % 2 == 1;
        let result = r
            .act(GameAction::SelectCards {
                cards: if keep { vec![yes1] } else { vec![] },
            })
            .unwrap();
        let revealed: Vec<_> = result
            .events
            .iter()
            .filter_map(|e| match e {
                GameEvent::CardsRevealed { card_ids, .. } => Some(card_ids.clone()),
                _ => None,
            })
            .flatten()
            .collect();
        assert_eq!(revealed, if keep { vec![yes1] } else { vec![] });
        let library: Vec<_> = r.state().players[0].library.iter().copied().collect();
        assert_eq!(
            &library[..2],
            &[deep2, deep1],
            "do not shuffle untouched deeper cards"
        );
        let mut expected = vec![no1, no2, yes2];
        if !keep {
            expected.push(yes1);
        }
        let mut rest = library[2..].to_vec();
        rest.sort();
        expected.sort();
        assert_eq!(rest, expected);
        if keep {
            assert_eq!(r.state().objects[&yes1].zone, Zone::Hand);
            orders.insert(library[2..].to_vec());
        }
    }
    assert!(orders.len() > 1, "fixed order is not random order");
}

struct Board {
    r: GameRunner,
    walker: ObjectId,
    victim: ObjectId,
    anchor: ObjectId,
    other_anchor: ObjectId,
    other_victim: ObjectId,
    own_creature: ObjectId,
    destroy_walker: ObjectId,
    destroy_anchor: ObjectId,
    destroy_other: ObjectId,
    blink_anchor: ObjectId,
    destroy_victim: ObjectId,
    steal_anchor: ObjectId,
}
fn board() -> Board {
    let mut s = scenario(42);
    s.with_library_top(P0, &["Filler", "Filler"]);
    let walker = calix(&mut s, 4);
    let victim = s.add_creature(P2, "Victim", 3, 3).id();
    let other_victim = s.add_enchantment_from_oracle(P3, "Other Victim", "").id();
    let anchor = s.add_enchantment_from_oracle(P0, "Anchor", "").id();
    let other_anchor = s.add_enchantment_from_oracle(P0, "Other anchor", "").id();
    let own_creature = s.add_creature(P0, "Own creature", 2, 2).id();
    let destroy_walker = s
        .add_spell_to_hand_from_oracle(P1, "Destroy Walker", true, "Destroy target planeswalker.")
        .id();
    let destroy_anchor = s
        .add_spell_to_hand_from_oracle(P1, "Destroy Anchor", true, "Destroy target enchantment.")
        .id();
    let destroy_other = s
        .add_spell_to_hand_from_oracle(P1, "Destroy Other", true, "Destroy target enchantment.")
        .id();
    let blink_anchor=s.add_spell_to_hand_from_oracle(P1,"Blink Anchor",true,"Exile target enchantment, then return it to the battlefield under its owner's control.").id();
    let destroy_victim = s
        .add_spell_to_hand_from_oracle(P1, "Destroy Victim", true, "Destroy target creature.")
        .id();
    let steal_anchor = s
        .add_spell_to_hand_from_oracle(
            P1,
            "Steal Anchor",
            true,
            "Gain control of target enchantment.",
        )
        .id();
    Board {
        r: s.build(),
        walker,
        victim,
        anchor,
        other_anchor,
        other_victim,
        own_creature,
        destroy_walker,
        destroy_anchor,
        destroy_other,
        blink_anchor,
        destroy_victim,
        steal_anchor,
    }
}
fn announce(b: &mut Board) {
    activate(&mut b.r, b.walker, 1);
    let WaitingFor::TargetSelection { target_slots, .. } = &b.r.state().waiting_for else {
        panic!("missing target prompt")
    };
    assert_eq!(target_slots.len(), 2);
    let victims = &target_slots[0].legal_targets;
    let anchors = &target_slots[1].legal_targets;
    assert!(
        victims.contains(&TargetRef::Object(b.victim))
            && victims.contains(&TargetRef::Object(b.other_victim))
    );
    assert!(
        !victims.contains(&TargetRef::Object(b.own_creature))
            && !victims.contains(&TargetRef::Object(b.anchor))
    );
    assert!(
        anchors.contains(&TargetRef::Object(b.anchor))
            && anchors.contains(&TargetRef::Object(b.other_anchor))
    );
    assert!(
        !anchors.contains(&TargetRef::Object(b.other_victim))
            && !anchors.contains(&TargetRef::Object(b.own_creature))
    );
    choose(&mut b.r, b.victim);
    choose(&mut b.r, b.anchor);
}
#[test]
fn calix_minus_three_exact_anchor_and_independent_calix() {
    let mut b = board();
    announce(&mut b);
    b.r.advance_until_stack_empty();
    assert_eq!(b.r.state().objects[&b.victim].zone, Zone::Exile);
    assert_eq!(b.r.state().objects[&b.anchor].zone, Zone::Battlefield);
    assert!(b.r.state().exile_links.iter().any(|l| l.source_id==b.walker&&l.exiled_id==b.victim&&matches!(l.kind,ExileLinkKind::UntilTargetLeaves { anchor, .. } if anchor.object_id==b.anchor)));
    pass_to(&mut b.r, P1);
    b.r.cast(b.destroy_other)
        .target_object(b.other_anchor)
        .resolve();
    assert_eq!(b.r.state().objects[&b.victim].zone, Zone::Exile);
    pass_to(&mut b.r, P1);
    b.r.cast(b.destroy_walker).target_object(b.walker).resolve();
    assert_eq!(b.r.state().objects[&b.walker].zone, Zone::Graveyard);
    assert_eq!(b.r.state().objects[&b.victim].zone, Zone::Exile);
    pass_to(&mut b.r, P1);
    b.r.cast(b.destroy_anchor).target_object(b.anchor).resolve();
    assert_eq!(b.r.state().objects[&b.victim].zone, Zone::Battlefield);
    assert_eq!(b.r.state().objects[&b.victim].controller, P2);
    assert!(b.r.state().stack.is_empty());
    assert!(!b
        .r
        .state()
        .exile_links
        .iter()
        .any(|l| l.exiled_id == b.victim));
}
#[test]
fn calix_does_not_exile_on_illegal_or_reentered_anchor() {
    for blink in [false, true] {
        let mut b = board();
        announce(&mut b);
        pass_to(&mut b.r, P1);
        let spell = if blink {
            b.blink_anchor
        } else {
            b.destroy_anchor
        };
        b.r.cast(spell).target_object(b.anchor).resolve();
        b.r.advance_until_stack_empty();
        assert_eq!(b.r.state().objects[&b.victim].zone, Zone::Battlefield);
        assert!(!b
            .r
            .state()
            .exile_links
            .iter()
            .any(|l| l.exiled_id == b.victim));
    }
}
#[test]
fn calix_minus_seven_returns_only_own_enchantments() {
    let mut s = scenario(1);
    s.with_library_top(P0, &["Filler", "Filler"]);
    let walker = calix(&mut s, 8);
    let yes = s
        .add_creature_to_graveyard(P0, "Enchantment creature", 2, 2)
        .as_enchantment()
        .id();
    let no = s.add_creature_to_graveyard(P0, "Creature", 2, 2).id();
    let other = s
        .add_creature_to_graveyard(P2, "Their enchantment", 2, 2)
        .as_enchantment()
        .id();
    let mut r = s.build();
    activate(&mut r, walker, 2);
    r.advance_until_stack_empty();
    assert_eq!(r.state().objects[&yes].zone, Zone::Battlefield);
    assert_eq!(r.state().objects[&no].zone, Zone::Graveyard);
    assert_eq!(r.state().objects[&other].zone, Zone::Graveyard);
}

#[test]
fn calix_can_leave_before_the_ability_resolves_but_anchor_must_stay() {
    let mut b = board();
    announce(&mut b);
    pass_to(&mut b.r, P1);
    b.r.cast(b.destroy_walker).target_object(b.walker).resolve();
    b.r.advance_until_stack_empty();
    assert_eq!(b.r.state().objects[&b.walker].zone, Zone::Graveyard);
    assert_eq!(b.r.state().objects[&b.victim].zone, Zone::Exile);
    pass_to(&mut b.r, P1);
    b.r.cast(b.blink_anchor).target_object(b.anchor).resolve();
    assert_eq!(b.r.state().objects[&b.anchor].zone, Zone::Battlefield);
    assert_eq!(b.r.state().objects[&b.victim].zone, Zone::Battlefield);
}

#[test]
fn calix_does_not_retarget_an_illegal_exile_victim() {
    let mut b = board();
    announce(&mut b);
    pass_to(&mut b.r, P1);
    b.r.cast(b.destroy_victim).target_object(b.victim).resolve();
    b.r.advance_until_stack_empty();
    assert_eq!(b.r.state().objects[&b.victim].zone, Zone::Graveyard);
    assert_eq!(b.r.state().objects[&b.other_victim].zone, Zone::Battlefield);
    assert!(b.r.state().exile_links.is_empty());
}
#[test]
fn calix_control_change_before_and_after_resolution_is_distinct() {
    for before in [false, true] {
        let mut b = board();
        announce(&mut b);
        if !before {
            b.r.advance_until_stack_empty();
        }
        pass_to(&mut b.r, P1);
        b.r.cast(b.steal_anchor).target_object(b.anchor).resolve();
        b.r.advance_until_stack_empty();
        assert_eq!(b.r.state().objects[&b.anchor].controller, P1);
        assert_eq!(
            b.r.state().objects[&b.victim].zone,
            if before {
                Zone::Battlefield
            } else {
                Zone::Exile
            }
        );
        if !before {
            pass_to(&mut b.r, P1);
            b.r.cast(b.destroy_anchor).target_object(b.anchor).resolve();
            assert_eq!(b.r.state().objects[&b.victim].zone, Zone::Battlefield);
        }
    }
}
#[test]
fn calix_minus_three_is_unavailable_without_own_enchantment() {
    let mut s = scenario(42);
    s.with_library_top(P0, &["Filler", "Filler"]);
    let walker = calix(&mut s, 4);
    s.add_creature(P1, "Victim", 2, 2);
    s.add_enchantment_from_oracle(P2, "Opposing enchantment", "");
    let r = s.build();
    assert!(!legal_actions(r.state()).iter().any(|a|matches!(a,GameAction::ActivateAbility{source_id,ability_index:1,..} if *source_id==walker)));
}
