use engine::game::combat::AttackTarget;
use engine::game::game_object::AttachTarget;
use engine::game::object_reads::Reader;
use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::ability::Effect;
use engine::types::actions::GameAction;
use engine::types::events::GameEvent;
use engine::types::game_state::WaitingFor;
use engine::types::identifiers::ObjectId;
use engine::types::keywords::Keyword;
use engine::types::mana::{ManaCost, ManaPool, ManaType, ManaUnit};
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
use engine::types::zones::Zone;
const ORACLE:&str="Whenever you attack, you may pay {2} and sacrifice an Aura attached to Three Dog. When you sacrifice an Aura this way, for each other attacking creature you control, create a token that's a copy of that Aura attached to that creature.";
#[test]
fn three_dog_four_player_actual_attack_cost_exact_sacrificed_aura_lki_and_legal_hosts() {
    for (mana, accept, has_aura, pick_second, remove_attacker) in [
        (3, true, true, false, false),
        (3, true, true, true, true),
        (3, false, true, false, false),
        (1, true, true, false, false),
        (3, true, false, false, false),
    ] {
        let mut s = GameScenario::new_n_player(4, 42);
        s.at_phase(Phase::PreCombatMain);
        let dog = s
            .add_creature_from_oracle(P0, "Three Dog, Galaxy News DJ", 1, 5, ORACLE)
            .id();
        let a = s.add_creature(P0, "Attacking bear", 2, 2).id();
        let shroud = s
            .add_creature(P0, "Shroud attacker", 2, 2)
            .from_oracle_text_with_keywords(&["Shroud"], "Shroud")
            .id();
        let forbidden = s
            .add_creature(P0, "Protected attacker", 2, 2)
            .from_oracle_text_with_keywords(
                &["Protection from enchantments"],
                "Protection from enchantments",
            )
            .id();
        let non = s.add_creature(P0, "Nonattacking bear", 2, 2).id();
        let opp = s.add_creature(PlayerId(3), "Opposing bear", 2, 2).id();
        let aura = s
            .add_spell_to_hand(P0, "Aura A", false)
            .as_enchantment()
            .with_subtypes(vec!["Aura"])
            .from_oracle_text_with_keywords(
                &["Enchant"],
                "Enchant creature\nEnchanted creature gets +2/+2.",
            )
            .with_mana_cost(ManaCost::generic(0))
            .id();
        let other = s
            .add_spell_to_hand(P0, "Aura B", false)
            .as_enchantment()
            .with_subtypes(vec!["Aura"])
            .from_oracle_text_with_keywords(
                &["Enchant"],
                "Enchant creature\nEnchanted creature gets +0/+3 and has vigilance.",
            )
            .with_mana_cost(ManaCost::generic(0))
            .id();
        let mut r = s.build();
        assert!(
            r.state().objects[&forbidden]
                .keywords
                .iter()
                .any(|k| matches!(k, Keyword::Protection(_))),
            "reach: protected attacker has protection"
        );
        assert!(
            r.state().objects[&shroud].has_keyword(&Keyword::Shroud),
            "reach: shroud attacker has shroud"
        );
        r.cast(aura)
            .target_object(if has_aura { dog } else { non })
            .resolve();
        r.cast(other)
            .target_object(if has_aura { dog } else { non })
            .resolve();
        r.advance_to_combat();
        r.state_mut().players[0].mana_pool = ManaPool::from_units(
            (0..mana).map(|_| ManaUnit::new(ManaType::Colorless, ObjectId(0), false, vec![])),
        );
        let chosen = if pick_second { other } else { aura };
        let expected = mana >= 2 && accept && has_aura;
        let mut events = r
            .declare_attackers(&[
                (dog, AttackTarget::Player(P1)),
                (a, AttackTarget::Player(P1)),
                (shroud, AttackTarget::Player(PlayerId(2))),
                (forbidden, AttackTarget::Player(PlayerId(3))),
            ])
            .unwrap()
            .events;
        let mut selected = false;
        let mut saw_reflexive = false;
        for _ in 0..120 {
            let action = match &r.state().waiting_for {
                WaitingFor::Priority { .. } if r.state().stack.is_empty() => break,
                WaitingFor::Priority { .. } => {
                    if !saw_reflexive
                        && r.state().stack.iter().any(|entry| {
                            entry.ability().is_some_and(|ability| {
                                matches!(ability.effect, Effect::CopyTokenOf { .. })
                            })
                        })
                    {
                        assert_eq!(r.state().objects[&chosen].zone, Zone::Graveyard);
                        saw_reflexive = true;
                        // The specified token copies use the sacrificed object's old
                        // incarnation and the attacking population at later resolution.
                        engine::game::zones::move_to_zone(
                            r.state_mut(),
                            chosen,
                            Zone::Hand,
                            &mut events,
                        );
                        if remove_attacker {
                            engine::game::zones::move_to_zone(
                                r.state_mut(),
                                a,
                                Zone::Exile,
                                &mut events,
                            );
                        }
                    }
                    GameAction::PassPriority
                }
                WaitingFor::OptionalEffectChoice { player: P0, .. } => {
                    GameAction::DecideOptionalEffect { accept }
                }
                WaitingFor::EffectZoneChoice { cards, count, .. } => {
                    assert!(expected);
                    assert_eq!(*count, 1);
                    assert!(cards.contains(&aura) && cards.contains(&other));
                    selected = true;
                    GameAction::SelectCards {
                        cards: vec![chosen],
                    }
                }
                WaitingFor::OrderTriggers { triggers, .. } => GameAction::OrderTriggers {
                    order: (0..triggers.len()).collect(),
                },
                x => panic!("unexpected {x:?}"),
            };
            events.extend(r.act(action).expect("legal response").events);
        }
        assert_eq!(selected, expected);
        assert_eq!(
            saw_reflexive, expected,
            "must put distinct trigger on stack"
        );
        assert!(r.state().stack.is_empty());
        assert_eq!(
            r.state().players[0].mana_pool.total() as usize,
            mana - if expected { 2 } else { 0 },
            "cost case {mana} {accept} {has_aura} {pick_second} {remove_attacker}"
        );
        let token_ids: Vec<_> = events
            .iter()
            .filter_map(|event| match event {
                GameEvent::TokenCreated { object_id, .. } => Some(*object_id),
                _ => None,
            })
            .collect();
        assert_eq!(token_ids.len(),if expected{if remove_attacker{1}else{2}}else{0},"case {mana} {accept} {has_aura} {pick_second} {remove_attacker}; actual hosts {:?}; dog {dog:?}, ordinary {a:?}, shroud {shroud:?}, forbidden {forbidden:?}",token_ids.iter().map(|id|r.state().objects.get(id).map(|o|o.attached_to)).collect::<Vec<_>>());
        let mut attached = Vec::new();
        for id in token_ids {
            let token = &r.state().objects[&id];
            assert_eq!(token.zone, Zone::Battlefield);
            assert!(token.is_token);
            assert_eq!(token.name, if pick_second { "Aura B" } else { "Aura A" });
            if let Some(AttachTarget::Object(host)) = token.attached_to {
                attached.push(host);
            } else {
                panic!("Aura token enters attached");
            }
        }
        if expected {
            assert!(attached.contains(&shroud));
            assert_eq!(attached.contains(&a), !remove_attacker);
            assert!(
                !attached.contains(&dog)
                    && !attached.contains(&forbidden)
                    && !attached.contains(&non)
                    && !attached.contains(&opp)
            );
            let sh = &r.state().objects[&shroud];
            if pick_second {
                assert!(sh.has_keyword(&Keyword::Vigilance));
                assert_eq!(sh.toughness(Reader::Outside), Some(5));
            } else {
                assert_eq!(sh.power(Reader::Outside), Some(4));
            }
        }
    }
}
