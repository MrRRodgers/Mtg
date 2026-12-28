//! Regression tests for Feral Ghoul (Fallout / PIP):
//! "When this creature dies, each opponent gets a number of rad counters equal
//! to its power."
//!
//! CR 728.1 is the AUTHORIZING rule for rad counters: "Rad counters are a kind
//! of counter a player can have (see rule 122, 'Counters')." CR 122.1: a
//! counter is a marker placed on an object *or player*. CR 122.1i points from
//! the counter chapter into rule 728.
//!
//! CR 608.2h is the AUTHORIZING rule for the value read: an effect needing
//! information from a specific object "uses the current information of that
//! object if it's in the public zone it was expected to be in; if it's no
//! longer in that zone … the effect uses the object's last known information."
//! CR 113.7a says the same for a source that has left its expected zone. That
//! matters because CR 122.2 makes the +1/+1 counter cease to exist the moment
//! Feral Ghoul changes zones — so the LKI rung, not a live read, is what must
//! supply the buffed power.
//!
//! CR 608.2c: the controller follows the instructions in the order written.
//! The engine's `player_scope: Some(PlayerFilter::Opponent)` carries "each
//! opponent" on the trigger's `execute`; the runtime driver fans out to each
//! scoped player while the effect's own `target` stays
//! `TargetFilter::Controller`.
//!
//! Revert baseline: before the parser fix, the dies trigger's body lowered to
//! `Effect::Unimplemented { name: "get", description: "get a number of rad
//! counters equal to its power" }` — the trigger fired and did nothing, so
//! every opponent ended on 0 rad counters.

use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::phase::Phase;
use engine::types::player::{PlayerCounterKind, PlayerId};

/// Verbatim Oracle text (Scryfall + MTGJSON agree byte for byte). A paraphrase
/// can take a different parser branch, so this must stay exact.
const FERAL_GHOUL_ORACLE: &str = "Menace\n\
Whenever another creature you control dies, put a +1/+1 counter on this creature.\n\
When this creature dies, each opponent gets a number of rad counters equal to its power.";

/// CR 608.2h + CR 113.7a + CR 122.2: a 3/3 Feral Ghoul (2/2 base plus a +1/+1
/// counter) dies, and the opponent gets **3** rad counters — the buffed power
/// read from last known information, not the printed 2 and not 0.
///
/// Revert-failing: without the postfix count arm the trigger body lowers to
/// `Effect::Unimplemented` and P1 ends on 0.
#[test]
fn feral_ghoul_dies_gives_opponent_rad_counters_equal_to_its_power() {
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);

    // A 2/2 with one +1/+1 counter = a 3/3. The counter is placed directly
    // rather than by triggering line 2: a second creature dying in the same
    // combat would put that trigger on the stack *after* Feral Ghoul is already
    // in the graveyard, so the counter would rules-correctly never land.
    let ghoul = scenario
        .add_creature_from_oracle(P0, "Feral Ghoul", 2, 2, FERAL_GHOUL_ORACLE)
        .with_plus_counters(1)
        .id();
    let bolt = scenario.add_bolt_to_hand(P0);

    let mut runner = scenario.build();

    // Vacuity guard: the assertion below is meaningless if P1 already had rads.
    assert_eq!(
        runner.state().players[P1.0 as usize].player_counter(&PlayerCounterKind::Rad),
        0,
        "precondition: P1 starts with no rad counters"
    );

    runner.cast(bolt).target_objects(&[ghoul]).resolve();
    runner.advance_until_stack_empty();

    assert_eq!(
        runner.state().players[P1.0 as usize].player_counter(&PlayerCounterKind::Rad),
        3,
        "CR 608.2h + CR 113.7a: Feral Ghoul died as a 3/3, so each opponent gets \
         3 rad counters read from its last known information (CR 122.2 — the \
         +1/+1 counter ceases to exist on the zone change, so a live read would \
         be wrong). A regression to the pre-fix parse lowers the trigger to \
         Effect::Unimplemented and leaves P1 on 0."
    );
}

/// The count **scales** with power — it is not a constant. A 5/5 Feral Ghoul
/// gives 5. Together with the test above (which expects 3) this pins the count
/// against both a `Fixed` regression and a base-power (2) read.
#[test]
fn feral_ghoul_rad_count_tracks_its_power_not_a_constant() {
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);

    // 2/2 + three +1/+1 counters = 5/5, carrying 2 damage already; the 3-damage
    // bolt brings marked damage to 5 >= toughness 5, lethal under SBA.
    let ghoul = scenario
        .add_creature_from_oracle(P0, "Feral Ghoul", 2, 2, FERAL_GHOUL_ORACLE)
        .with_plus_counters(3)
        .with_damage_marked(2)
        .id();
    let bolt = scenario.add_bolt_to_hand(P0);

    let mut runner = scenario.build();
    runner.cast(bolt).target_objects(&[ghoul]).resolve();
    runner.advance_until_stack_empty();

    assert_eq!(
        runner.state().players[P1.0 as usize].player_counter(&PlayerCounterKind::Rad),
        5,
        "CR 608.2h: the rad count equals the dying creature's power (5), proving \
         the count is the LKI power and not a constant"
    );
}

/// "Each opponent" fans out to EVERY opponent, and the controller gets none.
///
/// This is the first exercise anywhere in the corpus of `player_scope` fan-out
/// combined with a non-`Fixed`, `ObjectScope::Source`-scoped count: the two
/// existing "each opponent gets a <kind> counter" cards (Prologue to Phyresis,
/// Vraska's Fall) are both `Fixed{1}`. The count is re-resolved once per
/// fan-out iteration with the acting controller rebound, so this test is what
/// establishes that the rebind does not perturb the source-scoped LKI read.
///
/// The triple assertion discriminates the three real regression signatures:
///   (a) `player_scope` lost        -> 3 / 0 / 0 (counters go to the controller)
///   (b) `target` rewritten to an opponent-class filter -> 0 / 0 / 0 (no targets,
///       so the resolver no-ops)
///   (c) source LKI read perturbed by the rebind -> P1/P2 read 0 or the base 2
#[test]
fn feral_ghoul_dies_gives_every_opponent_rad_counters() {
    const P2: PlayerId = PlayerId(2);

    let mut scenario = GameScenario::new_n_player(3, 42);
    scenario.at_phase(Phase::PreCombatMain);

    let ghoul = scenario
        .add_creature_from_oracle(P0, "Feral Ghoul", 2, 2, FERAL_GHOUL_ORACLE)
        .with_plus_counters(1)
        .id();
    let bolt = scenario.add_bolt_to_hand(P0);

    let mut runner = scenario.build();

    for p in [P0, P1, P2] {
        assert_eq!(
            runner.state().players[p.0 as usize].player_counter(&PlayerCounterKind::Rad),
            0,
            "precondition: every player starts with no rad counters"
        );
    }

    runner.cast(bolt).target_objects(&[ghoul]).resolve();
    runner.advance_until_stack_empty();

    assert_eq!(
        runner.state().players[P1.0 as usize].player_counter(&PlayerCounterKind::Rad),
        3,
        "the first opponent gets 3 rad counters"
    );
    assert_eq!(
        runner.state().players[P2.0 as usize].player_counter(&PlayerCounterKind::Rad),
        3,
        "EVERY opponent gets 3 rad counters — the fan-out must reach \
         the second opponent with the same source LKI value"
    );
    assert_eq!(
        runner.state().players[P0.0 as usize].player_counter(&PlayerCounterKind::Rad),
        0,
        "CR 806.1 + CR 102.4 + CR 102.3: in a Free-for-All multiplayer game the \
         players compete as individuals, so it is not a game between teams and \
         CR 102.4 makes \"your team\" mean the same thing as \"you\"; CR 102.3 then \
         makes a player's opponents every player not on that team, i.e. every \
         OTHER player. P1 and P2 are therefore P0's opponents, and P0 is not \
         its own opponent and gets nothing. A lost player_scope would give the \
         controller 3 and the opponents 0."
    );
}

const NUCLEAR_FALLOUT: &str =
    "Each creature gets twice -X/-X until end of turn. Each player gets X rad counters.";

#[test]
fn nuclear_fallout_actual_four_seat_signed_x_cast() {
    use engine::game::object_reads::Reader;
    use engine::types::format::FormatConfig;
    use engine::types::identifiers::ObjectId;
    use engine::types::mana::{ManaCost, ManaCostShard, ManaType, ManaUnit};
    use engine::types::zones::Zone;

    for x in 0u32..=3 {
        let mut scenario = GameScenario::new_with_format(FormatConfig::commander(), 4, 42);
        scenario.at_phase(Phase::PreCombatMain);
        let mut creatures = Vec::new();
        for player in [P0, P1, PlayerId(2), PlayerId(3)] {
            for toughness in [1, 2, 3, 4, 5, 6, 7] {
                let id = scenario
                    .add_creature(
                        player,
                        &format!("Seat {} T{toughness}", player.0),
                        8,
                        toughness,
                    )
                    .id();
                creatures.push((id, toughness));
            }
        }
        let spell = scenario
            .add_spell_to_hand_from_oracle(P0, "Nuclear Fallout", false, NUCLEAR_FALLOUT)
            .with_mana_cost(ManaCost::Cost {
                shards: vec![ManaCostShard::X, ManaCostShard::Black, ManaCostShard::Black],
                generic: 0,
            })
            .id();
        let mut mana =
            vec![ManaUnit::new(ManaType::Colorless, ObjectId(999), false, vec![]); x as usize];
        mana.extend(vec![
            ManaUnit::new(
                ManaType::Black,
                ObjectId(999),
                false,
                vec![]
            );
            2
        ]);
        scenario.with_mana_pool(P0, mana);
        let mut runner = scenario.build();
        runner.cast(spell).x(x).resolve();
        runner.advance_until_stack_empty();
        assert_eq!(runner.state().objects[&spell].zone, Zone::Graveyard);
        assert!(runner.state().stack.is_empty());
        let reduction = 2 * x as i32;
        for (id, old_toughness) in &creatures {
            let object = &runner.state().objects[id];
            if old_toughness <= &reduction {
                assert_eq!(
                    object.zone,
                    Zone::Graveyard,
                    "zero toughness dies at X={x}, T={old_toughness}"
                );
            } else {
                assert_eq!(
                    object.zone,
                    Zone::Battlefield,
                    "survivor at X={x}, T={old_toughness}"
                );
                assert_eq!(
                    object.power(Reader::Outside),
                    Some(8 - reduction),
                    "signed power delta at X={x}"
                );
                assert_eq!(
                    object.toughness(Reader::Outside),
                    Some(old_toughness - reduction),
                    "signed toughness delta at X={x}"
                );
            }
        }
        for player in &runner.state().players {
            assert_eq!(
                player.player_counter(&PlayerCounterKind::Rad),
                x,
                "each seat receives X not 2X"
            );
        }
    }
}

#[test]
fn nuclear_fallout_parser_signed_quantity_and_untargeted_creature_population() {
    use engine::parser::oracle::parse_oracle_text;
    use engine::types::ability::{
        Duration, Effect, PtValue, QuantityExpr, QuantityRef, TargetFilter, TypedFilter,
    };
    let parsed = parse_oracle_text(
        NUCLEAR_FALLOUT,
        "Nuclear Fallout",
        &[],
        &["Sorcery".to_string()],
        &[],
    );
    let root = &parsed.abilities[0];
    let quantity = PtValue::Quantity(QuantityExpr::Multiply {
        factor: -2,
        inner: Box::new(QuantityExpr::Ref {
            qty: QuantityRef::Variable {
                name: "X".to_string(),
            },
        }),
    });
    assert_eq!(
        root.effect.as_ref(),
        &Effect::PumpAll {
            power: quantity.clone(),
            toughness: quantity,
            target: TargetFilter::Typed(TypedFilter::creature())
        }
    );
    assert_eq!(root.duration, Some(Duration::UntilEndOfTurn));
}

const STRONG_ORACLE: &str = "Ward {2}\nEnrage — Whenever Strong is dealt damage, you get three rad counters and put three +1/+1 counters on Strong.\nYou gain life rather than lose life from radiation.";

/// CR 728.1: Strong changes only the loss from the actual inherent radiation
/// trigger for its controller; milling and rad removal still happen.
#[test]
fn strong_radiation_replacement_actual_four_seat_turn() {
    use engine::types::phase::Phase;
    use engine::types::player::{PlayerCounterKind, PlayerId};
    use engine::types::zones::Zone;
    for controller in [P0, P1] {
        let mut s = GameScenario::new_n_player(4, 42);
        s.at_phase(Phase::Upkeep);
        s.with_life(P0, 40);
        s.with_life(P1, 40);
        s.with_life(PlayerId(2), 40);
        s.with_life(PlayerId(3), 40);
        s.add_creature_from_oracle(
            controller,
            "Strong, the Brutish Thespian",
            7,
            7,
            STRONG_ORACLE,
        )
        .with_subtypes(vec!["Mutant", "Berserker"])
        .from_oracle_text_with_keywords(&["Ward"], STRONG_ORACLE);
        let a = s.add_spell_to_library_top(P0, "Nonland A", true).id();
        let land = s.add_land_to_library_top(P0, "Forest").id();
        let b = s.add_spell_to_library_top(P0, "Nonland B", false).id();
        let draw = s.add_land_to_library_top(P0, "Draw Forest").id();
        let mut r = s.build();
        r.state_mut().players[0].add_player_counters(&PlayerCounterKind::Rad, 3);
        r.advance_to_phase(Phase::PreCombatMain);
        assert_eq!(r.state().phase, Phase::PreCombatMain);
        r.advance_until_stack_empty();
        assert_eq!(r.state().objects[&draw].zone, Zone::Hand);
        for id in [a, land, b] {
            assert_eq!(r.state().objects[&id].zone, Zone::Graveyard);
        }
        assert_eq!(
            r.state().players[0].player_counter(&PlayerCounterKind::Rad),
            1
        );
        let after = if controller == P0 { 42 } else { 38 };
        assert_eq!(r.state().players[0].life, after);
        // Ordinary life loss remains loss even if Strong is still present.
        engine::game::effects::life::apply_life_loss(r.state_mut(), P0, 4, &mut vec![]).unwrap();
        assert_eq!(r.state().players[0].life, after - 4);
        for p in 1..4 {
            assert_eq!(r.state().players[p].life, 40);
        }
    }
}

/// The unchanged printed enrage still grants the actual player rad counters
/// and creature counters, and the Ward {2} keyword remains on the card.
#[test]
fn strong_enrage_and_ward_survive_radiation_replacement() {
    use engine::game::object_reads::Reader;
    use engine::types::counter::CounterType;
    use engine::types::keywords::{Keyword, WardCost};
    use engine::types::mana::ManaCost;
    use engine::types::phase::Phase;
    use engine::types::player::PlayerCounterKind;
    let mut s = GameScenario::new_n_player(4, 42);
    s.at_phase(Phase::PreCombatMain);
    let strong = s
        .add_creature_from_oracle(P0, "Strong, the Brutish Thespian", 7, 7, STRONG_ORACLE)
        .with_subtypes(vec!["Mutant", "Berserker"])
        .from_oracle_text_with_keywords(&["Ward"], STRONG_ORACLE)
        .id();
    let hit = s
        .add_spell_to_hand_from_oracle(
            P0,
            "Shock",
            true,
            "Shock deals 2 damage to target creature or player.",
        )
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let mut r = s.build();
    assert!(r.state().objects[&strong]
        .has_keyword(&Keyword::Ward(WardCost::Mana(ManaCost::generic(2)))));
    r.cast(hit).target_object(strong).resolve();
    assert_eq!(
        r.state().objects[&strong]
            .counters(Reader::Outside)
            .get(&CounterType::Plus1Plus1)
            .copied(),
        Some(3)
    );
    assert_eq!(
        r.state().players[0].player_counter(&PlayerCounterKind::Rad),
        3
    );
}
