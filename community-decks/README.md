# Jaws Commander practice deck (work in progress)

This is the original 100-card **Jaws, Relentless Predator** deck supplied for a browser-based Commander practice game. The deck has **99 main-deck cards (including 33 Mountains) plus 1 commander**.

## Files

- `jaws-relentless-predator.dck`: normalized, name-based deck listing for Phase's deck import.
- `jaws-compatibility-request.json`: 4-player Commander deck-validation request for the native `deck-check` tool (see `docs/native-deck-validation.md`).

## Status

**Deck imported into the repository, not yet verified end-to-end as playable.** The presence of a card name in Phase's database does not prove that its Oracle text is parsed, its effects work at runtime, or its AI knows how to play it. These files do not patch any missing card mechanics.

Before claiming support, run the project's native deck compatibility and per-deck coverage tools with freshly generated card data. Then add real integration tests and engine changes where required. The present environment could not fetch or build Rust dependencies, so those checks have **not** run.

## One-tap Jaws import

This branch also adds a **Load Jaws practice deck** action on the browser client's **My Decks** page. It pre-fills Phase's existing import dialog using the 100-card list. A client test checks the commander/main deck split and the 33 Mountains. The UI has **not been deployed** and card-specific gameplay correctness remains unverified.

## Jaws progress

- The upstream Phase engine **already includes** a substantial registered integration-test module at \`crates/engine/tests/integration/jaws_sacrificed_or_destroyed_trigger.rs\`, covering sacrifice, destruction, noncreature qualifiers, simultaneous board wipes and related object-identity corner cases. Do not duplicate or replace those mechanics without demonstrating a failing case.
- Our \`jaws-commander-practice\` branch extends that module with \`jaws_combat_damage_creates_exact_blood_count_in_a_three_player_pod\`. It checks the **other** Jaws ability: five combat damage must create five Blood tokens, without incorrectly damaging an unrelated player when the tokens enter.
- **Not yet verified:** Rust build/tests have not run in this environment (no Rust toolchain or network fetch). A committed regression test is not proof that it passes, and it is not itself an engine fix. GitHub Actions showed no runs for this development branch when checked.

## Priority behavior to verify

1. Jaws's combat-damage trigger creates its Blood token(s).
2. Sacrifice and destruction of noncreature artifacts trigger Jaws appropriately, including tokens. Creature artifacts must not accidentally trigger an ability that explicitly requires noncreature artifacts.
3. Repeated sacrifice events work, with damage assigned and resolved through the game's actual stack/trigger system rather than directly deducting life.
4. Artifact-producing permanents and replacement effects (including Treasure/Blood and Xorn) work together correctly.
5. Equipping artifacts, handling power/toughness changes, and controlling activated abilities work (including Adaptive Omnitool, Basilisk Collar, and Stark Industries Executive).
6. Newly introduced crossover and Secret Lair cards are available in the card database and can be cast, targeted, and resolved.

**Important:** keep engine logic in the Rust engine/parser and add regression tests. Do not implement these mechanics as one-off JavaScript shortcuts in the UI.

## Next engineering steps

1. Bootstrap the repository following `README.md` and `docs/AI-CONTRIBUTOR.md`.
2. Run `set-check --deck` / the native coverage tool against this exact list; capture the unsupported/partial card report.
3. Implement the first missing general parser/trigger pattern with a rules-correct integration test.
4. Validate the complete deck in a 4-player game and improve the mobile interface once gameplay correctness has a tested foundation.

This fork-only preparation is **not** a pull request to the upstream Phase maintainers.
