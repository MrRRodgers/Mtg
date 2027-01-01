import copy
import importlib.util
import json
from pathlib import Path
import unittest
from unittest import mock

spec = importlib.util.spec_from_file_location("patcher", Path(__file__).with_name("commander-card-data-patch.py"))
patcher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(patcher)


def fixture():
    return {
        "name":"Fixture Artifact",
        "scryfall_oracle_id":"fixture-identity",
        "oracle_text":"Fixture text.",
        "mana_cost":{}, "card_type":{}, "power":None, "toughness":None,
        "loyalty":None, "defense":None, "keywords":[],
        "abilities":[{"condition":None}], "triggers":[],
        "static_abilities":[], "replacements":[], "parse_warnings":[{"type":"Swallow"}],
        "printings":[{"set":"TEST"}], "legalities":{"commander":"Legal"},
        "metadata":{"origin":"upstream"},
    }


class PatchTests(unittest.TestCase):
    def setUp(self):
        self.base = {"fixture artifact":fixture(), "another face":fixture()}
        self.gen = copy.deepcopy(self.base)
        self.gen["fixture artifact"]["abilities"][0]["condition"] = {"type":"VerifiedCondition"}
        self.gen["fixture artifact"]["parse_warnings"] = []
        self.gen["fixture artifact"]["printings"] = []
        self.gen["fixture artifact"]["legalities"] = {}
        self.manifest = patcher.candidate_manifest(self.base, self.gen, ["fixture artifact"], "a", "b")

    def test_only_changes_approved_rule_fields(self):
        before = copy.deepcopy(self.base)
        result = patcher.apply_manifest(self.base, self.manifest)
        self.assertEqual(result["another face"], before["another face"])
        self.assertEqual(result["fixture artifact"]["abilities"], self.gen["fixture artifact"]["abilities"])
        self.assertEqual(result["fixture artifact"]["parse_warnings"], [])
        for key in ("printings","legalities","metadata"):
            self.assertEqual(result["fixture artifact"][key], before["fixture artifact"][key])

    def test_upstream_repair_is_idempotent(self):
        once = patcher.apply_manifest(self.base, self.manifest)
        twice = patcher.apply_manifest(copy.deepcopy(once), self.manifest)
        self.assertEqual(once, twice)

    def test_changed_oracle_text_rejected(self):
        self.base["fixture artifact"]["oracle_text"] = "Different text."
        with self.assertRaisesRegex(ValueError, "identity differs"):
            patcher.apply_manifest(self.base, self.manifest)

    def test_conflicting_upstream_rule_change_rejected(self):
        self.base["fixture artifact"]["abilities"][0]["condition"] = {"type":"Different"}
        with self.assertRaisesRegex(ValueError, "rules differ"):
            patcher.apply_manifest(self.base, self.manifest)

    def test_exact_lavalanche_engine_repair_only(self):
        review = json.loads((Path(__file__).parent.parent / "crates/phase-parser/tests/commander_lavalanche_expected.json").read_text())
        original = {**review["identity"], **review["before"], "metadata": {"keep": True}, "printings": ["TEST"]}
        manifest = {"schema": 1, "review_base_sha256": "18cd98e658b6572c8069ddf439abe51f986f00cf335485a03688a37392d25ca8", "patches": [review]}
        actual = patcher.apply_manifest({"lavalanche": copy.deepcopy(original)}, manifest)
        self.assertEqual(actual["lavalanche"], {**original, "parse_warnings": []})
        for changed in ("wrong_key", "wrong_pin", "wrong_warning", "wrong_after"):
            altered = copy.deepcopy(manifest)
            source = {"lavalanche": copy.deepcopy(original)}
            if changed == "wrong_key":
                altered["patches"][0]["key"] = "another face"
                source["another face"] = source.pop("lavalanche")
            elif changed == "wrong_pin":
                altered["review_base_sha256"] = "wrong"
            elif changed == "wrong_warning":
                source["lavalanche"]["parse_warnings"][0]["description"] = "other"
                altered["patches"][0]["before"]["parse_warnings"][0]["description"] = "other"
            else:
                altered["patches"][0]["after"]["parse_warnings"] = [{"type": "Other"}]
            with self.assertRaisesRegex(ValueError, "No actual rules repair"):
                patcher.apply_manifest(source, altered)

    def test_diagnostics_only_cannot_be_candidate(self):
        fake = copy.deepcopy(self.base)
        fake["fixture artifact"]["parse_warnings"] = []
        with self.assertRaisesRegex(ValueError, "Only diagnostics changed"):
            patcher.candidate_manifest(self.base, fake, ["fixture artifact"], "a", "b")

    def test_canonical_empty_warning_field_omission(self):
        # Production CardData omits warning arrays when empty.
        del self.base["fixture artifact"]["parse_warnings"]
        del self.gen["fixture artifact"]["parse_warnings"]
        manifest = patcher.candidate_manifest(self.base, self.gen, ["fixture artifact"], "a", "b")
        result = patcher.apply_manifest(self.base, manifest)
        self.assertEqual(result["fixture artifact"]["parse_warnings"], [])
        self.assertEqual(result["fixture artifact"]["abilities"], self.gen["fixture artifact"]["abilities"])

    def test_cleared_generated_warnings_are_omitted(self):
        del self.gen["fixture artifact"]["parse_warnings"]
        manifest = patcher.candidate_manifest(self.base, self.gen, ["fixture artifact"], "a", "b")
        self.assertEqual(manifest["patches"][0]["after"]["parse_warnings"], [])
        self.assertEqual(patcher.apply_manifest(self.base, manifest)["fixture artifact"]["parse_warnings"], [])

    def test_null_warnings_are_not_a_canonical_empty_array(self):
        self.gen["fixture artifact"]["parse_warnings"] = None
        with self.assertRaisesRegex(ValueError, "Invalid parse_warnings"):
            patcher.candidate_manifest(self.base, self.gen, ["fixture artifact"], "a", "b")

    def test_casting_rule_change_can_clear_exact_reviewed_misparse(self):
        old = copy.deepcopy(self.base)
        old["fixture artifact"]["casting_options"] = [{"condition": "wrong"}]
        old["fixture artifact"]["metadata"]["confirmed_misparse"] = "condition_wrong"
        new = copy.deepcopy(old)
        new["fixture artifact"]["casting_options"] = [{"condition": "right"}]
        del new["fixture artifact"]["metadata"]["confirmed_misparse"]
        manifest = patcher.candidate_manifest(old, new, ["fixture artifact"], "a", "b")
        patch = manifest["patches"][0]
        self.assertEqual(patch["clear_confirmed_misparse"], "condition_wrong")
        self.assertEqual(patch["after"]["casting_options"], [{"condition": "right"}])
        result = patcher.apply_manifest(copy.deepcopy(old), manifest)
        self.assertEqual(result, new)
        self.assertEqual(patcher.apply_manifest(copy.deepcopy(result), manifest), result)
        old["fixture artifact"]["metadata"]["confirmed_misparse"] = "wrong_count"
        with self.assertRaisesRegex(ValueError, "Confirmed misparse differs"):
            patcher.apply_manifest(old, manifest)

    def test_misparse_marker_only_cannot_be_candidate(self):
        self.base["fixture artifact"]["metadata"]["confirmed_misparse"] = "condition_wrong"
        fake = copy.deepcopy(self.base)
        del fake["fixture artifact"]["metadata"]["confirmed_misparse"]
        with self.assertRaisesRegex(ValueError, "No rules change"):
            patcher.candidate_manifest(self.base, fake, ["fixture artifact"], "a", "b")

    def test_new_misparse_marker_cannot_be_candidate(self):
        self.gen["fixture artifact"]["metadata"]["confirmed_misparse"] = "wrong_count"
        with self.assertRaisesRegex(ValueError, "Unexpected new misparse"):
            patcher.candidate_manifest(self.base, self.gen, ["fixture artifact"], "a", "b")

    def test_stale_diagnostic_cannot_be_generic(self):
        manifest = {"schema": 1, "patches": [], "review_base_sha256":
                    "18cd98e658b6572c8069ddf439abe51f986f00cf335485a03688a37392d25ca8",
                    "verified_stale_diagnostics": [{"key":"fixture artifact"}]}
        with self.assertRaisesRegex(ValueError, "Unreviewed stale-diagnostic"):
            patcher.apply_manifest(self.base, manifest)

    def test_stale_diagnostic_requires_exact_identity_rules(self):
        manifest = {"schema": 1, "patches": [], "review_base_sha256":
                    "18cd98e658b6572c8069ddf439abe51f986f00cf335485a03688a37392d25ca8",
                    "verified_stale_diagnostics": [patcher.VERIFIED_HATE_MIRAGE_STALE_DIAGNOSTIC]}
        self.base["hate mirage"] = fixture()
        with self.assertRaisesRegex(ValueError, "identity/rules differ"):
            patcher.apply_manifest(self.base, manifest)

    def test_verified_stale_marker_prefixes_and_metadata(self):
        # Use synthetic records to exercise review-list policy separately from
        # rule fingerprints, which the packaged browser regression and full
        # source-byte apply gate independently pin.
        prior = [
            patcher.VERIFIED_STALE_MARKER,
            patcher.VERIFIED_TROUBLE_IN_PAIRS_STALE_MARKER,
            patcher.VERIFIED_PERCEPTION_STALE_MARKER,
            patcher.VERIFIED_SILVER_SHROUD_STALE_MARKER,
            patcher.VERIFIED_CITADEL_SIEGE_STALE_MARKER,
            patcher.VERIFIED_HOSTAGE_TAKER_STALE_MARKER,
            patcher.VERIFIED_INSCRIPTION_STALE_MARKER,
            patcher.VERIFIED_PRIMARIS_CHAPLAIN_STALE_MARKER,
            patcher.VERIFIED_MASSACRE_GIRL_STALE_MARKER,
        ]
        prior.append(patcher.VERIFIED_VEDALKEN_HUMILIATOR_STALE_MARKER)
        prior.append(patcher.VERIFIED_STRANGLEHOLD_STALE_MARKER)
        prior.append(patcher.VERIFIED_BLOODTHIRSTER_STALE_MARKER)
        prior.append(patcher.VERIFIED_BLOODSPORE_THRINAX_STALE_MARKER)
        prior.append(patcher.VERIFIED_SUNFORGER_STALE_MARKER)
        prior.append(patcher.VERIFIED_SHIELD_BROKER_STALE_MARKER)
        prior.append(patcher.VERIFIED_PROPHETIC_BOLT_STALE_MARKER)
        prior.append(patcher.VERIFIED_EXPERIMENTAL_AUGURY_STALE_MARKER)
        prior.append(patcher.VERIFIED_RAVEN_FAMILIAR_STALE_MARKER)
        prior.append(patcher.VERIFIED_JAR_OF_EYEBALLS_STALE_MARKER)
        prior.append(patcher.VERIFIED_HRAESVELGR_STALE_MARKER)
        candidate = patcher.VERIFIED_THEORETICAL_DUPLICATION_STALE_MARKER
        approved = prior + [candidate]
        base = {}
        for item in approved:
            record = fixture()
            record["expected_review_hash"] = item["identity_rules_sha256"]
            record["metadata"]["confirmed_misparse"] = item["confirmed_misparse"]
            base[item["key"]] = record
        def manifest(markers):
            return {"schema": 1, "patches": [], "review_base_sha256":
                    "18cd98e658b6572c8069ddf439abe51f986f00cf335485a03688a37392d25ca8",
                    "verified_stale_markers": markers}
        with mock.patch.object(patcher, "reviewed_identity_rules_hash",
                               side_effect=lambda record: record["expected_review_hash"]):
            for length in range(1, len(approved) + 1):
                current = copy.deepcopy(base)
                actual = patcher.apply_manifest(current, manifest(approved[:length]))
                expected = copy.deepcopy(base)
                for review in approved[:length]:
                    del expected[review["key"]]["metadata"]["confirmed_misparse"]
                self.assertEqual(actual, expected)
            with self.assertRaisesRegex(ValueError, "Unreviewed stale-marker"):
                patcher.apply_manifest(copy.deepcopy(base), manifest([candidate]))
            with self.assertRaisesRegex(ValueError, "Unreviewed stale-marker"):
                patcher.apply_manifest(copy.deepcopy(base), manifest(approved[:-2] + [candidate]))
            tampered = copy.deepcopy(approved)
            tampered[-1]["identity_rules_sha256"] = "different"
            with self.assertRaisesRegex(ValueError, "Unreviewed stale-marker"):
                patcher.apply_manifest(copy.deepcopy(base), manifest(tampered))
            wrong_marker = copy.deepcopy(base)
            wrong_marker[candidate["key"]]["metadata"]["confirmed_misparse"] = "wrong_player"
            with self.assertRaisesRegex(ValueError, "expected stale marker differs"):
                patcher.apply_manifest(wrong_marker, manifest(approved))
            wrong_hash = copy.deepcopy(base)
            wrong_hash[candidate["key"]]["expected_review_hash"] = "different"
            with self.assertRaisesRegex(ValueError, "identity/rules differ"):
                patcher.apply_manifest(wrong_hash, manifest(approved))
            with self.assertRaisesRegex(ValueError, "overlaps actual rule repair"):
                patcher.apply_verified_stale_marker(copy.deepcopy(base),
                                                    manifest(approved), {candidate["key"]})

    def test_identity_change_cannot_be_candidate(self):
        self.gen["fixture artifact"]["scryfall_oracle_id"] = "fake"
        with self.assertRaisesRegex(ValueError, "Oracle identity changed"):
            patcher.candidate_manifest(self.base, self.gen, ["fixture artifact"], "a", "b")

if __name__ == "__main__":
    unittest.main()
