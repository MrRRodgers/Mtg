use engine::game::scenario::{GameRunner, GameScenario, P0};
use engine::types::identifiers::ObjectId;
use engine::types::keywords::Keyword;
use engine::types::mana::{ManaCost, ManaType, ManaUnit};
use engine::types::phase::Phase;

const ORACLE: &str = "When this enchantment enters, create two Treasure tokens.\nThe first spell you cast each turn that mana from a Treasure was spent to cast has cascade.";
const TREASURE: &str = "{T}, Sacrifice this artifact: Add one mana of any color.";

fn cast(r: &mut GameRunner, spell: ObjectId, source: ObjectId, expected: bool) {
    r.state_mut().add_mana_to_pool(
        P0,
        ManaUnit::new(ManaType::Colorless, source, false, vec![]),
    );
    // The real cast and mana spend authority—not a fabricated SpellCastRecord.
    r.cast(spell).commit();
    assert_eq!(
        r.state().objects[&spell]
            .cast_spell_keywords
            .contains(&Keyword::Cascade),
        expected,
        "actual spell keyword at cast"
    );
    r.advance_until_stack_empty();
}

#[test]
fn rain_of_riches_actual_payment_only_grants_first_qualifying_spell_cascade() {
    let mut s = GameScenario::new();
    s.at_phase(Phase::PreCombatMain);
    s.add_enchantment_from_oracle(P0, "Rain of Riches", ORACLE);
    let land = s.add_land(P0, "Forest").id();
    // Tap the ordinary source after building so the only mana available is the
    // exact one placed into the pool for this test.
    let treasure = s
        .add_artifact_from_oracle(P0, "Treasure", TREASURE)
        .with_subtypes(vec!["Treasure"])
        .id();
    let a = s
        .add_spell_to_hand_from_oracle(P0, "First Test Spell", false, "You gain 1 life.")
        .with_mana_cost(ManaCost::generic(1))
        .id();
    let b = s
        .add_spell_to_hand_from_oracle(P0, "Second Test Spell", false, "You gain 1 life.")
        .with_mana_cost(ManaCost::generic(1))
        .id();
    let c = s
        .add_spell_to_hand_from_oracle(P0, "Third Test Spell", false, "You gain 1 life.")
        .with_mana_cost(ManaCost::generic(1))
        .id();
    for _ in 0..5 {
        s.add_land_to_library_top(P0, "Forest");
    }
    let mut r = s.build();
    r.state_mut().objects.get_mut(&land).unwrap().tapped = true;
    r.state_mut().objects.get_mut(&treasure).unwrap().tapped = true;
    cast(&mut r, a, land, false);
    cast(&mut r, b, treasure, true);
    cast(&mut r, c, treasure, false);
}
