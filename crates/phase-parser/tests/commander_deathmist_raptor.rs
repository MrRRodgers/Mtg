use phase_ast::types::ability::{ControllerRef, Effect, FaceDownCause, PlayerFilter, TargetFilter, TypeFilter};
use phase_ast::types::triggers::TriggerMode;
use phase_ast::types::zones::Zone;
use phase_parser::parser::oracle::parse_oracle_text;

#[test]
fn deathmist_raptor_resolves_optional_return_orientation() {
    let parsed=parse_oracle_text(
        "Deathtouch\nWhenever a permanent you control is turned face up, you may return this card from your graveyard to the battlefield face up or face down.\nMegamorph {4}{G} (You may cast this card face down as a 2/2 creature for {3}. Turn it face up any time for its megamorph cost and put a +1/+1 counter on it.)",
        "Deathmist Raptor", &["deathtouch".into(),"megamorph".into()], &["Creature".into()], &["Dinosaur".into(),"Beast".into()]
    );
    assert!(parsed.parse_warnings.is_empty(), "{:?}", parsed.parse_warnings);
    assert_eq!(parsed.triggers.len(),1);
    let tr=&parsed.triggers[0];
    assert_eq!(tr.mode,TriggerMode::TurnFaceUp);
    assert!(tr.optional);
    assert_eq!(tr.trigger_zones,vec![Zone::Graveyard]);
    let Some(TargetFilter::Typed(ref filter))=tr.valid_card else {panic!("expected controlled permanent filter")};
    assert_eq!(filter.type_filters,vec![TypeFilter::Permanent]);
    assert_eq!(filter.controller,Some(ControllerRef::You));
    let root=tr.execute.as_deref().expect("return choice");
    assert!(root.optional);
    let Effect::ChooseOneOf{chooser,branches,..}=root.effect.as_ref() else {panic!("expected face orientation choice")};
    assert_eq!(*chooser,PlayerFilter::Controller);
    assert_eq!(branches.len(),2);
    for (idx,branch) in branches.iter().enumerate(){
        let Effect::ChangeZone{origin,destination,target,face_down_profile,..}=branch.effect.as_ref() else {panic!("return branch")};
        assert_eq!(*origin,Some(Zone::Graveyard));assert_eq!(*destination,Zone::Battlefield);assert_eq!(*target,TargetFilter::SelfRef);
        if idx==0 {assert!(face_down_profile.is_none());} else {assert_eq!(face_down_profile.as_ref().unwrap().cause,FaceDownCause::TurnedFaceDown);}
        assert!(!branch.optional);
    }
    println!("DEATHMIST_EXPORT:{}",serde_json::json!({"abilities":parsed.abilities,"triggers":parsed.triggers,"static_abilities":parsed.statics,"replacements":parsed.replacements,"parse_warnings":parsed.parse_warnings}));
}
