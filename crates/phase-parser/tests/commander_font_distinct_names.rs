use phase_parser::parser::oracle::parse_oracle_text;
use phase_parser::types::ability::{
    AbilityCost, ActivationRestriction, Effect, FilterProp, SacrificeCost, SacrificeRequirement,
    TargetFilter, TypeFilter,
};

#[test]
fn font_keeps_both_activated_abilities_and_distinct_token_cost() {
    let parsed = parse_oracle_text(
        "{T}: Create your choice of a Blood token, a Clue token, or a Food token.\n{3}, {T}, Sacrifice three artifact tokens with different names: Search your library for an artifact card, put it onto the battlefield, then shuffle. Activate only as a sorcery.",
        "Transmutation Font", &[], &["Artifact".into()], &[],
    );
    assert_eq!(parsed.abilities.len(), 2, "{parsed:?}");
    assert!(
        matches!(&*parsed.abilities[0].effect, Effect::ChooseOneOf { branches, .. } if branches.len() == 3)
    );
    let tutor = &parsed.abilities[1];
    assert!(matches!(&*tutor.effect, Effect::SearchLibrary { .. }));
    assert!(tutor
        .activation_restrictions
        .contains(&ActivationRestriction::AsSorcery));
    let Some(AbilityCost::Composite { costs }) = tutor.cost.as_ref() else {
        panic!("expected all three cost legs: {:?}", tutor.cost);
    };
    assert!(costs.iter().any(|cost| matches!(cost, AbilityCost::Tap)));
    assert!(costs
        .iter()
        .any(|cost| matches!(cost, AbilityCost::Mana { .. })));
    assert!(costs.iter().any(|cost| matches!(cost,
        AbilityCost::Sacrifice(SacrificeCost {
            requirement: SacrificeRequirement::DistinctNames { count: 3 },
            target: TargetFilter::Typed(filter),
        }) if filter.type_filters == vec![TypeFilter::Artifact] && filter.properties == vec![FilterProp::Token]
    )), "{costs:?}");
    assert!(
        parsed.parse_warnings.is_empty(),
        "{:?}",
        parsed.parse_warnings
    );
}
