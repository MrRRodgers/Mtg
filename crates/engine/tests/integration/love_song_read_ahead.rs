//! Actual four-seat Love Song of Night and Day read-ahead and chapter pipeline.
use engine::ai_support::legal_actions;
use engine::game::object_reads::Reader;
use engine::game::scenario::{GameRunner, GameScenario, P0};
use engine::types::ability::TargetRef;
use engine::types::actions::GameAction;
use engine::types::counter::CounterType;
use engine::types::game_state::{CastPaymentMode, PersistedGameState, WaitingFor};
use engine::types::identifiers::ObjectId;
use engine::types::keywords::Keyword;
use engine::types::mana::{ManaColor, ManaCost, ManaCostShard};
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
use engine::types::zones::Zone;

const ORACLE: &str = "Read ahead (Choose a chapter and start with that many lore counters. Add one after your draw step. Skipped chapters don't trigger. Sacrifice after III.)\nI — You and target opponent each draw two cards.\nII — Create a 1/1 white Bird creature token with flying.\nIII — Put a +1/+1 counter on each of up to two target creatures.";
const P3: PlayerId = PlayerId(3);

fn setup() -> (GameRunner, ObjectId, [ObjectId; 3]) {
    setup_with(false, false)
}
fn setup_with(hexproof: bool, double: bool) -> (GameRunner, ObjectId, [ObjectId; 3]) {
    let mut s = GameScenario::new_n_player(4, 42);
    s.at_phase(Phase::PreCombatMain);
    for seat in 0..4 {
        for i in 0..16 {
            s.add_card_to_library_top(PlayerId(seat), &format!("Filler {seat} {i}"));
        }
    }
    for _ in 0..3 {
        s.add_basic_land(P0, ManaColor::White);
    }
    if hexproof {
        for p in 1..4 {
            s.add_enchantment_from_oracle(PlayerId(p), "Leyline of Sanctity", "You have hexproof.");
        }
    }
    if double {
        s.add_enchantment_from_oracle(P0,"Doubling Season","If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.\nIf an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead.");
    }
    let own = s.add_creature(P0, "Own creature", 2, 2).id();
    let other = s.add_creature(PlayerId(1), "Other creature", 2, 2).id();
    let decoy = s.add_creature(PlayerId(2), "Decoy creature", 2, 2).id();
    let saga = s
        .add_enchantment_to_hand_from_oracle(P0, "Love Song of Night and Day", ORACLE)
        .with_subtypes(vec!["Saga"])
        .with_mana_cost(ManaCost::Cost {
            generic: 2,
            shards: vec![ManaCostShard::White],
        })
        .from_oracle_text_with_keywords(&["Read ahead"], ORACLE)
        .id();
    (s.build(), saga, [own, other, decoy])
}
fn idle(r: &GameRunner) -> bool {
    r.state().active_player == P0
        && r.state().phase == Phase::PreCombatMain
        && r.state().stack.is_empty()
        && matches!(r.state().waiting_for, WaitingFor::Priority { player: P0 })
}
fn counters(r: &GameRunner, id: ObjectId, kind: CounterType) -> u32 {
    r.state().objects[&id]
        .counters(Reader::Outside)
        .get(&kind)
        .copied()
        .unwrap_or_default()
}
fn birds(r: &GameRunner) -> Vec<ObjectId> {
    r.state()
        .battlefield
        .iter()
        .copied()
        .filter(|id| {
            let o = &r.state().objects[id];
            o.is_token && o.name == "Bird"
        })
        .collect()
}
fn hand(r: &GameRunner) -> [usize; 4] {
    std::array::from_fn(|p| r.state().players[p].hand.len())
}
fn restore(r: &mut GameRunner) {
    let prompt = r.state().waiting_for.clone();
    let saved = serde_json::to_string(&PersistedGameState::capture(r.state().clone())).unwrap();
    let state: PersistedGameState = serde_json::from_str(&saved).unwrap();
    *r = GameRunner::from_state(state.into_game_state().unwrap());
    assert_eq!(r.state().waiting_for, prompt);
}
fn cast_read_ahead(r: &mut GameRunner, saga: ObjectId, chapter: u32) {
    cast_read_ahead_amount(r, saga, chapter, chapter)
}
fn cast_read_ahead_amount(r: &mut GameRunner, saga: ObjectId, chapter: u32, lore: u32) {
    let card_id = r.state().objects[&saga].card_id;
    r.act(GameAction::CastSpell {
        object_id: saga,
        card_id,
        targets: vec![],
        payment_mode: CastPaymentMode::Auto,
    })
    .unwrap();
    for _ in 0..16 {
        if matches!(r.state().waiting_for, WaitingFor::NamedChoice { .. }) {
            break;
        }
        r.act(GameAction::PassPriority).unwrap();
    }
    let WaitingFor::NamedChoice {
        player,
        options,
        source,
        ..
    } = &r.state().waiting_for
    else {
        panic!("read ahead prompt: {:?}", r.state().waiting_for)
    };
    assert_eq!(*player, P0);
    assert_eq!(
        options,
        &vec!["1".to_string(), "2".to_string(), "3".to_string()]
    );
    assert_eq!(r.state().objects[&saga].zone, Zone::Stack);
    assert_eq!(
        source.as_ref().unwrap().binding,
        engine::types::game_state::NamedChoiceSourceBinding::PendingEntry
    );
    assert_eq!(counters(r, saga, CounterType::Lore), 0);
    restore(r);
    let pick = GameAction::ChooseOption {
        choice: chapter.to_string(),
    };
    assert!(legal_actions(r.state()).contains(&pick));
    r.act(pick).unwrap();
    assert_eq!(r.state().objects[&saga].zone, Zone::Battlefield);
    assert_eq!(counters(r, saga, CounterType::Lore), lore);
}
/// Drive actual admitted actions. All chapter targets are checked, including
/// distinctness on the second target and an explicit no-target election.
fn drive(
    r: &mut GameRunner,
    saga: ObjectId,
    until: impl Fn(&GameRunner) -> bool,
    targets: &[ObjectId],
) {
    let mut selected = 0;
    for _ in 0..500 {
        if until(r) {
            return;
        }
        let action = match &r.state().waiting_for {
            WaitingFor::Priority { .. } => GameAction::PassPriority,
            WaitingFor::DeclareAttackers { .. } => GameAction::DeclareAttackers {
                attacks: vec![],
                bands: vec![],
            },
            WaitingFor::DeclareBlockers { .. } => GameAction::DeclareBlockers {
                assignments: vec![],
            },
            WaitingFor::TriggerTargetSelection {
                player,
                source_id,
                description,
                selection,
                ..
            } => {
                assert_eq!(*player, P0);
                assert_eq!(*source_id, Some(saga));
                if description.as_deref() == Some("Chapter 1") {
                    assert_eq!(selection.current_legal_targets.len(), 3);
                    assert!(!selection
                        .current_legal_targets
                        .contains(&TargetRef::Player(P0)));
                    assert!(selection
                        .current_legal_targets
                        .contains(&TargetRef::Player(P3)));
                    GameAction::ChooseTarget {
                        target: Some(TargetRef::Player(P3)),
                    }
                } else {
                    assert_eq!(description.as_deref(), Some("Chapter 3"));
                    if selected > 0 {
                        assert!(!selection
                            .current_legal_targets
                            .contains(&TargetRef::Object(targets[0])));
                    }
                    let target = targets.get(selected).map(|id| TargetRef::Object(*id));
                    if target.is_some() {
                        selected += 1;
                    }
                    GameAction::ChooseTarget { target }
                }
            }
            WaitingFor::OrderTriggers { triggers, .. } => GameAction::OrderTriggers {
                order: (0..triggers.len()).collect(),
            },
            wait => panic!("unexpected wait {wait:?}"),
        };
        assert!(
            legal_actions(r.state()).contains(&action),
            "{action:?} not offered at {:?}",
            r.state().waiting_for
        );
        r.act(action).unwrap();
    }
    panic!("did not reach settled chapter {:?}", r.state().waiting_for);
}
fn assert_bird(r: &GameRunner) {
    let ids = birds(r);
    assert_eq!(ids.len(), 1);
    let b = &r.state().objects[&ids[0]];
    assert_eq!(b.controller, P0);
    assert_eq!(b.power(Reader::Outside), Some(1));
    assert_eq!(b.toughness(Reader::Outside), Some(1));
    assert_eq!(b.effective_colors(), vec![ManaColor::White]);
    assert_eq!(b.card_types.subtypes, vec!["Bird"]);
    assert!(b.has_keyword(&Keyword::Flying));
}

#[test]
fn love_song_real_four_seat_each_start_chapter_and_later_chapters() {
    for start in 1..=3 {
        let (mut r, saga, creatures) = setup();
        let before = hand(&r);
        let turn = r.state().turn_number;
        cast_read_ahead(&mut r, saga, start);
        drive(&mut r, saga, idle, &creatures[0..2]);
        let after = hand(&r);
        assert_eq!(
            after,
            [
                before[0] - 1 + if start == 1 { 2 } else { 0 },
                before[1],
                before[2],
                before[3] + if start == 1 { 2 } else { 0 }
            ]
        );
        if start == 1 {
            assert!(birds(&r).is_empty());
        }
        if start == 2 {
            assert_bird(&r);
        }
        if start < 3 {
            assert_eq!(counters(&r, saga, CounterType::Lore), start);
            assert_eq!(r.state().objects[&saga].zone, Zone::Battlefield);
            assert_eq!(counters(&r, creatures[0], CounterType::Plus1Plus1), 0);
        } else {
            assert!(birds(&r).is_empty());
        }
        for chapter in (start + 1)..=3 {
            drive(
                &mut r,
                saga,
                |r| idle(r) && r.state().turn_number >= turn + 4 * (chapter - start),
                &creatures[0..2],
            );
            if chapter == 2 {
                assert_bird(&r);
                assert_eq!(counters(&r, saga, CounterType::Lore), 2);
            }
        }
        assert_eq!(r.state().objects[&saga].zone, Zone::Graveyard);
        assert_eq!(counters(&r, creatures[0], CounterType::Plus1Plus1), 1);
        assert_eq!(counters(&r, creatures[1], CounterType::Plus1Plus1), 1);
        assert_eq!(counters(&r, creatures[2], CounterType::Plus1Plus1), 0);
    }
}
#[test]
fn love_song_chapter_three_may_choose_zero_or_one() {
    for amount in 0..=1 {
        let (mut r, saga, creatures) = setup();
        cast_read_ahead(&mut r, saga, 3);
        drive(&mut r, saga, idle, &creatures[..amount]);
        assert_eq!(r.state().objects[&saga].zone, Zone::Graveyard);
        assert_eq!(
            counters(&r, creatures[0], CounterType::Plus1Plus1),
            amount as u32
        );
        assert_eq!(counters(&r, creatures[1], CounterType::Plus1Plus1), 0);
        assert_eq!(counters(&r, creatures[2], CounterType::Plus1Plus1), 0);
    }
}

#[test]
fn love_song_parser_exact_card_coverage_and_unrelated_negative_controls() {
    use engine::database::synthesis::synthesize_all;
    use engine::game::coverage::card_face_gaps;
    use engine::parser::oracle::parse_oracle_text;
    use engine::types::ability::{
        AbilityDefinition, AbilityKind, ChoiceType, Effect, QuantityExpr, QuantityRef, TargetFilter,
    };
    use engine::types::card::CardFace;
    use engine::types::card_type::CoreType;
    let parsed = parse_oracle_text(
        ORACLE,
        "Love Song of Night and Day",
        &["Read ahead".into()],
        &["Enchantment".into()],
        &["Saga".into()],
    );
    let mut face = CardFace {
        name: "Love Song of Night and Day".into(),
        oracle_text: Some(ORACLE.into()),
        keywords: vec![Keyword::ReadAhead],
        triggers: parsed.triggers,
        abilities: parsed.abilities,
        replacements: parsed.replacements,
        static_abilities: parsed.statics,
        ..Default::default()
    };
    face.card_type.core_types.push(CoreType::Enchantment);
    face.card_type.subtypes.push("Saga".into());
    synthesize_all(&mut face);
    assert_eq!(
        face.triggers
            .iter()
            .map(|t| t.saga_chapter.unwrap())
            .collect::<Vec<_>>(),
        vec![1, 2, 3]
    );
    let enter = face.replacements[0]
        .execute
        .as_deref()
        .expect("actual synthesized entry");
    assert!(matches!(
        &*enter.effect,
        Effect::Choose {
            choice_type: ChoiceType::NumberRange {
                min: 1,
                max: Some(3),
                ..
            },
            persist: true,
            ..
        }
    ));
    assert!(matches!(
        &*enter.sub_ability.as_deref().unwrap().effect,
        Effect::PutCounter {
            counter_type: CounterType::Lore,
            count: QuantityExpr::Ref {
                qty: QuantityRef::ChosenNumber
            },
            target: TargetFilter::SelfRef
        }
    ));
    let gap = "ResolverFeature:quantity_ref:ChosenNumber".to_string();
    assert!(
        card_face_gaps(&face).is_empty(),
        "{:?}",
        card_face_gaps(&face)
    );
    let mut wrong = face.clone();
    wrong.keywords.clear();
    assert!(card_face_gaps(&wrong).contains(&gap));
    let mut wrong = face.clone();
    let e = wrong.replacements[0].execute.as_deref_mut().unwrap();
    let Effect::Choose {
        choice_type: ChoiceType::NumberRange { max, .. },
        ..
    } = &mut *e.effect
    else {
        panic!("bounded source")
    };
    *max = Some(4);
    assert!(
        card_face_gaps(&wrong).contains(&gap),
        "wrong upper bound remains a gap"
    );
    let mut extra = face.clone();
    extra.abilities.push(AbilityDefinition::new(
        AbilityKind::Spell,
        Effect::NoteNumber {
            value: QuantityExpr::Ref {
                qty: QuantityRef::ChosenNumber,
            },
        },
    ));
    assert!(
        card_face_gaps(&extra).contains(&gap),
        "unrelated ChosenNumber on same face stays an honest gap"
    );
}

/// WotC DMU ruling: a chapter with no legal opponent target never draws
/// for the controller either. Actual targeting restrictions remain in force.
#[test]
fn love_song_no_target_does_not_draw_even_for_controller() {
    let (mut r, saga, creatures) = setup_with(true, false);
    let before = hand(&r);
    cast_read_ahead(&mut r, saga, 1);
    drive(&mut r, saga, idle, &creatures[..0]);
    assert_eq!(hand(&r), [before[0] - 1, before[1], before[2], before[3]]);
    assert_eq!(counters(&r, saga, CounterType::Lore), 1);
    assert!(birds(&r).is_empty());
}

/// The new entry-lore event goes through the real counter replacement
/// pipeline. Choosing 1 under Doubling Season actually enters with 2;
/// only chapter II triggers, and its Bird production is doubled.
#[test]
fn love_song_read_ahead_reads_entry_counter_replacement_actual_total() {
    let (mut r, saga, creatures) = setup_with(false, true);
    let before = hand(&r);
    cast_read_ahead_amount(&mut r, saga, 1, 2);
    drive(&mut r, saga, idle, &creatures[..0]);
    assert_eq!(hand(&r), [before[0] - 1, before[1], before[2], before[3]]);
    assert_eq!(counters(&r, saga, CounterType::Lore), 2);
    assert_eq!(birds(&r).len(), 2);
}
