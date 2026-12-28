# Apply to the *current threshold version* scripts/commander-card-data-patch.py only after real native five-card batch tests and generated official export pass (Steel's exact rules already verified twice in public WASM; don't claim a new mechanic).
# Add this explicit reviewed stale-marker structure to the combined manifest (outside patches[]):
# "verified_stale_markers": [{"key":"steel hellkite","confirmed_misparse":"dropped_qualifier","identity_rules_sha256":"251613e1a4e9d539c082dc35682d5879094214443055bdf6bdf60762eb0d5f16","regression":"scripts/commander-steel-hellkite-regression.mjs"}]
# Preserve all actual patch gates; current candidate_manifest STILL rejects marker-only.
# Verify official generated Steel is exact identity+rules fingerprint and no marker before applying. This is a separate manifest category, not a new card rule repair.
from pathlib import Path
p=Path("scripts/commander-card-data-patch.py")
s=p.read_text()
anchor="def apply_manifest(base, manifest):"
extra='''# Steel Hellkite's printed controller/CMV combat-damage restriction was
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


def reviewed_identity_rules_hash(record):
    keys = IDENTITY_FIELDS + RULE_FIELDS + OPTIONAL_RULE_FIELDS
    encoded = json.dumps(fields(record, keys), ensure_ascii=False,
                         sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


def apply_verified_stale_marker(base, manifest, seen):
    stale = manifest.get("verified_stale_markers", [])
    if stale == []:
        return
    if stale != [VERIFIED_STALE_MARKER]:
        raise ValueError("Unreviewed stale-marker correction; refusing")
    if manifest.get("review_base_sha256") != "18cd98e658b6572c8069ddf439abe51f986f00cf335485a03688a37392d25ca8":
        raise ValueError("Stale-marker correction requires the exact pinned card data")
    key = VERIFIED_STALE_MARKER["key"]
    if key in seen:
        raise ValueError("Stale-marker correction overlaps actual rule repair")
    original = base[key]
    if reviewed_identity_rules_hash(original) != VERIFIED_STALE_MARKER["identity_rules_sha256"]:
        raise ValueError("Steel Hellkite identity/rules differ from actual verified combat")
    metadata = original.get("metadata", {})
    if metadata.get("confirmed_misparse") != VERIFIED_STALE_MARKER["confirmed_misparse"]:
        raise ValueError("Steel Hellkite expected stale marker differs")
    base[key] = {**original, "metadata": {k: v for k, v in metadata.items()
                                        if k != "confirmed_misparse"}}


'''
assert s.count(anchor)==1
s=s.replace(anchor,extra+anchor)
s=s.replace("        base[key] = updated\n    return base","        base[key] = updated\n    apply_verified_stale_marker(base, manifest, seen)\n    return base",1)
# apply entry point verifies source bytes, not just manifest claim
s=s.replace("    manifest, _ = read(args.manifest)\n    data = apply_manifest(base, manifest)","    manifest, _ = read(args.manifest)\n    if manifest.get('verified_stale_markers') and base_sha != manifest.get('review_base_sha256'):\n        raise ValueError('Stale-marker correction requires exact pinned source bytes')\n    data = apply_manifest(base, manifest)",1)
p.write_text(s)

# In actual production workflow when this source release is verified, use exact real packaged WASM and data after previous combat test:
# node scripts/commander-steel-hellkite-regression.mjs "${engines[0]}" "${modules[0]}" "client/dist/$CARD_DATA_FILENAME"
# New candidate manifest preparation: generate four changed actual Oracle cards from approved candidate (not Steel in patches[]); compose exact old six + true four patch records, using strict candidate tool. Before adding stale entry, check Steel candidate generated data reviewed_identity_rules_hash == the approved digest and confirmed_misparse absent; then apply the manifest with new field. Test proof: run existing 5 native Steel regression tests, actual packaged JS combat test, compare exact unchanged identity+rules hash against pinned base, verify only metadata marker absent. Preserve all other metadata; do not accept other stale marker requests or apply to unknown data.

# Reproduce four genuine rule changes from the tested official export.
import importlib.util, json, copy, os
spec=importlib.util.spec_from_file_location("patcher", p)
patcher=importlib.util.module_from_spec(spec)
spec.loader.exec_module(patcher)
base, base_sha=patcher.read(os.environ["REVIEW_BASE"])
generated, generated_sha=patcher.read(os.environ["REVIEW_GENERATED"])
assert base_sha == "18cd98e658b6572c8069ddf439abe51f986f00cf335485a03688a37392d25ca8"
expected_new=sorted(["selvala's stampede","territorial hellkite","grothama, all-devouring","rain of riches"])
expected_old=["ertai's scorn","glissa sunseeker","goblin welder","mindbreak trap","reckless endeavor","transmutation font"]
for key in expected_new+["steel hellkite"]:
    card=generated[key]
    assert not card.get("parse_warnings"), (key,card.get("parse_warnings"))
    assert not card.get("metadata",{}).get("confirmed_misparse"), (key,card.get("metadata"))
    print("Verified candidate",key,card["scryfall_oracle_id"])
new=patcher.candidate_manifest(base,generated,expected_new,base_sha,generated_sha)
steel=generated["steel hellkite"]
oldsteel=base["steel hellkite"]
expected=patcher.VERIFIED_STALE_MARKER
assert patcher.reviewed_identity_rules_hash(steel)==patcher.reviewed_identity_rules_hash(oldsteel)==expected["identity_rules_sha256"]
manifest_path=Path("scripts/commander-reviewed-rules.json")
old=json.loads(manifest_path.read_text())
assert old["schema"]==new["schema"]==1
assert old["review_base_sha256"]==new["review_base_sha256"]==base_sha
assert sorted(e["key"] for e in old["patches"])==expected_old
assert sorted(e["key"] for e in new["patches"])==expected_new
assert not old.get("verified_stale_markers")
old["reviewed_exports"].append({"generated_export_sha256":generated_sha,"keys":expected_new,"verified_stale_marker_keys":["steel hellkite"]})
old["generated_export_sha256"]=generated_sha
old["patches"]=sorted(old["patches"]+new["patches"],key=lambda e:e["key"])
old["verified_stale_markers"]=[expected]
# The explicit exception has no effect on arbitrary markers/rules/source bytes.
for bad in ["wrong key","wrong fingerprint","wrong pinned source"]:
    data={"steel hellkite":copy.deepcopy(oldsteel)}
    test_manifest={"schema":1,"review_base_sha256":base_sha,"patches":[],"verified_stale_markers":[copy.deepcopy(expected)]}
    if bad=="wrong key": test_manifest["verified_stale_markers"][0]["key"]="not steel"
    elif bad=="wrong fingerprint": data["steel hellkite"]["oracle_text"]+=" changed"
    else: test_manifest["review_base_sha256"]="wrong"
    try:
        patcher.apply_manifest(data,test_manifest)
    except ValueError: pass
    else: raise AssertionError(bad)
result=patcher.apply_manifest(base,old)
expectedsteel=copy.deepcopy(oldsteel)
del expectedsteel["metadata"]["confirmed_misparse"]
assert result["steel hellkite"]==expectedsteel
manifest_path.write_text(json.dumps(old,indent=2,ensure_ascii=False)+"\n")
smoke=Path("scripts/commander-reviewed-rules-smoke.mjs")
body=smoke.read_text()
anchor="const fixtures = [\n"
assert body.count(anchor)==1
fixtures='''  {
    commander: ["Krenko, Mob Boss"],
    main_deck: ["Rain of Riches", "Territorial Hellkite", "Steel Hellkite", ...Array(96).fill("Mountain")],
    sideboard: [],
  },
  {
    commander: ["Grothama, All-Devouring"],
    main_deck: ["Selvala's Stampede", ...Array(98).fill("Forest")],
    sideboard: [],
  },
'''
smoke.write_text(body.replace(anchor,anchor+fixtures,1))
print("Materialized ten genuine repairs and one exact verified stale marker correction.")
