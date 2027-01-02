use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{Effect, QuantityExpr, QuantityRef};
use phase_parser::types::counter::{parse_counter_type, CounterType};
use phase_parser::types::zones::Zone;

const NEOFORM: &str = "As an additional cost to cast this spell, sacrifice a creature.\nSearch your library for a creature card with mana value equal to 1 plus the sacrificed creature's mana value, put that card onto the battlefield with an additional +1/+1 counter on it, then shuffle.";
const PICARD: &str = "Other creatures you control get +1/+1.\nWhenever you cast a creature or Spacecraft spell, create a 1/1 red Officer creature token.\nTap seven untapped Officers you control: Search your library for a Spacecraft card, put it onto the battlefield with seven charge counters on it, then shuffle.";
const VISION: &str = "Search your library and/or graveyard for an artifact creature card with mana value X or less and put it onto the battlefield with X additional +1/+1 counters on it. If X is 4 or greater, it gains haste until end of turn. If you search your library this way, shuffle.";

fn counters(name: &str, text: &str, card_type: &str) -> Vec<(CounterType, QuantityExpr)> {
    let parsed = parse_oracle_text(text, name, &[], &[card_type.into()], &[]);
    let deliveries: Vec<_> = parsed
        .abilities
        .iter()
        .flat_map(|ability| std::iter::successors(Some(ability), |a| a.sub_ability.as_deref()))
        .filter_map(|ability| match &*ability.effect {
            Effect::ChangeZone {
                destination: Zone::Battlefield,
                enter_with_counters,
                ..
            } => Some(enter_with_counters.clone()),
            _ => None,
        })
        .collect();
    assert_eq!(
        deliveries.len(),
        1,
        "{name}: expected exactly one search delivery, got {deliveries:?}; {parsed:?}"
    );
    deliveries.into_iter().next().unwrap()
}

#[test]
fn neoform_search_delivery_has_one_counter() {
    assert_eq!(
        counters("Neoform", NEOFORM, "Sorcery"),
        vec![(CounterType::Plus1Plus1, QuantityExpr::Fixed { value: 1 })]
    );
}

#[test]
fn picard_search_delivery_has_seven_charge_counters() {
    assert_eq!(
        counters("Captain Jean-Luc Picard", PICARD, "Creature"),
        vec![(
            parse_counter_type("charge"),
            QuantityExpr::Fixed { value: 7 }
        )]
    );
}

#[test]
fn vision_quest_search_delivery_has_x_counters() {
    let actual = counters("Vision Quest", VISION, "Sorcery");
    assert_eq!(actual.len(), 1);
    assert!(
        matches!(&actual[0], (CounterType::Plus1Plus1, QuantityExpr::Ref { qty: QuantityRef::Variable { name } }) if name == "X")
            || matches!(
                &actual[0],
                (
                    CounterType::Plus1Plus1,
                    QuantityExpr::Ref {
                        qty: QuantityRef::CostXPaid
                    }
                )
            ),
        "{actual:?}"
    );
}

#[test]
fn ordinary_search_has_no_entry_counters() {
    assert!(counters("Chord of Calling", "Search your library for a creature card with mana value X or less, put it onto the battlefield, then shuffle.", "Instant").is_empty());
}

#[test]
fn zone_election_distinguishes_printed_and_or_and_or() {
    use phase_parser::types::ability::SearchZoneSelection;
    for (text, selection, zones) in [
        (VISION.to_string(), SearchZoneSelection::AnySubset, vec![Zone::Graveyard, Zone::Library]),
        ("Search your library and graveyard for a creature card, reveal it, and put it into your hand.".to_string(), SearchZoneSelection::All, vec![Zone::Graveyard, Zone::Library]),
        ("Search your library or graveyard for a creature card, reveal it, and put it into your hand.".to_string(), SearchZoneSelection::One, vec![Zone::Graveyard, Zone::Library]),
        ("Search your graveyard, hand, and/or library for a card named God-Pharaoh's Gift and put it onto the battlefield.".to_string(), SearchZoneSelection::AnySubset, vec![Zone::Graveyard, Zone::Hand, Zone::Library]),
        (NEOFORM.to_string(), SearchZoneSelection::All, vec![Zone::Library]),
    ] {
        let parsed = parse_oracle_text(&text, "Test search", &[], &["Sorcery".into()], &[]);
        let searches: Vec<_> = parsed.abilities.iter()
            .flat_map(|a| std::iter::successors(Some(a), |a| a.sub_ability.as_deref()))
            .filter_map(|a| match a.effect.as_ref() {
                Effect::SearchLibrary { source_zones, zone_selection, .. } => Some((source_zones.clone(), *zone_selection)),
                _ => None,
            }).collect();
        assert_eq!(searches, vec![(zones, selection)], "{text}");
    }
}

#[test]
fn multizone_named_card_reveal_delivers_to_hand_only_once() {
    let parsed = parse_oracle_text(
        "Reach, deathtouch\nWhen this creature enters, search your library and/or graveyard for a card named Command Tower, reveal it, and put it into your hand. If you search your library this way, shuffle.",
        "Tower Winder",
        &[],
        &["Creature".into()],
        &["Snake".into()],
    );
    let deliveries = parsed
        .triggers
        .iter()
        .filter_map(|trigger| trigger.execute.as_deref())
        .flat_map(|ability| std::iter::successors(Some(ability), |a| a.sub_ability.as_deref()))
        .filter(|ability| {
            matches!(
                ability.effect.as_ref(),
                Effect::ChangeZone {
                    destination: Zone::Hand,
                    ..
                }
            )
        })
        .count();
    assert_eq!(deliveries, 1, "{parsed:?}");
}
