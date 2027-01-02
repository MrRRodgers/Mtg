// Vizier has an Embalm ability synthesized by the canonical production
// oracle-gen rule builder, not by raw parse_oracle_text. Test the whole face
// without omitting the synthesized activated ability.
use engine::database::mtgjson::AtomicCard;
use engine::database::synthesis::build_oracle_face;
use serde_json::{json, Value};

#[test]
fn overnight_vizier_full_production_rules_equal_reviewed_manifest() {
    let manifest: Value = serde_json::from_str(include_str!("../../../scripts/commander-reviewed-rules.json")).unwrap();
    let patch = manifest["patches"].as_array().unwrap().iter()
        .find(|p| p["key"] == "vizier of many faces").expect("reviewed Vizier");
    let id = &patch["identity"];
    let expected = &patch["after"];
    let atomic: AtomicCard = serde_json::from_value(json!({
        "name": id["name"], "manaCost": "{2}{U}{U}", "colors": ["U"],
        "colorIdentity": ["U"], "text": id["oracle_text"],
        "power": "0", "toughness": "0", "layout": "normal",
        "type": "Creature — Shapeshifter Cleric", "types": ["Creature"],
        "subtypes": ["Shapeshifter", "Cleric"], "supertypes": [],
        "keywords": ["Embalm"], "manaValue": 4.0,
        "identifiers": {"scryfallOracleId": id["scryfall_oracle_id"]}
    })).unwrap();
    let face = build_oracle_face(&atomic, Some(id["scryfall_oracle_id"].as_str().unwrap().to_owned()));
    let actual = json!({"abilities": face.abilities, "triggers": face.triggers,
        "static_abilities": face.static_abilities, "replacements": face.replacements,
        "parse_warnings": face.parse_warnings, "casting_options": face.casting_options});
    for field in ["abilities", "triggers", "static_abilities", "replacements", "parse_warnings", "casting_options"] {
        let wanted = expected.get(field).cloned().unwrap_or_else(|| {
            assert_eq!(field, "casting_options"); json!([])
        });
        assert_eq!(actual[field], wanted, "Vizier production export: {field}");
    }
    assert_eq!(serde_json::to_value(face.keywords).unwrap(), id["keywords"]);
    assert_eq!(actual["parse_warnings"], json!([]));
}
