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


def read(path):
    data = Path(path).read_bytes()
    return json.loads(data), hashlib.sha256(data).hexdigest()


def fields(record, keys):
    # CardData.parse_warnings has serde(default, skip_serializing_if = "Vec::is_empty").
    # An absent warning array represents an empty array, not an absent parse.
    # Identity fields and every other rule field still require exact presence.
    result = {}
    for key in keys:
        if key == "parse_warnings":
            value = record.get(key, [])
            if not isinstance(value, list):
                raise ValueError("Invalid parse_warnings: expected diagnostic array")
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
        before = fields(old, RULE_FIELDS)
        after = fields(new, RULE_FIELDS)
        if before == after:
            raise ValueError(f"No rules change for {key!r}")
        # A removal of diagnostics by itself is never a repair.
        if all(before[field] == after[field] for field in RULE_FIELDS if field != "parse_warnings"):
            raise ValueError(f"Only diagnostics changed for {key!r}; refusing")
        patches.append(copy.deepcopy({"key": key, "identity": identity, "before": before, "after": after}))
    return {
        "schema": 1,
        "review_base_sha256": base_sha,
        "generated_export_sha256": generated_sha,
        "patches": patches,
    }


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
        if set(before) != set(RULE_FIELDS) or set(after) != set(RULE_FIELDS):
            raise ValueError(f"Unexpected rules fields for {key!r}")
        if all(before[field] == after[field] for field in RULE_FIELDS if field != "parse_warnings"):
            raise ValueError(f"No actual rules repair for {key!r}")
        current = fields(original, RULE_FIELDS)
        if current == after:
            continue  # Upstream already shipped precisely the verified repair.
        if current != before:
            raise ValueError(f"Upstream rules differ for {key!r}; re-review patch")
        # Replace ONLY the complete parser-owned rule fields. Preserve source
        # printing IDs, legality, art metadata, and unrelated card records.
        base[key] = {**original, **copy.deepcopy(after)}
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
