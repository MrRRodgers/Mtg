#!/usr/bin/env bash
# Isolated review only. Existing tracked reviewed manifest stays untouched.
set -euo pipefail
out="$(realpath -m "$1")"
mkdir -p "$out"
: "${GH_TOKEN:?read-only Actions token required}"
fetch_zip() {
  local id="$1" sha="$2" path="$3"
  curl -fL --retry 4 -H "Authorization: Bearer $GH_TOKEN" \
    -H 'Accept: application/vnd.github+json' \
    "https://api.github.com/repos/MrRRodgers/Mtg/actions/artifacts/$id/zip" -o "$path"
  printf '%s  %s\n' "$sha" "$path" | sha256sum --check
}
fetch_zip 18249912011 09ec31f2caf6b505c24d5eebadf1a2c7e47d62f1ea0f0eb164f286865a32ec7d "$out/export.zip"
mkdir -p "$out/export"
unzip -q "$out/export.zip" -d "$out/export"
test "$(cat "$out/export/source-commit.txt")" = 'c7fed80b257af05c3bebe277b468bb5a9c5987ac'
# File names on prior runner were absolute, so rebind to this verified ZIP path.
(cd "$out/export"; sed -E 's@  .*/@  @' output-sha256.txt | sha256sum --check)
curl -fL --retry 4 'https://data.phase-rs.dev/card-data-18cd98e658b6572c.json' -o "$out/base.json"
printf '%s  %s\n' '18cd98e658b6572c8069ddf439abe51f986f00cf335485a03688a37392d25ca8' "$out/base.json" | sha256sum --check
python scripts/commander-card-data-patch.py candidate --base "$out/base.json" \
  --generated "$out/export/generated-faces.json" --key 'laboratory drudge' \
  --key 'call the coppercoats' --output "$out/regenerated-candidate.json"
cmp "$out/export/generated-candidate.json" "$out/regenerated-candidate.json"
git show bb38be844f6e9c4569495e697cc62d555b9beeee:scripts/commander-reviewed-rules.json > "$out/old-manifest.json"
python - "$out" <<'PY'
import copy,json,pathlib,sys
o=pathlib.Path(sys.argv[1]); read=lambda p:json.load(open(p))
candidate=read(o/'regenerated-candidate.json')
log=read('crates/phase-parser/tests/commander_fresh_export_log_expected.json')
keys={'laboratory drudge','call the coppercoats'}
assert len(candidate['patches'])==2 and {p['key'] for p in candidate['patches']}==keys
assert [{k:p[k] for k in ('key','identity','after')} for p in candidate['patches']]==log
prior=read('scripts/commander-reviewed-rules.json')
old=read(o/'old-manifest.json')
for path,base,patches in [('new-manifest.json',prior,candidate['patches']),('old-copper-manifest.json',old,[p for p in candidate['patches'] if p['key']=='call the coppercoats'])]:
    m=copy.deepcopy(base)
    assert not {p['key'] for p in patches}&{p['key'] for p in base['patches']}
    m['patches'].extend(patches)
    (o/path).write_text(json.dumps(m,ensure_ascii=False,indent=2)+'\n')
PY
for name in old old-copper new; do
  file="$(python scripts/commander-card-data-patch.py apply --base "$out/base.json" --manifest "$out/$name-manifest.json" --out-dir "$out/$name")"
  mv "$out/$name/$file" "$out/$name.json"
done
printf '%s  %s\n' '6825dea1e7543f8724fa4d9c27ad0619a7694de1682ee836a90c280f22a15aae' "$out/old.json" | sha256sum --check
# Same current source definitions with and without new repairs: compare untouched
# identities and metadata against the production-derived previous parser manifest.
prior_file="$(python scripts/commander-card-data-patch.py apply --base "$out/base.json" --manifest scripts/commander-reviewed-rules.json --out-dir "$out/prior")"
mv "$out/prior/$prior_file" "$out/prior.json"
python - "$out" <<'PY'
import json,pathlib,sys
o=pathlib.Path(sys.argv[1]); a,b=[json.load(open(o/f'{name}.json')) for name in ('prior','new')]
assert a.keys()==b.keys() and len(a)>36000
assert {k for k in a if a[k]!=b[k]}=={'laboratory drudge','call the coppercoats'}
for key in ('laboratory drudge','call the coppercoats'):
    rule={'abilities','triggers','static_abilities','replacements','parse_warnings','casting_options'}
    assert {k:v for k,v in a[key].items() if k not in rule}=={k:v for k,v in b[key].items() if k not in rule}
PY
sha256sum "$out/"{old,old-copper,prior,new}.json > "$out/db-sha256.txt"
fetch_zip 18225529016 b69b48d6a6432139a93f4e4f8622113384eab1dd5f35ee4a79d7a71799d4fd33 "$out/old-wasm.zip"
mkdir -p "$out/old-wasm"
unzip -q "$out/old-wasm.zip" -d "$out/old-wasm"
cp "$out/old-wasm/engine_wasm.js" "$out/old-wasm/engine_wasm.mjs"
