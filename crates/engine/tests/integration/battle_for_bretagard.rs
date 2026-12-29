use engine::ai_support::validated_candidate_actions_for_semantic_owner;
use engine::game::engine::apply;
use engine::game::object_reads::Reader;
use engine::game::scenario::{GameRunner, GameScenario, P0, P1};
use engine::types::ability::{Effect, TargetFilter};
use engine::types::actions::GameAction;
use engine::types::counter::CounterType;
use engine::types::format::FormatConfig;
use engine::types::game_state::{CastPaymentMode, WaitingFor};
use engine::types::identifiers::ObjectId;
use engine::types::mana::{ManaCost, ManaCostShard, ManaType, ManaUnit};
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
use engine::types::zones::Zone;

const NAME: &str = "Battle for Bretagard";
const ORACLE: &str = "(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\nI — Create a 1/1 white Human Warrior creature token.\nII — Create a 1/1 green Elf Warrior creature token.\nIII — Choose any number of artifact tokens and/or creature tokens you control with different names. For each of them, create a token that's a copy of it.";

#[test]
fn bretagard_full_oracle() {
    let parsed = engine::parser::oracle::parse_oracle_text(
        ORACLE,
        NAME,
        &[],
        &["Enchantment".to_string()],
        &["Saga".to_string()],
    );
    assert!(
        parsed.parse_warnings.is_empty(),
        "{:?}",
        parsed.parse_warnings
    );
    let changed = ORACLE.replace("different names", "different mana values");
    let other = engine::parser::oracle::parse_oracle_text(
        &changed,
        NAME,
        &[],
        &["Enchantment".to_string()],
        &["Saga".to_string()],
    );
    assert!(
        !other.parse_warnings.is_empty(),
        "unrecognized alternate qualifier must not be falsely marked covered"
    );
    assert_eq!(parsed.triggers.len(), 3);
    let chapter = parsed
        .triggers
        .iter()
        .filter_map(|t| t.execute.as_deref())
        .find(|a| {
            matches!(
                a.effect.as_ref(),
                Effect::ChooseFromZone {
                    count: u32::MAX,
                    zone: Zone::Battlefield,
                    up_to: true,
                    ..
                }
            )
        })
        .expect("third chapter is a real resolution choice");
    assert!(matches!(
        chapter.sub_ability.as_ref().unwrap().effect.as_ref(),
        Effect::CopyTokenOf {
            target: TargetFilter::TrackedSetFiltered { .. },
            ..
        }
    ));
}

fn token_ids(r: &GameRunner, name: &str) -> Vec<ObjectId> {
    r.state()
        .battlefield
        .iter()
        .copied()
        .filter(|id| {
            let o = &r.state().objects[id];
            o.controller == P0 && o.is_token && o.name == name
        })
        .collect()
}

fn pass(r: &mut GameRunner) {
    match r.state().waiting_for {
        WaitingFor::Priority { .. } => {
            r.act(GameAction::PassPriority).unwrap();
        }
        WaitingFor::DeclareAttackers { .. } => {
            r.declare_attackers(&[]).unwrap();
        }
        WaitingFor::DeclareBlockers { .. } => {
            r.declare_blockers(&[]).unwrap();
        }
        ref other => panic!("unexpected prompt {other:?}"),
    }
}

fn until(r: &mut GameRunner, ready: impl Fn(&GameRunner) -> bool) {
    for _ in 0..1000 {
        if ready(r) {
            return;
        }
        pass(r);
    }
    panic!(
        "did not reach expected boundary: {:?}",
        r.state().waiting_for
    );
}

fn game(n: usize) {
    let mut s = GameScenario::new_with_format(FormatConfig::commander(), 4, 42);
    s.at_phase(Phase::PreCombatMain);
    let saga = s
        .add_enchantment_to_hand_from_oracle(P0, NAME, "")
        .with_subtypes(vec!["Saga"])
        .with_mana_cost(ManaCost::Cost {
            generic: 1,
            shards: vec![ManaCostShard::Green, ManaCostShard::White],
        })
        .from_oracle_text(ORACLE)
        .id();
    for p in 0..4 {
        for _ in 0..6 {
            s.add_land_to_library_top(PlayerId(p), "Library land");
        }
    }
    let dual = s
        .add_creature(P0, "Golem", 2, 3)
        .as_artifact_creature()
        .with_subtypes(vec!["Golem"])
        .from_oracle_text("Flying")
        .id();
    let artifact = s
        .add_creature(P0, "Treasure", 0, 0)
        .as_artifact()
        .from_oracle_text("{T}, Sacrifice this artifact: Add one mana of any color.")
        .id();
    let duplicate = s.add_creature(P0, "Golem", 4, 4).id();
    let nontoken = s.add_creature(P0, "Not a token", 2, 2).id();
    let foe = s.add_creature(P1, "Opponent token", 2, 2).id();
    let enchantment = s
        .add_creature(P0, "Enchantment token", 0, 0)
        .as_enchantment()
        .id();
    let mut r = s.build();
    for id in [dual, artifact, duplicate, foe, enchantment] {
        r.state_mut().objects.get_mut(&id).unwrap().is_token = true;
    }
    for color in [ManaType::Green, ManaType::White, ManaType::Green] {
        r.state_mut()
            .add_mana_to_pool(P0, ManaUnit::new(color, ObjectId(0), false, vec![]));
    }
    r.cast(saga).payment_mode(CastPaymentMode::Auto).commit();
    until(&mut r, |r| !token_ids(r, "Human Warrior").is_empty());
    assert_eq!(token_ids(&r, "Human Warrior").len(), 1);
    assert!(token_ids(&r, "Elf Warrior").is_empty());
    until(&mut r, |r| !token_ids(r, "Elf Warrior").is_empty());
    assert_eq!(token_ids(&r, "Elf Warrior").len(), 1);
    until(&mut r, |r| {
        matches!(
            r.state().waiting_for,
            WaitingFor::ChooseFromZoneChoice { .. }
        )
    });
    let human = token_ids(&r, "Human Warrior")[0];
    let elf = token_ids(&r, "Elf Warrior")[0];
    let WaitingFor::ChooseFromZoneChoice {
        player,
        cards,
        up_to,
        ..
    } = r.state().waiting_for.clone()
    else {
        unreachable!()
    };
    assert_eq!(player, P0);
    assert!(up_to);
    for id in [human, elf, dual, artifact, duplicate] {
        assert!(cards.contains(&id), "{id:?} missing from {cards:?}");
    }
    assert_eq!(cards.len(), 5);
    for id in [nontoken, foe, enchantment] {
        assert!(!cards.contains(&id));
    }
    for cards in [
        vec![dual, duplicate],
        vec![dual, dual],
        vec![foe],
        vec![nontoken],
        vec![enchantment],
    ] {
        assert!(apply(
            &mut r.state().clone(),
            P0,
            GameAction::SelectCards { cards }
        )
        .is_err());
    }
    let legal = validated_candidate_actions_for_semantic_owner(r.state(), P0);
    let sets: Vec<_> = legal
        .iter()
        .filter_map(|a| match &a.action {
            GameAction::SelectCards { cards } => Some(cards),
            _ => None,
        })
        .collect();
    assert!(sets.iter().any(|s| s.is_empty()));
    assert!(sets.iter().any(|s| s.len() == 1));
    assert!(sets.iter().any(|s| s.len() >= 2));
    assert!(sets
        .iter()
        .all(|s| !(s.contains(&dual) && s.contains(&duplicate))));
    // CR 707.2: tapping and a counter are not copiable values.
    let obj = r.state_mut().objects.get_mut(&dual).unwrap();
    obj.tapped = true;
    obj.counters_mut(Reader::Outside)
        .insert(CounterType::Plus1Plus1, 1);
    let selected = match n {
        0 => vec![],
        1 => vec![dual],
        4 => vec![dual, artifact, human, elf],
        _ => unreachable!(),
    };
    let original_ids = r.state().battlefield.clone();
    r.act(GameAction::SelectCards {
        cards: selected.clone(),
    })
    .unwrap();
    until(&mut r, |r| r.state().objects[&saga].zone == Zone::Graveyard);
    let copies: Vec<_> = r
        .state()
        .battlefield
        .iter()
        .filter(|id| !original_ids.contains(id))
        .map(|id| &r.state().objects[id])
        .collect();
    assert_eq!(copies.len(), n);
    for copy in copies {
        assert!(copy.is_token);
        assert_eq!(copy.owner, P0);
        assert_eq!(copy.controller, P0);
        let orig = selected
            .iter()
            .find_map(|id| {
                let o = &r.state().objects[id];
                (o.name == copy.name).then_some(o)
            })
            .expect("only selected objects copied");
        assert_eq!(copy.card_types, orig.card_types);
        assert_eq!(
            copy.copiable_base_power(Reader::Outside),
            orig.copiable_base_power(Reader::Outside)
        );
        assert_eq!(
            copy.copiable_base_toughness(Reader::Outside),
            orig.copiable_base_toughness(Reader::Outside)
        );
        assert_eq!(copy.effective_colors(), orig.effective_colors());
        assert_eq!(
            copy.has_keyword_kind(engine::types::keywords::KeywordKind::Flying),
            orig.has_keyword_kind(engine::types::keywords::KeywordKind::Flying)
        );
        assert!(!copy.tapped);
        assert!(copy.counters(Reader::Outside).is_empty());
    }
}

#[test]
fn bretagard_four_player_zero_one_and_multiple() {
    for n in [0, 1, 4] {
        game(n);
    }
}
