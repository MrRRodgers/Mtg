use engine::game::game_object::AttachTarget;
use engine::game::object_reads::Reader;
use engine::game::scenario::{GameRunner, GameScenario, P0, P1};
use engine::types::ability::TargetRef;
use engine::types::actions::GameAction;
use engine::types::events::GameEvent;
use engine::types::game_state::WaitingFor;
use engine::types::identifiers::ObjectId;
use engine::types::mana::{ManaCost, ManaCostShard, ManaType, ManaUnit};
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
use engine::types::zones::Zone;

const ORACLE:&str="Flying, lifelink\nWhenever you cast a noncreature spell that targets only Feather, you may choose any number of other creatures that spell could target and pay {2} for each of those creatures. If you do, for each of those creatures, copy that spell. The copy targets that creature. (Copies of permanent spells become tokens.)";

fn stocked(n: usize) -> Vec<ManaUnit> {
    (0..n)
        .map(|_| ManaUnit::new(ManaType::Colorless, ObjectId(0), false, vec![]))
        .collect()
}

fn drive(
    r: &mut GameRunner,
    original: ObjectId,
    feather: ObjectId,
    picks: &[ObjectId],
    illegal: &[ObjectId],
    expected_max: u32,
    accept: bool,
    events: &mut Vec<GameEvent>,
) -> bool {
    let mut selected = false;
    for _ in 0..140 {
        let action = match &r.state().waiting_for {
            WaitingFor::Priority { .. } if r.state().stack.is_empty() => break,
            WaitingFor::Priority { .. } => GameAction::PassPriority,
            WaitingFor::OptionalEffectChoice { player: P0, .. } => {
                GameAction::DecideOptionalEffect { accept }
            }
            WaitingFor::ChooseObjectsSelection {
                player: P0,
                eligible,
                min,
                max,
                ..
            } => {
                assert!(accept);
                assert!(!selected, "one selection for original spell");
                assert_eq!(*min, 0);
                assert_eq!(*max, Some(expected_max));
                assert!(!eligible.contains(&TargetRef::Object(feather)));
                for id in illegal {
                    assert!(
                        !eligible.contains(&TargetRef::Object(*id)),
                        "illegal card offered {id:?}"
                    );
                }
                for id in picks {
                    assert!(
                        eligible.contains(&TargetRef::Object(*id)),
                        "eligible card missing {id:?}"
                    );
                }
                selected = true;
                GameAction::SelectTargets {
                    targets: picks.iter().copied().map(TargetRef::Object).collect(),
                }
            }
            WaitingFor::OrderTriggers { triggers, .. } => GameAction::OrderTriggers {
                order: (0..triggers.len()).collect(),
            },
            other => panic!("unexpected prompt {other:?}"),
        };
        events.extend(r.act(action).expect("valid announced response").events);
        // The original remains under all copied spells until their resolution.
        for event in events.iter().filter(|event| matches!(event,GameEvent::SpellCopied{original_id,..} if *original_id==original)) {
            assert!(matches!(event,GameEvent::SpellCopied{controller:P0,..}));
        }
    }
    assert!(r.state().stack.is_empty());
    selected
}

#[test]
fn feather_four_player_x_spell_copies_preserve_x_exclude_illegal_and_pay_exactly() {
    for (mana, count, accept) in [(8, 2, true), (5, 1, true), (8, 0, true), (8, 0, false)] {
        let mut s = GameScenario::new_n_player(4, 42);
        s.at_phase(Phase::PreCombatMain);
        let feather = s
            .add_creature_from_oracle(P0, "Feather, Radiant Arbiter", 4, 3, ORACLE)
            .id();
        let a = s.add_creature(P0, "Own bear", 2, 2).id();
        let b = s.add_creature(P1, "Enemy bear", 2, 2).id();
        let c = s.add_creature(PlayerId(2), "Other legal bear", 2, 2).id();
        let d = s
            .add_creature_from_oracle(PlayerId(3), "Shrouded bear", 2, 2, "Shroud")
            .id();
        let spell = s
            .add_spell_to_hand_from_oracle(
                P0,
                "X pump fixture",
                true,
                "Target creature gets +X/+X until end of turn.",
            )
            .with_mana_cost(ManaCost::Cost {
                shards: vec![ManaCostShard::X],
                generic: 0,
            })
            .id();
        s.with_mana_pool(P0, stocked(mana));
        let mut r = s.build();
        drop(r.cast(spell).x(2).target_object(feather).commit());
        let mut events = Vec::new();
        let picks = &[a, b][..count];
        let possible = ((mana - 2) / 2).min(3) as u32;
        assert_eq!(
            drive(
                &mut r,
                spell,
                feather,
                picks,
                &[d],
                possible,
                accept,
                &mut events
            ),
            accept
        );
        assert_eq!(
            r.state().players[0].mana_pool.total() as usize,
            mana - 2 - count * 2
        );
        for id in [a, b, c, d] {
            assert_eq!(
                r.state().objects[&id].power(Reader::Outside),
                Some(if picks.contains(&id) { 4 } else { 2 }),
                "{id:?}"
            );
        }
        assert_eq!(r.state().objects[&feather].power(Reader::Outside), Some(6));
        let copies=events.iter().filter(|event|matches!(event,GameEvent::SpellCopied{original_id,..}if *original_id==spell)).count();
        assert_eq!(copies, count);
        assert!(!events
            .iter()
            .any(|e| matches!(e,GameEvent::SpellCast{object_id,..} if *object_id!=spell)));
    }
}

#[test]
fn feather_aura_spell_chooses_other_enchantable_creature_and_copy_becomes_attached_token() {
    let mut s = GameScenario::new_n_player(4, 42);
    s.at_phase(Phase::PreCombatMain);
    let feather = s
        .add_creature_from_oracle(P0, "Feather, Radiant Arbiter", 4, 3, ORACLE)
        .id();
    let own = s.add_creature(P0, "Own alternative", 2, 2).id();
    let enemy = s.add_creature(P1, "Opposing creature", 2, 2).id();
    let enemy2 = s
        .add_creature(PlayerId(2), "Opposing creature 2", 2, 2)
        .id();
    let enemy3 = s
        .add_creature(PlayerId(3), "Opposing creature 3", 2, 2)
        .id();
    let aura = s
        .add_spell_to_hand(P0, "Aura fixture", false)
        .as_enchantment()
        .with_subtypes(vec!["Aura"])
        .from_oracle_text_with_keywords(
            &["Enchant"],
            "Enchant creature you control\nEnchanted creature gets +1/+1.",
        )
        .with_mana_cost(ManaCost::generic(0))
        .id();
    s.with_mana_pool(P0, stocked(2));
    let mut r = s.build();
    drop(r.cast(aura).target_object(feather).commit());
    let mut events = Vec::new();
    assert!(drive(
        &mut r,
        aura,
        feather,
        &[own],
        &[enemy, enemy2, enemy3],
        1,
        true,
        &mut events
    ));
    assert_eq!(r.state().players[0].mana_pool.total(), 0);
    assert_eq!(
        r.state().objects[&aura].attached_to,
        Some(AttachTarget::Object(feather))
    );
    let copies: Vec<_> = events
        .iter()
        .filter_map(|event| match event {
            GameEvent::SpellCopied {
                object_id,
                original_id,
                ..
            } if *original_id == aura => Some(*object_id),
            _ => None,
        })
        .collect();
    assert_eq!(copies.len(), 1);
    let copy = &r.state().objects[&copies[0]];
    assert_eq!(copy.zone, Zone::Battlefield);
    assert!(copy.is_token);
    assert_eq!(copy.attached_to, Some(AttachTarget::Object(own)));
    assert_eq!(r.state().objects[&own].power(Reader::Outside), Some(3));
}
