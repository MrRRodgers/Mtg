use engine::game::combat::AttackTarget;
use engine::game::scenario::{GameScenario, P0, P1};
use engine::types::actions::GameAction;
use engine::types::game_state::WaitingFor;
use engine::types::mana::ManaCost;
use engine::types::phase::Phase;

const ORACLE: &str = "Flying, haste\nAt the beginning of combat on your turn, choose an opponent at random that this creature didn't attack during your last combat. This creature attacks that player this combat if able. If you can't choose an opponent this way, tap this creature.";
const ASSAULT: &str = "Untap all creatures that attacked this turn. After this main phase, there is an additional combat phase followed by an additional main phase.";

#[test]
fn territorial_hellkite_attacks_first_combat_then_taps_in_extra_combat_with_no_eligible_opponent() {
    let mut s = GameScenario::new();
    s.at_phase(Phase::PreCombatMain);
    let hellkite = s
        .add_creature_from_oracle(P0, "Territorial Hellkite", 6, 5, ORACLE)
        .id();
    let assault = s
        .add_spell_to_hand_from_oracle(P0, "Relentless Assault", false, ASSAULT)
        .with_mana_cost(ManaCost::generic(0))
        .id();
    let mut r = s.build();
    r.advance_to_combat();
    assert!(matches!(
        r.state().waiting_for,
        WaitingFor::DeclareAttackers { .. }
    ));
    assert!(
        !r.state().objects[&hellkite].tapped,
        "eligible player chosen"
    );
    r.act(GameAction::DeclareAttackers {
        attacks: vec![(hellkite, AttackTarget::Player(P1))],
        bands: vec![],
    })
    .expect("chosen player's attack is legal");
    for _ in 0..30 {
        if r.state().phase == Phase::PostCombatMain {
            break;
        }
        match r.state().waiting_for {
            WaitingFor::Priority { .. } => {
                r.act(GameAction::PassPriority).unwrap();
            }
            WaitingFor::DeclareBlockers { .. } => {
                r.act(GameAction::DeclareBlockers {
                    assignments: vec![],
                })
                .unwrap();
            }
            ref other => panic!("unexpected combat prompt {other:?}"),
        }
    }
    assert_eq!(r.state().phase, Phase::PostCombatMain);
    assert_eq!(r.state().players[1].life, 14, "actual direct combat damage");
    r.cast(assault).resolve();
    assert!(
        !r.state().objects[&hellkite].tapped,
        "assault untapped attacker"
    );
    r.advance_to_combat();
    // Tap occurs during beginning-of-combat trigger resolution, before legal attackers.
    assert!(
        r.state().objects[&hellkite].tapped,
        "only opponent was attacked last combat"
    );
}
