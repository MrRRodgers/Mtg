//! CR 608.2c — the "<noun> <participle> this way" anaphor must aggregate over the
//! chain tracked set the preceding effect published, not resolve to 0.
//!
//! Follow-up to #57 / PR #5721 (task #78). `QuantityRef::TrackedSetAggregate`
//! and its live resolver both already existed, but the parser's anaphor list
//! recognized only the EXILE forms ("those exiled cards", "the card exiled this
//! way"). Every other participle — discarded, sacrificed, milled — fell through
//! to the `where_x_binding` / effect-level honest red, so the surrounding clause
//! was dropped entirely:
//!
//!   Ill-Timed Explosion    "the greatest mana value among cards discarded this way"
//!   Sword of the Ages      "the total power of the creatures sacrificed this way"
//!   Reign of the Pit       (same expression)
//!   Fateful Tempest        "the total mana value of cards milled this way"
//!   Shadowgrange Archfiend "the greatest power among creatures sacrificed this way"
//!
//! These are RUNTIME witnesses, not AST-shape assertions: each parses the card's
//! real Oracle clause through the production parser and hands the resulting
//! `QuantityExpr` to the live resolver (`game::quantity::resolve_quantity`)
//! against a state whose chain tracked set is actually populated. Before the
//! bind the clause never reached a `TrackedSetAggregate` at all, so the resolver
//! saw a raw-text `QuantityRef::Variable` and returned 0 — which is exactly what
//! each assertion discriminates against.
//!
//! Targeted goad now publishes successful operations, allowing Havoc Eater's
//! printed total-power consumer to bind to its own resolving ability.
//!
//! Oracle text below is read from the card export, not from memory.

use engine::game::quantity::resolve_quantity;
use engine::game::scenario::{GameScenario, P0};
use engine::parser::parse_oracle_text;
use engine::types::ability::{Effect, QuantityExpr};
use engine::types::identifiers::TrackedSetId;
use engine::types::mana::ManaCost;
use engine::types::phase::Phase;

/// Pull the single quantity a parsed one-clause ability carries.
///
/// Deliberately matches only the effects these witnesses use, so a parse that
/// silently lowers to something else (an `Unimplemented` gap, say) fails loudly
/// here instead of being skipped.
fn only_quantity(oracle: &str) -> QuantityExpr {
    let parsed = parse_oracle_text(oracle, "~", &[], &["Creature".to_string()], &[]);
    let def = parsed
        .abilities
        .first()
        .unwrap_or_else(|| panic!("no ability parsed from {oracle:?}"));
    match &*def.effect {
        Effect::GainLife { amount, .. }
        | Effect::LoseLife { amount, .. }
        | Effect::DealDamage { amount, .. } => amount.clone(),
        other => panic!("unexpected effect for {oracle:?}: {other:?}"),
    }
}

/// CR 608.2c: "the total power of the creatures sacrificed this way"
/// (Sword of the Ages, Reign of the Pit).
///
/// `Sum` over the chain-published set. Two creatures with power 3 and 4 were
/// sacrificed, so X is 7 — not 0.
#[test]
fn this_way_sacrificed_aggregates_total_power_not_zero() {
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let source = scenario.add_creature(P0, "Sword of the Ages", 1, 1).id();
    let a = scenario.add_creature(P0, "Grizzly Bears", 3, 3).id();
    let b = scenario.add_creature(P0, "Hill Giant", 4, 4).id();
    let mut runner = scenario.build();

    // The preceding chain effect ("Sacrifice this artifact and any number of
    // creatures you control") publishes the sacrificed members as the chain set.
    runner
        .state_mut()
        .tracked_object_sets
        .insert(TrackedSetId(1), vec![a, b]);

    let expr = only_quantity(
        "~ deals X damage to any target, where X is the total power of the creatures sacrificed this way.",
    );
    let resolved = resolve_quantity(runner.state(), &expr, P0, source);

    assert_eq!(
        resolved, 7,
        "X must sum the power of the creatures actually sacrificed this way (3 + 4). \
         Before the bind the clause never reached a TrackedSetAggregate and the \
         raw-text QuantityRef::Variable resolved to 0 — a silent no-op that still \
         read as supported. Got {resolved} from {expr:?}"
    );
}

/// CR 608.2c + CR 202.3: "the greatest mana value among cards discarded this way"
/// (Ill-Timed Explosion).
///
/// `Max` over the same chain set, on the ManaValue property. The discarded cards
/// have mana value 2 and 5, so X is 5.
#[test]
fn this_way_discarded_aggregates_greatest_mana_value_not_zero() {
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let source = scenario.add_creature(P0, "Ill-Timed Explosion", 1, 1).id();
    // The mana values must be established explicitly: `add_creature` leaves the
    // mana cost empty, and `ObjectProperty::ManaValue` reads
    // `GameObject::effective_mana_value()` off that cost. Without this the
    // aggregate would read 0 for every member and the assertion below would
    // pass for the WRONG reason (0 == 0) — a vacuous witness.
    let cheap = scenario
        .add_creature(P0, "Grizzly Bears", 2, 2)
        .with_mana_cost(ManaCost::generic(2))
        .id();
    let pricey = scenario
        .add_creature(P0, "Serra Angel", 4, 4)
        .with_mana_cost(ManaCost::generic(5))
        .id();
    let mut runner = scenario.build();

    runner
        .state_mut()
        .tracked_object_sets
        .insert(TrackedSetId(1), vec![cheap, pricey]);

    let expr = only_quantity(
        "~ deals X damage to any target, where X is the greatest mana value among cards discarded this way.",
    );
    let resolved = resolve_quantity(runner.state(), &expr, P0, source);

    assert_eq!(
        resolved, 5,
        "X must be the GREATEST mana value among the cards actually discarded this \
         way (max of 2 and 5), not 0. Got {resolved} from {expr:?}"
    );
}

/// CR 608.2c: the SINGULAR "this way" referent — "the power of the creature
/// exiled this way" (Astarion's Thirst) / "the mana value of the permanent
/// exiled this way" (Ruinous Intrusion).
///
/// No aggregate adjective is printed, so this cannot ride the extremum/total
/// prefix. It reads the same chain set; `Sum` over a one-member set is that
/// member's value.
#[test]
fn this_way_singular_referent_reads_the_one_member_not_zero() {
    let mut scenario = GameScenario::new();
    scenario.at_phase(Phase::PreCombatMain);
    let source = scenario.add_creature(P0, "Astarion's Thirst", 1, 1).id();
    let exiled = scenario.add_creature(P0, "Hill Giant", 6, 4).id();
    let mut runner = scenario.build();

    runner
        .state_mut()
        .tracked_object_sets
        .insert(TrackedSetId(1), vec![exiled]);

    let expr =
        only_quantity("You gain X life, where X is the power of the creature exiled this way.");
    let resolved = resolve_quantity(runner.state(), &expr, P0, source);

    assert_eq!(
        resolved, 6,
        "X must read the power of the single creature exiled this way (6), not 0. \
         Got {resolved} from {expr:?}"
    );
}

/// Actual printed Havoc Eater, four seats, up to one target per opponent,
/// including a creature already goaded by the same player (CR 701.15d).
#[test]
fn havoc_eater_counts_only_creatures_successfully_goaded_this_way() {
    use engine::game::object_reads::Reader;
    use engine::types::counter::CounterType;
    use engine::types::identifiers::ObjectId;
    use engine::types::mana::{ManaType, ManaUnit};
    use engine::types::PlayerId;

    let p1 = PlayerId(1);
    let p2 = PlayerId(2);
    let p3 = PlayerId(3);
    for choose in [true, false] {
        let mut scenario = GameScenario::new_n_player(4, 42);
        scenario.at_phase(Phase::PreCombatMain);
        scenario.with_mana_pool(
            P0,
            (0..7)
                .map(|_| ManaUnit::new(ManaType::Red, ObjectId(0), false, vec![]))
                .collect(),
        );
        let a = scenario.add_creature(p1, "A", 3, 4).id();
        let b = scenario.add_creature(p2, "B", 5, 6).id();
        let prior = scenario.add_creature(p3, "Prior", 19, 20).id();
        let decoy = scenario.add_creature(p1, "Decoy", 20, 20).id();
        let own = scenario.add_creature(P0, "Own", 99, 99).id();
        let havoc = scenario.add_creature_to_hand_from_oracle(
            P0, "Havoc Eater", 3, 3,
            "Flying\nWhen this creature enters, for each opponent, goad up to one target creature that opponent controls. Put X +1/+1 counters on this creature, where X is the total power of creatures goaded this way.",
        ).id();
        let mut runner = scenario.build();
        runner
            .state_mut()
            .objects
            .get_mut(&prior)
            .unwrap()
            .goaded_by
            .insert(P0);
        let targets = if choose { vec![a, b, prior] } else { vec![] };
        runner
            .cast(havoc)
            .target_players(&[p1, p2, p3])
            .target_objects(&targets)
            .resolve();
        assert_eq!(runner.state().objects[&a].goaded_by.contains(&P0), choose);
        assert_eq!(runner.state().objects[&b].goaded_by.contains(&P0), choose);
        assert!(runner.state().objects[&prior].goaded_by.contains(&P0));
        assert!(!runner.state().objects[&decoy].goaded_by.contains(&P0));
        assert!(!runner.state().objects[&own].goaded_by.contains(&P0));
        assert_eq!(
            runner.state().objects[&havoc]
                .counters(Reader::Outside)
                .get(&CounterType::Plus1Plus1)
                .copied()
                .unwrap_or_default(),
            if choose { 8 } else { 0 }
        );
    }
}
