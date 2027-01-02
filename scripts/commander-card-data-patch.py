#!/usr/bin/env python3
"""Merge a reviewed, parser-generated rules repair into the pinned upstream card DB.

This is deliberately a *build-time* transform. It never changes a user's deck,
card identities, printings, art, legality, or unrelated cards. A changed Oracle
text, incompatible upstream ability shape, or missing card fails closed rather
than shipping a potentially stale patch. The output's name is content-addressed
for the app's existing CacheFirst card-data service worker rule.

Generate a candidate patch with the production oracle-gen export filtered to
the repaired face(s), then review its rule differences and run real engine
behavior tests before committing the patch manifest. Do not create replacement
rules by hand or use the patch tool to suppress unsupported markers.
"""
import argparse
import copy
import hashlib
import json
from pathlib import Path
import tempfile

# Identity fields must all match, even when the current upstream record has
# already adopted the repaired rules. Other metadata stays exactly upstream.
IDENTITY_FIELDS = (
    "name", "scryfall_oracle_id", "oracle_text", "mana_cost", "card_type",
    "power", "toughness", "loyalty", "defense", "keywords",
)
RULE_FIELDS = ("abilities", "triggers", "static_abilities", "replacements", "parse_warnings")
OPTIONAL_RULE_FIELDS = ("casting_options",)


def read(path):
    data = Path(path).read_bytes()
    return json.loads(data), hashlib.sha256(data).hexdigest()


def fields(record, keys):
    # CardData.parse_warnings has serde(default, skip_serializing_if = "Vec::is_empty").
    # An absent warning array represents an empty array, not an absent parse.
    # Identity fields and every other rule field still require exact presence.
    result = {}
    for key in keys:
        if key in ("parse_warnings", *OPTIONAL_RULE_FIELDS):
            value = record.get(key, [])
            if not isinstance(value, list):
                raise ValueError(f"Invalid {key}: expected array")
            result[key] = value
        else:
            result[key] = record[key]
    return result


def candidate_manifest(base, generated, keys, base_sha, generated_sha):
    """Build a candidate manifest; generation alone does not certify correctness."""
    if not keys or len(set(keys)) != len(keys):
        raise ValueError("Provide distinct, explicit export face keys")
    patches = []
    for key in sorted(keys):
        old = base[key]
        new = generated[key]
        identity = fields(old, IDENTITY_FIELDS)
        if identity != fields(new, IDENTITY_FIELDS):
            raise ValueError(f"Oracle identity changed for {key!r}; review source before patching")
        if not identity["scryfall_oracle_id"] or not identity["oracle_text"]:
            raise ValueError(f"Face {key!r} does not have a verifiable Oracle identity")
        # Preserve schema-1 manifests and the byte-identical prior release:
        # optional casting rules participate only for actual casting changes.
        rule_fields = RULE_FIELDS + tuple(
            field for field in OPTIONAL_RULE_FIELDS
            if fields(old, [field]) != fields(new, [field])
        )
        before = fields(old, rule_fields)
        after = fields(new, rule_fields)
        if before == after:
            raise ValueError(f"No rules change for {key!r}")
        # A removal of diagnostics by itself is never a repair.
        if all(before[field] == after[field] for field in rule_fields if field != "parse_warnings"):
            raise ValueError(f"Only diagnostics changed for {key!r}; refusing")
        repair = {"key": key, "identity": identity, "before": before, "after": after}
        old_misparse = old.get("metadata", {}).get("confirmed_misparse")
        new_misparse = new.get("metadata", {}).get("confirmed_misparse")
        if old_misparse != new_misparse:
            if not isinstance(old_misparse, str) or new_misparse is not None:
                raise ValueError(f"Unexpected new misparse for {key!r}; refusing")
            # Only remove a precisely identified reviewed marker when the
            # actual rules changed. Preserve every other metadata property.
            repair["clear_confirmed_misparse"] = old_misparse
        patches.append(copy.deepcopy(repair))
    return {
        "schema": 1,
        "review_base_sha256": base_sha,
        "generated_export_sha256": generated_sha,
        "patches": patches,
    }


# Steel Hellkite's printed controller/CMV combat-damage restriction was
# already present in the pinned rules. The actual live browser regression
# proved that exact behavior in a legal four-seat match (seed 593, 768
# submitted engine actions). This is deliberately NOT a generic marker
# removal feature. Any other stale marker requires its own reviewed rule
# fingerprint and a genuine behavior regression.
VERIFIED_STALE_MARKER = {
    "key": "steel hellkite",
    "confirmed_misparse": "dropped_qualifier",
    "identity_rules_sha256": "251613e1a4e9d539c082dc35682d5879094214443055bdf6bdf60762eb0d5f16",
    "regression": "scripts/commander-steel-hellkite-regression.mjs",
}


# Trouble in Pairs already has the correct opponent-only restriction in the
# pinned rules. The exact browser match (seed 199, 568 legal actions) proved
# the controller takes their extra turn and the opponent's is skipped.
VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER = {
    "key": "trouble in pairs",
    "confirmed_misparse": "wrong_player",
    "identity_rules_sha256": "8915cde08274c22c0591de8894293abe1d2e58572bea57e7a2508069be70efa2",
    "regression": "scripts/commander-trouble-pairs-regression.mjs",
}


# Perception Bobblehead exact pinned rules already implement the bounded free cast
# and random bottom remainder; both accept and decline in real four-seat
# seed 14 proved all public engine actions and no persistent permission.
VERIFIED_PERCEPTION_STALE_MARKER = {
    "key": "perception bobblehead",
    "confirmed_misparse": "wrong_object",
    "identity_rules_sha256": "1f5792ff80e71ce07b12259788fb87fbc40709a17923ea2ce16d1348bac8568b",
    "regression": "scripts/commander-perception-bobblehead-regression.mjs",
}


# Silver Shroud Costume: four-seat seed 199 public package confirms exact
# flash/own-creature attachment, shroud expiry, equip transfer and unblockability.
VERIFIED_SILVER_SHROUD_STALE_MARKER = {
    "key": "silver shroud costume",
    "confirmed_misparse": "wrong_object",
    "identity_rules_sha256": "5e792ded8aac594d59d3cc732f15d9dbfd2fbac31e9e5355428590617c0e4af8",
    "regression": "scripts/commander-silver-shroud-regression.mjs",
}


# Hate Mirage: exact pinned rules already copy only the selected creatures,
# grant haste to their copies, and exile those copies at the next end step.
# Four-seat seeded browser/WASM games exercised 0, 1 and 2 legal targets.
# The old DynamicQty detector failed to credit this typed cardinality.
# This is a one-card, one-diagnostic exception tied to the entire identity/rules
# fingerprint; it is not a diagnostic suppression facility.
VERIFIED_HATE_MIRAGE_STALE_DIAGNOSTIC = {
    "key": "hate mirage",
    "identity_rules_sha256": "e8a310e34793a72fe4428de2d19d18cb8963dcb4eacd463785aba75e81c40409",
    "detector": "DynamicQty",
    "operand": "of those creatures",
    "regression": "scripts/commander-hate-mirage-regression.mjs",
}


# Exact packaged real-game tests prove these prior rules already work.
# Citadel Siege: both modes, four seats and the active opponent's own target.
VERIFIED_CITADEL_SIEGE_STALE_MARKER = {
    "key": "citadel siege",
    "confirmed_misparse": "dropped_qualifier",
    "identity_rules_sha256": "c1ee939510e4d6c0a5f5b0f807daa5cd0daf48718fa5286fecbe7c58c6f8204d",
    "regression": "scripts/commander-citadel-siege-regression.mjs",
}

# Hostage Taker: persistent permission, mana of any type, return and cast paths.
VERIFIED_HOSTAGE_TAKER_STALE_MARKER = {
    "key": "hostage taker",
    "confirmed_misparse": "condition_wrong",
    "identity_rules_sha256": "b6f3aa973def2f3cb7b456378d4338153fd27fbd260877f7ece77ddf0aaacf69",
    "regression": "scripts/commander-hostage-taker-regression.mjs",
}


# Inscription: real four-seat kicked and unkicked choices confirm target-player
# maximum power after counters, and correct fight targets and mode limits.
VERIFIED_INSCRIPTION_STALE_MARKER = {
    "key": "inscription of abundance",
    "confirmed_misparse": "wrong_player",
    "identity_rules_sha256": "ae5ed1dca0b9af159f883edf1a7ed67baa73e77a42d01f52ccc7f62da906e088",
    "regression": "scripts/commander-inscription-abundance-regression.mjs",
}


# Primaris Chaplain: real four-seat seed 199, 557 successful actions prove
# both attack triggers apply their own scope, deathtouch is survived,
# and both the indestructibility and Battle Cry pump expire at cleanup.
VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER = {
    "key": "primaris chaplain",
    "confirmed_misparse": "wrong_duration",
    "identity_rules_sha256": "71e740f47f2e981f5a7dd1e6aae6b77266ddbbfa960f7a08deb23a86fe8dda76",
    "regression": "scripts/commander-primaris-chaplain-regression.mjs",
}


# Massacre Girl: four-seat seed 199, 934 real actions prove separate death
# triggers, same-turn late-entering creatures and later death cascades,
# and no expired delayed trigger on a genuine death next turn.
VERIFIED_MASSACRE_GIRL_STALE_MARKER = {
    "key": "massacre girl",
    "confirmed_misparse": "wrong_duration",
    "identity_rules_sha256": "846d25d62a1e18651d4272e7acdd7aefa411fe0939898607a862e7dc4121c724",
    "regression": "scripts/commander-massacre-girl-regression.mjs",
}


# Vedalken Humiliator: three exact four-seat browser matches prove metalcraft
# at attack and resolution, post-resolution snapshot persistence and recipient
# population, loss of abilities and cleanup restoration.
VERIFIED_VEDALKEN_HUMILIATOR_STALE_MARKER = {
    "key": "vedalken humiliator",
    "confirmed_misparse": "condition_wrong",
    "identity_rules_sha256": "05d42ff6db563592c00547f7ee1c3470699102668c0736955bc2cb1bedc57f4d",
    "regression": "scripts/commander-vedalken-humiliator-regression.mjs",
}


# Stranglehold: actual four-seat browser matches distinguish the searcher
# from spell controller and library owner; mandatory shuffle still happens.
# Targeted extra turns queue for both seats, but only opponents' are skipped.
VERIFIED_STRANGLEHOLD_STALE_MARKER = {
    "key": "stranglehold",
    "confirmed_misparse": "wrong_player",
    "identity_rules_sha256": "9c783a6a3ee8f8602c218a4f7fd73caae174e78f64a106ad33d99e8b5305f46d",
    "regression": "scripts/commander-stranglehold-regression.mjs",
}


# Bloodthirster: actual four-player packaged games prove 3 separate
# combats after player damage, repeated player attacks are rejected, planeswalker
# attacks remain legal and do not trigger extra combat, and turn history resets.
VERIFIED_BLOODTHIRSTER_STALE_MARKER = {
    "key": "bloodthirster",
    "confirmed_misparse": "dropped_qualifier",
    "identity_rules_sha256": "2960e5d6189bdf941833e9f1e103dd499bbe615fc370e014afac857030c055dd",
    "regression": "scripts/commander-bloodthirster-regression.mjs",
}


# Bloodspore Thrinax: exact existing rules passed zero, one, and two Devour
# counters, later source counter changes, opponent exclusion, and source removal.
# The co-entry guards prevent a replacement from a simultaneously entering host.
VERIFIED_BLOODSPORE_THRINAX_STALE_MARKER = {
    "key": "bloodspore thrinax",
    "confirmed_misparse": "wrong_object",
    "identity_rules_sha256": "e84ddc9ca0d8ea796b2f9b1407fddc82ebb4b6d442adaa612c42dc9450350d9d",
    "regression": "scripts/commander-bloodspore-thrinax-regression.mjs",
}


# Sunforger: existing reviewed rules already search and cast an eligible instant
# for zero additional mana, honor R/W activation and unattach costs, and shuffle
# on a legal fail-to-find. Real four-player red/white/decline tests prove it.
VERIFIED_SUNFORGER_STALE_MARKER = {
    "key": "sunforger",
    "confirmed_misparse": "wrong_zone",
    "identity_rules_sha256": "2760631d5ee77fce804586b2e79d660a8a284904e6602b42947bf8dcac90bfa7",
    "regression": "scripts/commander-sunforger-regression.mjs",
}


# Shield Broker's existing target restriction and duration are correct.
# Verified in a real four-player game: distinct opponent creatures only,
# second shield, Broker leaves, two burns, then a fresh shield cannot revive
# the expired control effect.
VERIFIED_SHIELD_BROKER_STALE_MARKER = {
    "key": "shield broker",
    "confirmed_misparse": "target_wrong",
    "identity_rules_sha256": "e20c0d4cea83bad4c70bc8ef16ee81e0472d783a7ead4c170c8e61f00b149118",
    "regression": "scripts/commander-shield-broker-regression.mjs"
}


# Prophetic Bolt: the fresh engine now asks the owner to order the remaining
# cards at the bottom of their library; its pinned parsed rules were correct.
VERIFIED_PROPHETIC_BOLT_STALE_MARKER = {
    "key": "prophetic bolt",
    "confirmed_misparse": "wrong_zone",
    "identity_rules_sha256": "8a2d1eb77cc5ae49615ff628ed52038d822453dee4649dde11f7543bf0c706f9",
    "regression": "scripts/commander-prophetic-bolt-regression.mjs"
}


# Both cards use the verified private remainder ordering. Actual four-seat
# regressions also exercise proliferate and the exact echo payment branch.
VERIFIED_EXPERIMENTAL_AUGURY_STALE_MARKER = {
    "key": "experimental augury",
    "confirmed_misparse": "dropped_qualifier",
    "identity_rules_sha256": "6404859447de259cce63dcc34249cbf166d6ad4385e11b0c3c54140e27fd720b",
    "regression": "scripts/commander-experimental-augury-regression.mjs"
}

VERIFIED_RAVEN_FAMILIAR_STALE_MARKER = {
    "key": "raven familiar",
    "confirmed_misparse": "wrong_zone",
    "identity_rules_sha256": "e775f449de3069ef439d2ae3ee4d7cc7c471fab1bbd82da0048850c3667942a5",
    "regression": "scripts/commander-raven-familiar-regression.mjs"
}


VERIFIED_JAR_OF_EYEBALLS_STALE_MARKER = {
    "key": "jar of eyeballs",
    "confirmed_misparse": "missing_effect",
    "identity_rules_sha256": "b341f92e224f16791e95ff76314b092c7b4243dde4946a2a2986a65be26b4709",
    "regression": "scripts/commander-jar-of-eyeballs-regression.mjs"
}


VERIFIED_HRAESVELGR_STALE_MARKER = {
    "key": "hraesvelgr of the first brood",
    "confirmed_misparse": "wrong_object",
    "identity_rules_sha256": "50aec967b067a5fa350d93fb9583fb0a2b22fd2005275f733ea106876b1ba45a",
    "regression": "scripts/commander-hraesvelgr-combat-regression.mjs"
}


VERIFIED_THEORETICAL_DUPLICATION_STALE_MARKER = {
    "key": "theoretical duplication",
    "confirmed_misparse": "wrong_duration",
    "identity_rules_sha256": "014948a9f1c0498d00332b2415a7d4d5f5dd7c1df4ee9672e850b3c1cef94626",
    "regression": "scripts/commander-theoretical-duplication-repeat-regression.mjs"
}


def reviewed_identity_rules_hash(record):
    keys = IDENTITY_FIELDS + RULE_FIELDS + OPTIONAL_RULE_FIELDS
    encoded = json.dumps(fields(record, keys), ensure_ascii=False,
                         sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


def apply_verified_stale_marker(base, manifest, seen):
    stale = manifest.get("verified_stale_markers", [])
    if stale == []:
        return
    if stale not in (
        [VERIFIED_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER, VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER, VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER, VERIFIED_MASSACRE_GIRL_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER, VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER, VERIFIED_MASSACRE_GIRL_STALE_MARKER, VERIFIED_VEDALKEN_HUMILIATOR_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER, VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER, VERIFIED_MASSACRE_GIRL_STALE_MARKER, VERIFIED_VEDALKEN_HUMILIATOR_STALE_MARKER, VERIFIED_STRANGLEHOLD_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER, VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER, VERIFIED_MASSACRE_GIRL_STALE_MARKER, VERIFIED_VEDALKEN_HUMILIATOR_STALE_MARKER, VERIFIED_STRANGLEHOLD_STALE_MARKER, VERIFIED_BLOODTHIRSTER_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER, VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER, VERIFIED_MASSACRE_GIRL_STALE_MARKER, VERIFIED_VEDALKEN_HUMILIATOR_STALE_MARKER, VERIFIED_STRANGLEHOLD_STALE_MARKER, VERIFIED_BLOODTHIRSTER_STALE_MARKER, VERIFIED_BLOODSPORE_THRINAX_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER, VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER, VERIFIED_MASSACRE_GIRL_STALE_MARKER, VERIFIED_VEDALKEN_HUMILIATOR_STALE_MARKER, VERIFIED_STRANGLEHOLD_STALE_MARKER, VERIFIED_BLOODTHIRSTER_STALE_MARKER, VERIFIED_BLOODSPORE_THRINAX_STALE_MARKER, VERIFIED_SUNFORGER_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER, VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER, VERIFIED_MASSACRE_GIRL_STALE_MARKER, VERIFIED_VEDALKEN_HUMILIATOR_STALE_MARKER, VERIFIED_STRANGLEHOLD_STALE_MARKER, VERIFIED_BLOODTHIRSTER_STALE_MARKER, VERIFIED_BLOODSPORE_THRINAX_STALE_MARKER, VERIFIED_SUNFORGER_STALE_MARKER, VERIFIED_SHIELD_BROKER_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER, VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER, VERIFIED_MASSACRE_GIRL_STALE_MARKER, VERIFIED_VEDALKEN_HUMILIATOR_STALE_MARKER, VERIFIED_STRANGLEHOLD_STALE_MARKER, VERIFIED_BLOODTHIRSTER_STALE_MARKER, VERIFIED_BLOODSPORE_THRINAX_STALE_MARKER, VERIFIED_SUNFORGER_STALE_MARKER, VERIFIED_SHIELD_BROKER_STALE_MARKER, VERIFIED_PROPHETIC_BOLT_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER, VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER, VERIFIED_MASSACRE_GIRL_STALE_MARKER, VERIFIED_VEDALKEN_HUMILIATOR_STALE_MARKER, VERIFIED_STRANGLEHOLD_STALE_MARKER, VERIFIED_BLOODTHIRSTER_STALE_MARKER, VERIFIED_BLOODSPORE_THRINAX_STALE_MARKER, VERIFIED_SUNFORGER_STALE_MARKER, VERIFIED_SHIELD_BROKER_STALE_MARKER, VERIFIED_PROPHETIC_BOLT_STALE_MARKER, VERIFIED_EXPERIMENTAL_AUGURY_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER, VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER, VERIFIED_MASSACRE_GIRL_STALE_MARKER, VERIFIED_VEDALKEN_HUMILIATOR_STALE_MARKER, VERIFIED_STRANGLEHOLD_STALE_MARKER, VERIFIED_BLOODTHIRSTER_STALE_MARKER, VERIFIED_BLOODSPORE_THRINAX_STALE_MARKER, VERIFIED_SUNFORGER_STALE_MARKER, VERIFIED_SHIELD_BROKER_STALE_MARKER, VERIFIED_PROPHETIC_BOLT_STALE_MARKER, VERIFIED_EXPERIMENTAL_AUGURY_STALE_MARKER, VERIFIED_RAVEN_FAMILIAR_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER, VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER, VERIFIED_MASSACRE_GIRL_STALE_MARKER, VERIFIED_VEDALKEN_HUMILIATOR_STALE_MARKER, VERIFIED_STRANGLEHOLD_STALE_MARKER, VERIFIED_BLOODTHIRSTER_STALE_MARKER, VERIFIED_BLOODSPORE_THRINAX_STALE_MARKER, VERIFIED_SUNFORGER_STALE_MARKER, VERIFIED_SHIELD_BROKER_STALE_MARKER, VERIFIED_PROPHETIC_BOLT_STALE_MARKER, VERIFIED_EXPERIMENTAL_AUGURY_STALE_MARKER, VERIFIED_RAVEN_FAMILIAR_STALE_MARKER, VERIFIED_JAR_OF_EYEBALLS_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER, VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER, VERIFIED_MASSACRE_GIRL_STALE_MARKER, VERIFIED_VEDALKEN_HUMILIATOR_STALE_MARKER, VERIFIED_STRANGLEHOLD_STALE_MARKER, VERIFIED_BLOODTHIRSTER_STALE_MARKER, VERIFIED_BLOODSPORE_THRINAX_STALE_MARKER, VERIFIED_SUNFORGER_STALE_MARKER, VERIFIED_SHIELD_BROKER_STALE_MARKER, VERIFIED_PROPHETIC_BOLT_STALE_MARKER, VERIFIED_EXPERIMENTAL_AUGURY_STALE_MARKER, VERIFIED_RAVEN_FAMILIAR_STALE_MARKER, VERIFIED_JAR_OF_EYEBALLS_STALE_MARKER, VERIFIED_HRAESVELGR_STALE_MARKER],
        [VERIFIED_STALE_MARKER, VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER, VERIFIED_PERCEPTION_STALE_MARKER, VERIFIED_SILVER_SHROUD_STALE_MARKER, VERIFIED_CITADEL_SIEGE_STALE_MARKER, VERIFIED_HOSTAGE_TAKER_STALE_MARKER, VERIFIED_INSCRIPTION_STALE_MARKER, VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER, VERIFIED_MASSACRE_GIRL_STALE_MARKER, VERIFIED_VEDALKEN_HUMILIATOR_STALE_MARKER, VERIFIED_STRANGLEHOLD_STALE_MARKER, VERIFIED_BLOODTHIRSTER_STALE_MARKER, VERIFIED_BLOODSPORE_THRINAX_STALE_MARKER, VERIFIED_SUNFORGER_STALE_MARKER, VERIFIED_SHIELD_BROKER_STALE_MARKER, VERIFIED_PROPHETIC_BOLT_STALE_MARKER, VERIFIED_EXPERIMENTAL_AUGURY_STALE_MARKER, VERIFIED_RAVEN_FAMILIAR_STALE_MARKER, VERIFIED_JAR_OF_EYEBALLS_STALE_MARKER, VERIFIED_HRAESVELGR_STALE_MARKER, VERIFIED_THEORETICAL_DUPLICATION_STALE_MARKER],
    ):
        raise ValueError("Unreviewed stale-marker correction; refusing")
    if manifest.get("review_base_sha256") != "18cd98e658b6572c8069ddf439abe51f986f00cf335485a03688a37392d25ca8":
        raise ValueError("Stale-marker correction requires the exact pinned card data")
    for reviewed in stale:
        key = reviewed["key"]
        if key in seen:
            raise ValueError("Stale-marker correction overlaps actual rule repair")
        original = base[key]
        if reviewed_identity_rules_hash(original) != reviewed["identity_rules_sha256"]:
            raise ValueError(f"{key} identity/rules differ from actual verified behavior")
        metadata = original.get("metadata", {})
        if metadata.get("confirmed_misparse") != reviewed["confirmed_misparse"]:
            raise ValueError(f"{key} expected stale marker differs")
        base[key] = {**original, "metadata": {k: v for k, v in metadata.items()
                                            if k != "confirmed_misparse"}}


def apply_verified_stale_diagnostic(base, manifest, seen):
    stale = manifest.get("verified_stale_diagnostics", [])
    if stale == []:
        return
    if stale != [VERIFIED_HATE_MIRAGE_STALE_DIAGNOSTIC]:
        raise ValueError("Unreviewed stale-diagnostic correction; refusing")
    if manifest.get("review_base_sha256") != "18cd98e658b6572c8069ddf439abe51f986f00cf335485a03688a37392d25ca8":
        raise ValueError("Stale-diagnostic correction requires the exact pinned card data")
    reviewed = stale[0]
    key = reviewed["key"]
    if key in seen:
        raise ValueError("Stale-diagnostic correction overlaps actual rule repair")
    original = base[key]
    if reviewed_identity_rules_hash(original) != reviewed["identity_rules_sha256"]:
        raise ValueError(f"{key} identity/rules differ from actual verified behavior")
    warnings = fields(original, ["parse_warnings"])["parse_warnings"]
    if (len(warnings) != 1 or warnings[0].get("type") != "SwallowedClause"
            or warnings[0].get("detector") != reviewed["detector"]
            or warnings[0].get("gap") != {"kind": "unparsed_quantity", "operand": reviewed["operand"]}):
        raise ValueError(f"{key} expected exact stale diagnostic differs")
    # Do not alter any rules, legalities, or metadata.
    base[key] = {**original, "parse_warnings": []}


# Lavalanche's printed AST already represented both audiences, but the old
# resolver could process them separately. The reviewed engine now collects
# both as one damage instruction; the exact native parser removes its
# DamageSubjectConjunction diagnostic. Never permit general warning-only edits.
def verified_lavalanche_engine_repair(original, patch, manifest):
    return (
        patch.get("key") == "lavalanche"
        and manifest.get("review_base_sha256") == "18cd98e658b6572c8069ddf439abe51f986f00cf335485a03688a37392d25ca8"
        and reviewed_identity_rules_hash(original) == "8c8c90b25042154270d0091bcdf56423bf533e7caacacce21972354d50a77d7c"
        and patch["before"] == fields(original, patch["before"].keys())
        and len(patch["before"]["parse_warnings"]) == 1
        and patch["before"]["parse_warnings"][0].get("detector") == "DamageSubjectConjunction"
        and patch["after"] == {**patch["before"], "parse_warnings": []}
        and "clear_confirmed_misparse" not in patch
    )


def apply_manifest(base, manifest):
    if manifest.get("schema") != 1:
        raise ValueError("Unsupported patch manifest schema")
    seen = set()
    for patch in manifest["patches"]:
        key = patch["key"]
        if key in seen:
            raise ValueError(f"Duplicate patch face {key!r}")
        seen.add(key)
        original = base[key]
        identity, before, after = patch["identity"], patch["before"], patch["after"]
        if set(identity) != set(IDENTITY_FIELDS) or fields(original, IDENTITY_FIELDS) != identity:
            raise ValueError(f"Upstream identity differs for {key!r}; re-review patch")
        rule_fields = set(before)
        if (set(after) != rule_fields or not set(RULE_FIELDS) <= rule_fields
                or not rule_fields <= set(RULE_FIELDS + OPTIONAL_RULE_FIELDS)):
            raise ValueError(f"Unexpected rules fields for {key!r}")
        if all(before[field] == after[field] for field in rule_fields if field != "parse_warnings"):
            if not verified_lavalanche_engine_repair(original, patch, manifest):
                raise ValueError(f"No actual rules repair for {key!r}")
        current = fields(original, rule_fields)
        if current != before and current != after:
            raise ValueError(f"Upstream rules differ for {key!r}; re-review patch")
        clear = patch.get("clear_confirmed_misparse")
        metadata = original.get("metadata", {})
        if clear is not None:
            actual = metadata.get("confirmed_misparse")
            if not isinstance(clear, str) or not clear or actual not in (clear, None):
                raise ValueError(f"Confirmed misparse differs for {key!r}; re-review patch")
            if actual is None and current != after:
                raise ValueError(f"Missing expected confirmed misparse for {key!r}")
        if current == after and (clear is None or metadata.get("confirmed_misparse") is None):
            continue  # Upstream already shipped precisely the verified repair.
        # Preserve source printing IDs, legality, art metadata, unrelated
        # records, and all metadata except the explicitly reviewed marker.
        updated = {**original, **copy.deepcopy(after)}
        if clear is not None:
            updated["metadata"] = {k: v for k, v in metadata.items() if k != "confirmed_misparse"}
        base[key] = updated
    apply_verified_stale_marker(base, manifest, seen)
    apply_verified_stale_diagnostic(base, manifest, seen)
    return base


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    generate = sub.add_parser("candidate")
    generate.add_argument("--base", required=True)
    generate.add_argument("--generated", required=True)
    generate.add_argument("--key", action="append", required=True)
    generate.add_argument("--output", required=True)
    apply = sub.add_parser("apply")
    apply.add_argument("--base", required=True)
    apply.add_argument("--manifest", required=True)
    apply.add_argument("--out-dir", required=True)
    args = parser.parse_args()
    base, base_sha = read(args.base)
    if args.action == "candidate":
        generated, generated_sha = read(args.generated)
        manifest = candidate_manifest(base, generated, args.key, base_sha, generated_sha)
        Path(args.output).write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
        return
    manifest, _ = read(args.manifest)
    if manifest.get('verified_stale_markers') and base_sha != manifest.get('review_base_sha256'):
        raise ValueError('Stale-marker correction requires exact pinned source bytes')
    data = apply_manifest(base, manifest)
    directory = Path(args.out_dir)
    directory.mkdir(parents=True, exist_ok=True)
    # Write and hash atomically; the exact bytes, not a commit nickname, own
    # the filename. Never leave a truncated asset at a served final filename.
    with tempfile.NamedTemporaryFile(dir=directory, prefix=".commander-card-data-", delete=False) as temp:
        path = Path(temp.name)
        try:
            for piece in json.JSONEncoder(ensure_ascii=False, separators=(",", ":")).iterencode(data):
                temp.write(piece.encode("utf-8"))
            temp.flush()
            with path.open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            filename = f"card-data-{digest[:16]}.json"
            path.replace(directory / filename)
        except BaseException:
            path.unlink(missing_ok=True)
            raise
    print(filename)


if __name__ == "__main__":
    main()
