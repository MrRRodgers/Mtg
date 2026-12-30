#!/usr/bin/env bash
# Isolated review only: no publishing, no tracked manifest change.
set -euo pipefail
if [[ $# -ne 4 ]]; then
  echo "Usage: $0 AtomicCards.json expected-atomic-sha256 pinned-card-data.json empty-review-dir" >&2
  exit 2
fi
atomic="$(realpath "$1")"
atomic_sha="$2"
base="$(realpath "$3")"
out="$(realpath -m "$4")"
[[ "$atomic_sha" =~ ^[0-9a-f]{64}$ ]]
test -s "$atomic"
test -s "$base"
mkdir -p "$out"
test -z "$(ls -A "$out")"
printf '%s  %s\n' "$atomic_sha" "$atomic" | sha256sum --check
printf '%s  %s\n' '18cd98e658b6572c8069ddf439abe51f986f00cf335485a03688a37392d25ca8' "$base" | sha256sum --check
git rev-parse HEAD > "$out/source-commit.txt"
sha256sum "$atomic" "$base" > "$out/input-sha256.txt"
# This is the actual production oracle-gen CLI; multiple explicit names use |.
# No --write-subtypes or --provenance-out on this filtered read-only export.
cargo run --locked -p phase-engine --features cli --bin oracle-gen -- \
  --mtgjson "$atomic" --filter 'Laboratory Drudge|Call the Coppercoats' \
  --output "$out/generated-faces.json" 2>&1 | tee "$out/oracle-gen.log"
python scripts/commander-card-data-patch.py candidate \
  --base "$base" --generated "$out/generated-faces.json" \
  --key 'laboratory drudge' --key 'call the coppercoats' \
  --output "$out/generated-candidate.json"
python - "$out/generated-faces.json" "$out/generated-candidate.json" <<'PY'
import json,sys
faces=json.load(open(sys.argv[1])); manifest=json.load(open(sys.argv[2]))
keys={'laboratory drudge','call the coppercoats'}
assert set(faces)==keys, f'Unexpected generated faces: {set(faces)}'
assert len(manifest['patches'])==2
assert {p['key'] for p in manifest['patches']}==keys
for p in manifest['patches']:
    key=p['key']
    assert p['identity']['scryfall_oracle_id']
    assert p['after'].get('parse_warnings',[]) == [], key
    def unsupported(value):
        if isinstance(value,dict):
            return value.get('type')=='Unimplemented' or any(map(unsupported,value.values()))
        if isinstance(value,list):
            return any(map(unsupported,value))
        return False
    assert not unsupported(p['after']),key
    print(json.dumps({'key': key,'identity':p['identity'],'after':p['after']},ensure_ascii=False))
PY
# Strict Rust comparison of all six fields and typed Drudge resolution condition;
# Coppercoats must additionally equal the experimentally verified exact fields.
COMMANDER_FRESH_REVIEWED_MANIFEST="$out/generated-candidate.json" \
  cargo test --locked -p phase-parser --test commander_fresh_engine_reviewed -- --nocapture \
  2>&1 | tee "$out/native-equality.log"
grep -Fq '1 passed; 0 failed' "$out/native-equality.log"
sha256sum "$out/generated-faces.json" "$out/generated-candidate.json" \
  "$out/native-equality.log" > "$out/output-sha256.txt"
echo 'EXPORT REVIEW ONLY: actual fresh WASM gameplay and save compatibility remain required.'
