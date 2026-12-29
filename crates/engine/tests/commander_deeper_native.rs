// Focused native gameplay and actual production Oracle-face synthesis.
// The latter preserves the intrinsic paid-Megamorph counter replacement,
// which is added after the raw parser returns.
#[path = "integration/reins_of_power_native.rs"]
mod reins_of_power_native;

use engine::database::{mtgjson::AtomicCard,synthesis::build_oracle_face};
use serde_json::{json,Value};

#[test]
fn deathmist_raptor_production_synthesis_matches_reviewed_rules() {
    let atom: AtomicCard = serde_json::from_value(json!({
        "name":"Deathmist Raptor","manaCost":"{1}{G}{G}","colors":["G"],
        "colorIdentity":["G"],"power":"3","toughness":"3","layout":"normal",
        "type":"Creature — Dinosaur Beast","types":["Creature"],"subtypes":["Dinosaur","Beast"],
        "keywords":["Deathtouch","Megamorph"],"manaValue":3,
        "text":"Deathtouch\nWhenever a permanent you control is turned face up, you may return this card from your graveyard to the battlefield face up or face down.\nMegamorph {4}{G} (You may cast this card face down as a 2/2 creature for {3}. Turn it face up any time for its megamorph cost and put a +1/+1 counter on it.)",
        "identifiers":{"scryfallOracleId":"a7d4f5aa-26d4-4363-aa5a-a26d6f791b82"}
    })).expect("valid oracle source");
    let face=build_oracle_face(&atom,atom.identifiers.scryfall_oracle_id.clone());
    let actual=json!({
      "abilities":face.abilities,"triggers":face.triggers,
      "static_abilities":face.static_abilities,"replacements":face.replacements,
      "parse_warnings":face.parse_warnings,"casting_options":face.casting_options,
      "keywords":face.keywords
    });
    assert_eq!(actual["parse_warnings"],json!([]));
    assert_eq!(actual["replacements"].as_array().unwrap().len(),1);
    assert_eq!(actual["replacements"][0]["event"],json!("TurnFaceUp"));
    assert_eq!(actual["replacements"][0]["condition"]["type"],json!("TurnUpCostSourcePaid"));
    if let Ok(path)=std::env::var("COMMANDER_SYNTH_EXPORT_OUTPUT") {
        std::fs::write(path,serde_json::to_string_pretty(&actual).unwrap()).unwrap();
        return;
    }
    let manifest:Value=serde_json::from_str(include_str!("../../../scripts/commander-reviewed-rules.json")).unwrap();
    let p=manifest["patches"].as_array().unwrap().iter().find(|p|p["key"]=="deathmist raptor").expect("reviewed exact export");
    for field in ["abilities","triggers","static_abilities","replacements","parse_warnings","casting_options"] {
        let expected=p["after"].get(field).cloned().unwrap_or_else(|| {
            assert_eq!(field,"casting_options");json!([])
        });
        assert_eq!(actual[field],expected,"{field}");
    }
    assert_eq!(actual["keywords"],p["identity"]["keywords"]);
}

mod deathmist_orientation {
    use engine::game::{effects::resolve_ability_chain,scenario::P0};
    use engine::types::ability::{AbilityDefinition,AbilityKind,ChooseOneOfKind,Effect,FaceDownCause,FaceDownProfile,PlayerFilter,QuantityExpr,ResolvedAbility,TargetFilter};
    use engine::types::game_state::{GameState,WaitingFor};
    use engine::types::identifiers::{CardId,ObjectId};
    use engine::types::zones::Zone;

    fn branch(face_down:bool)->AbilityDefinition {
        AbilityDefinition::new(AbilityKind::Spell,Effect::ChangeZone {
            actor:Default::default(),library_shuffle:Default::default(),
            origin:Some(Zone::Graveyard),destination:Zone::Battlefield,target:TargetFilter::SelfRef,
            owner_library:false,enter_transformed:false,enters_under:None,enter_tapped:Default::default(),enters_attacking:false,up_to:false,
            enter_with_counters:vec![],conditional_enter_with_counters:vec![],
            face_down_profile:face_down.then(||FaceDownProfile::vanilla_2_2().caused_by(FaceDownCause::TurnedFaceDown)),
            enters_modified_if:None
        })
    }
    #[test]
    fn exact_self_return_orientation_current_departed_and_new_incarnation() {
        for(departed,returned) in [(false,false),(true,false),(true,true)] {
            let mut state=GameState::new_two_player(42);
            let source=engine::game::zones::create_object(&mut state,CardId(1),P0,"Self-return source".into(),Zone::Graveyard);
            let mut root=ResolvedAbility::new(Effect::ChooseOneOf{chooser:PlayerFilter::Controller,branches:vec![branch(false),branch(true)],kind:ChooseOneOfKind::Ordinary},vec![],source,P0);
            root.optional=true;
            root.source_incarnation=Some(state.objects[&source].incarnation);
            root.trigger_source=Some(engine::game::triggers::trigger_source_context_for_latch(&state,&state.objects[&source]));
            let mut events=Vec::new();
            if departed {
                engine::game::zones::move_to_zone(&mut state,source,Zone::Exile,&mut events);
                if returned {engine::game::zones::move_to_zone(&mut state,source,Zone::Graveyard,&mut events);}
            }
            resolve_ability_chain(&mut state,&root,&mut events,0).expect("exact source orientation choice");
            assert_eq!(matches!(state.waiting_for,WaitingFor::OptionalEffectChoice{..}),!departed);
            assert!(!matches!(state.waiting_for,WaitingFor::ChooseOneOfBranch{..}));
            assert_eq!(state.objects[&source].zone,if departed&&!returned {Zone::Exile}else{Zone::Graveyard});
        }
    }
    #[test]
    fn unrelated_choice_is_still_offered_even_if_self_missing() {
        let mut state=GameState::new_two_player(42);
        let missing=ObjectId(901);
        let mut root=ResolvedAbility::new(Effect::ChooseOneOf {
            chooser:PlayerFilter::Controller,
            branches:vec![branch(false),AbilityDefinition::new(AbilityKind::Spell,Effect::GainLife{amount:QuantityExpr::Fixed{value:1},player:TargetFilter::Controller})],
            kind:ChooseOneOfKind::Ordinary
        },vec![],missing,P0);
        root.optional=true;
        let mut events=Vec::new();
        resolve_ability_chain(&mut state,&root,&mut events,0).expect("unrelated optional choice");
        assert!(matches!(state.waiting_for,WaitingFor::OptionalEffectChoice{..}));
    }
}
