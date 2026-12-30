#!/usr/bin/env python3
"""Exact fresh native Oracle export vs reviewed production manifest, both cards."""
import argparse
import json
from pathlib import Path

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("--native", required=True)
p.add_argument("--manifest", required=True)
args = p.parse_args()
native = json.loads(Path(args.native).read_text())
manifest = json.loads(Path(args.manifest).read_text())
keys = ("titan hunter", "summoner's sending")
identity_fields = ("name", "scryfall_oracle_id", "oracle_text", "mana_cost",
                   "card_type", "power", "toughness", "loyalty", "defense", "keywords")
rule_fields = ("abilities", "triggers", "static_abilities", "replacements",
               "parse_warnings", "casting_options")
for key in keys:
    matches = [row for row in manifest["patches"] if row["key"] == key]
    assert len(matches) == 1, (key, len(matches))
    row, record = matches[0], native[key]
    for f in identity_fields:
        assert record[f] == row["identity"][f], (key, f, "identity mismatch")
    for f in rule_fields:
        if f in ("parse_warnings", "casting_options"):
            actual, expected = record.get(f, []), row["after"].get(f, [])
        else:
            actual, expected = record[f], row["after"][f]
        assert actual == expected, (key, f, "raw native rules differ", actual, expected)
    assert record.get("metadata", {}).get("confirmed_misparse") is None, (key, "unexpected marker")
    assert row.get("clear_confirmed_misparse") == ("condition_wrong" if key == "summoner's sending" else None), key
    print(f"PASS raw identity and six rule fields: {key}")
