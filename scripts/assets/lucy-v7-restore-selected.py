#!/usr/bin/env python3
"""Verify and restore the owner-selected Lucy workbench checkpoint; never promote."""
from pathlib import Path
import argparse, hashlib, json, zipfile
ROOT=Path(__file__).resolve().parents[2]
WB=ROOT/"packages/site/assets/workbench/lucy"
INPUTS=ROOT/"docs/lucy/production/runs/v7-candidates/selected-export-inputs.json"
FILES={
    "GEN-V7-ZERO-B": {"Zero-B/selected.png":"selected/matte-audited.png"},
    "GEN-V7-HEAVEN-B": {"Heaven-B/selected.png":"selected/matte-audited.png"},
    "GEN-V7-ULTRA-C": {"Ultra-C/raw.png":"raw.png","Ultra-C/figure.png":"selected/figure-audited.png","Ultra-C/sword-haze.png":"selected/sword-haze.png","Ultra-C/haze-proposal.png":"selected/haze-audited.png"},
}
def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("checkpoint",type=Path);a=ap.parse_args()
    if hashlib.sha256(a.checkpoint.read_bytes()).hexdigest()!="d1b6b3035cdbdd2ee733eecde710881c9ee67d64cb25183a90c95f13ef01dc50":raise ValueError("checkpoint SHA256 mismatch")
    expected=json.loads(INPUTS.read_text())
    with zipfile.ZipFile(a.checkpoint) as z:
        signed=json.loads(z.read("SHA256.json"))
        if not all(isinstance(v,dict) and "sha256" in v and "bytes" in v for v in signed.values()):raise ValueError("invalid SHA256 manifest")
        checked={}
        for job,files in FILES.items():
            for src,dst in files.items():
                data=z.read(src)
                if hashlib.sha256(data).hexdigest()!=signed[src]["sha256"] or len(data)!=signed[src]["bytes"]:raise ValueError(f"SHA256 mismatch for {src}")
                checked[WB/job/dst]=data
            report=expected[job]["source_report"]
            if report.get("pass") is not True:raise ValueError(f"matte report not passing for {job}")
            name="figure" if job.endswith("ULTRA-C") else "matte"
            checked[WB/job/"semantic-regions.json"]=(json.dumps(expected[job]["semantic_regions"],indent=2)+"\n").encode()
            checked[WB/job/"selected"/f"{name}-report.json"]=(json.dumps(report,indent=2)+"\n").encode()
        for path,data in checked.items():
            if path.exists() and path.read_bytes()!=data:raise FileExistsError(f"refusing to replace {path}")
        for path,data in checked.items():
            path.parent.mkdir(parents=True,exist_ok=True)
            if not path.exists():path.write_bytes(data)
    print("Verified selected PNGs and export inputs; run backup-lucy-pngs.sh before export.")
if __name__=="__main__":main()
