"""Identify candidate parser improvements, never publish them.

Only exact-identity, actually changed rules of formerly unsupported faces are
copied into a scratch comparison database. Real behavior tests and review are
required before promoting any repair; coverage diagnostics alone are not proof.
"""
import argparse
from collections import Counter
import importlib.util
import json
from pathlib import Path

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", required=True, type=Path)
    parser.add_argument("--generated", required=True, type=Path)
    parser.add_argument("--baseline", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args=parser.parse_args()
    spec=importlib.util.spec_from_file_location("patch",Path(__file__).with_name("commander-card-data-patch.py"))
    patch=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(patch)
    old,old_hash=patch.read(args.live)
    new,new_hash=patch.read(args.generated)
    baseline=json.loads(args.baseline.read_text())
    unsupported={c["name"] for c in baseline["catalog"]["unsupported"]}
    candidates=[]
    skipped=Counter()
    for key,face in old.items():
        if face["name"] not in unsupported:
            continue
        if key not in new:
            skipped["not_in_export"]+=1
            continue
        try:
            manifest=patch.candidate_manifest(old,new,[key],old_hash,new_hash)
        except (KeyError,ValueError) as exc:
            skipped[str(exc).split(" for ")[0]]+=1
            continue
        candidates.append(manifest["patches"][0])
    manifest={"schema":1,"review_base_sha256":old_hash,"generated_export_sha256":new_hash,"patches":candidates}
    args.out.mkdir(parents=True,exist_ok=True)
    (args.out/"candidate-manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+"\n")
    (args.out/"candidate-comparison.json").write_text(json.dumps(patch.apply_manifest(old,manifest),ensure_ascii=False,separators=(",",":")))
    print(json.dumps({"candidate_faces":len(candidates),"skipped":dict(skipped),"examples":[p["key"] for p in candidates[:30]]},indent=2))

if __name__=="__main__":
    main()
