#!/usr/bin/env bash
# REVIEW ONLY: no tracked manifest changes or distribution.
set -euo pipefail
mode="$1"; out="$(realpath -m "$2")"
mkdir -p "$out"
: "${GH_TOKEN:?read-only Actions token required}"
fetch_zip() {
  local id="$1" sha="$2" path="$3"
  curl -fL --retry 4 -H "Authorization: Bearer $GH_TOKEN" -H 'Accept: application/vnd.github+json' \
    "https://api.github.com/repos/MrRRodgers/Mtg/actions/artifacts/$id/zip" -o "$path"
  printf '%s  %s\n' "$sha" "$path" | sha256sum --check
}
fetch_base() {
  curl -fL --retry 4 'https://data.phase-rs.dev/card-data-18cd98e658b6572c.json' -o "$out/base.json"
  printf '%s  %s\n' '18cd98e658b6572c8069ddf439abe51f986f00cf335485a03688a37392d25ca8' "$out/base.json" | sha256sum --check
}
if [[ "$mode" == export ]]; then
  fetch_zip 18249840927 d3d48835676585c463bb6c4a498b3cbb9b610194d818fb382cd2c9b41cb95264 "$out/atomic.zip"
  mkdir "$out/atomic"
  unzip -q "$out/atomic.zip" -d "$out/atomic"
  atomic="$out/atomic/AtomicCards.json"
  atomic_sha="$(cat "$out/atomic/atomic.sha256")"
  [[ "$atomic_sha" =~ ^[0-9a-f]{64}$ ]]
  printf '%s  %s\n' "$atomic_sha" "$atomic" | sha256sum --check
  fetch_base
  mkdir "$out/proof"
  git rev-parse HEAD > "$out/proof/source-commit.txt"
  printf '%s\n' "$atomic_sha" > "$out/proof/atomic.sha256"
  cargo run --locked -p phase-engine --features cli --bin oracle-gen -- \
    --mtgjson "$atomic" --filter 'Wildfire Devils' --output "$out/proof/generated-faces.json" \
    2>&1 | tee "$out/proof/oracle-gen.log"
  python scripts/commander-card-data-patch.py candidate --base "$out/base.json" \
    --generated "$out/proof/generated-faces.json" --key 'wildfire devils' --output "$out/proof/generated-candidate.json"
  COMMANDER_WILDFIRE_REVIEWED_MANIFEST="$out/proof/generated-candidate.json" \
    cargo test --locked -p phase-parser --test commander_wildfire_reviewed -- --nocapture 2>&1 | tee "$out/proof/native-equality.log"
  grep -Fq '1 passed; 0 failed' "$out/proof/native-equality.log"
  cargo test --locked -p phase-parser --lib wildfire_devils_explicitly_binds_random_players_graveyard_choice 2>&1 | tee "$out/proof/parser.log"
  grep -Fq '1 passed; 0 failed' "$out/proof/parser.log"
  cargo test --locked -p phase-engine --features test-support --lib explicit_chosen_player_resolution_zone_choice_follows_actor_without_rewriting_legacy 2>&1 | tee "$out/proof/engine.log"
  grep -Fq '1 passed; 0 failed' "$out/proof/engine.log"
  (cd "$out/proof"; sha256sum generated-faces.json generated-candidate.json source-commit.txt atomic.sha256 > output-sha256.txt)
elif [[ "$mode" == prepare ]]; then
  fetch_base
  proof="$(realpath "$3")"
  test "$(cat "$proof/source-commit.txt")" = "$(git rev-parse HEAD)"
  (cd "$proof"; sha256sum --check output-sha256.txt)
  python scripts/commander-card-data-patch.py candidate --base "$out/base.json" \
    --generated "$proof/generated-faces.json" --key 'wildfire devils' --output "$out/regenerated-candidate.json"
  cmp "$proof/generated-candidate.json" "$out/regenerated-candidate.json"
  python - "$out" "$proof" <<'PY'
import json,pathlib,sys
o,proof=map(pathlib.Path,sys.argv[1:])
read=lambda p:json.load(open(p))
key='wildfire devils'
fields=('abilities','triggers','static_abilities','replacements','parse_warnings','casting_options')
candidate=read(o/'regenerated-candidate.json')
expected=read('crates/phase-parser/tests/commander_wildfire_expected.json')
assert candidate['patches']==[expected]
faces=read(proof/'generated-faces.json')
assert set(faces)=={key}
assert faces[key].get('metadata',{}).get('confirmed_misparse') is None
for f in fields:
    assert faces[key].get(f,[])==expected['after'].get(f,[]),f
assert faces[key].get('parse_warnings',[])==[]
assert '"type":"Unimplemented"' not in json.dumps(faces[key],separators=(',',':'))
prior=read('scripts/commander-reviewed-rules.json')
assert key not in {p['key'] for p in prior['patches']}
prior['patches'].append(expected)
(o/'new-manifest.json').write_text(json.dumps(prior,ensure_ascii=False,indent=2)+'\n')
PY
  for name in prior new; do
    manifest="$out/$name-manifest.json"
    [[ "$name" != prior ]] || manifest=scripts/commander-reviewed-rules.json
    file="$(python scripts/commander-card-data-patch.py apply --base "$out/base.json" --manifest "$manifest" --out-dir "$out/$name")"
    mv "$out/$name/$file" "$out/$name.json"
  done
  printf '%s  %s\n' '4f7e7a318b55022359070cf4f65c89bdd3401b74c26361643dead0f024bdef08' "$out/prior.json" | sha256sum --check
  python - "$out" <<'PY'
import json,pathlib,sys
o=pathlib.Path(sys.argv[1])
prior,new=[json.load(open(o/f'{name}.json')) for name in ('prior','new')]
k='wildfire devils'
assert prior.keys()==new.keys() and len(prior)==36409
assert {key for key in prior if prior[key]!=new[key]}=={k}
expected=json.load(open('crates/phase-parser/tests/commander_wildfire_expected.json'))
assert prior[k]['metadata']['confirmed_misparse']=='wrong_player'
want={**prior[k],**expected['after'],'metadata':{k:v for k,v in prior[k]['metadata'].items() if k!='confirmed_misparse'}}
assert new[k]==want
PY
  (cd "$out"; sha256sum prior.json new.json > db-sha256.txt)
  fetch_zip 18257301065 9c0a959edcd1df7bc6b20549dceb800439f2ceec2b57f9622f70734b9c3fea9a "$out/old-engine.zip"
  mkdir "$out/old-engine"
  unzip -q "$out/old-engine.zip" -d "$out/old-engine"
  mapfile -t old_js < <(find "$out/old-engine" -type f -name engine_wasm.js)
  mapfile -t old_wasm < <(find "$out/old-engine" -type f -name engine_wasm_bg.wasm)
  [[ ${#old_js[@]} == 1 && ${#old_wasm[@]} == 1 ]]
  printf '%s  %s\n' 'cedcdfe4e1709d19ce4072cb9cd4dad51f21a8a77c2388e57f90a0ff5dcace7c' "${old_js[0]}" | sha256sum --check
  printf '%s  %s\n' 'f7a9e88f4813d6da6750cd5903d378e46de0632b3b27b4249557fb1b72e95e24' "${old_wasm[0]}" | sha256sum --check
  cp "${old_js[0]}" "$out/old-engine.mjs"
  mv "${old_wasm[0]}" "$out/old-engine.wasm"
else
  echo "Unknown mode: $mode" >&2; exit 2
fi
