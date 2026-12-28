use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::ability::ChoiceType;
use engine::types::actions::GameAction;
use engine::types::game_state::WaitingFor;
use engine::types::mana::ManaCost;
use engine::types::phase::Phase;
use engine::types::player::PlayerId;
use phase_ai::{
    choose_action, create_config_for_players, score_candidates_for_parallel_worker, AiDifficulty,
    Platform,
};
use rand::{rngs::SmallRng, SeedableRng};

const P2: PlayerId = PlayerId(2);
const P3: PlayerId = PlayerId(3);
const LEONIN: &str = "When this creature enters, secretly choose an opponent.\nReveal the player you chose: Exile target creature that's attacking you if it's controlled by the chosen player. Activate only once.";

#[test]
fn actual_bot_answers_secret_prompt_and_combat_decision_cannot_read_foreign_choice() {
    let mut s = GameScenario::new_n_player(4, 42);
    s.at_phase(Phase::PreCombatMain);
    for p in [P0, P1, P2, P3] {
        s.with_library_top(p, &["Library"; 20]);
    }
    let leonin = s
        .add_creature_to_hand_from_oracle(P0, "Stalking Leonin", 3, 3, LEONIN)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    for i in 0..2 {
        s.add_creature(P1, &format!("Attacker {i}"), 2, 2);
    }
    let mut r = s.build();
    r.cast(leonin).resolve();
    assert!(matches!(
        r.state().waiting_for,
        WaitingFor::NamedChoice {
            player: P0,
            choice_type: ChoiceType::SecretLinkedOpponent,
            ..
        }
    ));
    let config = create_config_for_players(AiDifficulty::Easy, Platform::Native, 4);
    let mut rng = SmallRng::seed_from_u64(987);
    let action =
        choose_action(r.state(), P0, &config, &mut rng).expect("bot must answer private choice");
    assert!(
        matches!(&action,GameAction::ChooseOption{choice} if ["1","2","3"].contains(&choice.as_str()))
    );
    r.act(action).unwrap();
    assert!(r.state().objects[&leonin].secret_linked_opponent.is_some());

    r.state_mut().active_player = P1;
    r.state_mut().priority_player = P1;
    r.state_mut().waiting_for = WaitingFor::Priority { player: P1 };
    r.advance_to_combat();
    let mut baseline = None;
    let mut score_baseline = None;
    for hidden_answer in [P1, P2, P3] {
        let mut state = r.state().clone();
        state
            .objects
            .get_mut(&leonin)
            .unwrap()
            .secret_linked_opponent
            .as_mut()
            .unwrap()
            .opponent = hidden_answer;
        let mut rng = SmallRng::seed_from_u64(654);
        let action = choose_action(&state, P1, &config, &mut rng).expect("bot must decide combat");
        assert!(matches!(action, GameAction::DeclareAttackers { .. }));
        let serialized = serde_json::to_string(&action).unwrap();
        if let Some(baseline) = &baseline {
            assert_eq!(&serialized, baseline);
        } else {
            baseline = Some(serialized);
        }
        let scores = score_candidates_for_parallel_worker(&state, P1, &config, None);
        let serialized = serde_json::to_string(&scores).unwrap();
        if let Some(baseline) = &score_baseline {
            assert_eq!(&serialized, baseline);
        } else {
            score_baseline = Some(serialized);
        }
        assert_eq!(
            state.objects[&leonin]
                .secret_linked_opponent
                .unwrap()
                .opponent,
            hidden_answer
        );
    }
}
