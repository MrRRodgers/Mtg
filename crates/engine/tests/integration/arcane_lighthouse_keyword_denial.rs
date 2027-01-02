//! Arcane Lighthouse, CR 113.11, 611.2c, 613.1f, 702.11e and the
//! November 7, 2014 rulings. Resolves real activated/cast abilities.
use engine::game::keywords::object_has_effective_keyword_kind;
use engine::game::object_reads::Reader;
use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::actions::GameAction;
use engine::types::game_state::GameState;
use engine::types::identifiers::ObjectId;
use engine::types::keywords::{HexproofFilter, Keyword, KeywordKind};
use engine::types::mana::{ManaColor, ManaCost, ManaType, ManaUnit};
use engine::types::phase::Phase;
use engine::types::player::PlayerId;

const LIGHTHOUSE: &str = "{T}: Add {C}.\n{1}, {T}: Until end of turn, creatures your opponents control lose hexproof and shroud and can't have hexproof or shroud.";

fn has(state: &GameState, id: ObjectId, kind: KeywordKind) -> bool {
    object_has_effective_keyword_kind(state, id, kind)
}

#[test]
fn arcane_lighthouse_removes_and_denies_opponents_existing_creatures_only() {
    let p2 = PlayerId(2);
    let p3 = PlayerId(3);
    let mut scenario = GameScenario::new_n_player(4, 42);
    scenario.at_phase(Phase::PostCombatMain);
    let lighthouse = scenario
        .add_land_from_oracle(P0, "Arcane Lighthouse", LIGHTHOUSE)
        .id();
    let ally = scenario
        .add_creature(P0, "Ally", 2, 2)
        .with_keyword(Keyword::Hexproof)
        .with_keyword(Keyword::Shroud)
        .id();
    let enemy = scenario.add_creature(P1, "Enemy", 2, 2).id();
    let qualified = scenario
        .add_creature(p2, "Qualified", 2, 2)
        .with_keyword(Keyword::HexproofFrom(HexproofFilter::Color(ManaColor::Red)))
        .id();
    let veiled = scenario
        .add_creature(p3, "Veiled", 2, 2)
        .with_keyword(Keyword::Shroud)
        .id();
    scenario.add_enchantment_from_oracle(P1, "Anthem", "Creatures you control have hexproof.");
    let enemy_artifact = scenario
        .add_artifact_from_oracle(P1, "Unrelated", "")
        .with_keyword(Keyword::Shroud)
        .id();
    let late = scenario
        .add_creature_to_hand_from_oracle(P1, "Late creature", 2, 2, "Flash")
        .with_mana_cost(ManaCost::zero())
        .id();
    // An intentionally synthetic grant with duration beyond this turn. The
    // mixed +1/+1 must work, but the attempted shroud grant is never created.
    let grant = scenario
        .add_spell_to_hand_from_oracle(
            P0,
            "Later grant",
            true,
            "Target creature gets +1/+1 and gains shroud until the end of your next turn.",
        )
        .with_mana_cost(ManaCost::zero())
        .id();
    scenario.with_mana_pool(
        P0,
        vec![ManaUnit::new(
            ManaType::Colorless,
            ObjectId(0),
            false,
            vec![],
        )],
    );
    let mut runner = scenario.build();
    assert!(has(runner.state(), enemy, KeywordKind::Hexproof));
    assert!(has(runner.state(), qualified, KeywordKind::Hexproof));
    assert!(has(runner.state(), veiled, KeywordKind::Shroud));

    runner.activate(lighthouse, 1).resolve();
    let state = runner.state();
    assert!(state.objects[&lighthouse].tapped);
    for id in [enemy, qualified, veiled] {
        assert!(!has(state, id, KeywordKind::Hexproof));
        assert!(!has(state, id, KeywordKind::Shroud));
    }
    assert!(has(state, ally, KeywordKind::Hexproof));
    assert!(has(state, ally, KeywordKind::Shroud));
    assert!(has(state, enemy_artifact, KeywordKind::Shroud));

    runner.cast(grant).target_object(enemy).resolve();
    assert!(!has(runner.state(), enemy, KeywordKind::Shroud));
    assert_eq!(
        runner.state().objects[&enemy].power(Reader::Outside),
        Some(3)
    );

    // The creature enters after the resolution; it receives the anthem's
    // hexproof normally, not the earlier Lighthouse effect.
    runner.act(GameAction::PassPriority).unwrap();
    runner.cast(late).resolve();
    assert!(has(runner.state(), late, KeywordKind::Hexproof));

    runner.advance_to_upkeep();
    assert_eq!(runner.state().phase, Phase::Upkeep);
    assert!(has(runner.state(), enemy, KeywordKind::Hexproof));
    assert!(has(runner.state(), qualified, KeywordKind::Hexproof));
    assert!(has(runner.state(), veiled, KeywordKind::Shroud));
    assert!(
        !has(runner.state(), enemy, KeywordKind::Shroud),
        "a resolution-created grant denied earlier cannot reappear after cleanup"
    );
    assert_eq!(
        runner.state().objects[&enemy].power(Reader::Outside),
        Some(3)
    );
}
