#!/usr/bin/env python3
"""v7 selected masters: use canonical v5 overkill functions at exact v6 size.

Raw candidates and high-resolution workspaces stay ignored. Only the final
WebP products and review evidence are eligible for a later promotion.
"""
from __future__ import annotations
import argparse, importlib.util, json, os, sys, time
from pathlib import Path
import numpy as np
from PIL import Image
ROOT=Path(__file__).resolve().parents[2]
WB=ROOT/"packages/site/assets/workbench/lucy"
TARGETS={"zero":((1617,2160),(1078,1440)),"heaven":((1617,2160),(1078,1440)),"ultra":((1531,2160),(1020,1440))}
JOBS={"zero":"GEN-V7-ZERO-B","heaven":"GEN-V7-HEAVEN-B","ultra":"GEN-V7-ULTRA-C"}
spec=importlib.util.spec_from_file_location("canonical_overkill",ROOT/"scripts/assets/lucy-v5-overkill-export.py")
v5=importlib.util.module_from_spec(spec);spec.loader.exec_module(v5)
matte_spec=importlib.util.spec_from_file_location("matte_guard",ROOT/"scripts/assets/lucy-matte-guard.py")
matte=importlib.util.module_from_spec(matte_spec);matte_spec.loader.exec_module(matte)
Lanczos=Image.Resampling.LANCZOS

def png_data(image):
    return np.array(image.convert("RGBA"),dtype=np.uint8)
def canonical_resize_alpha(source,target):
    return np.array(source.getchannel("A").resize(target,Lanczos),dtype=np.uint8)
def encode(state,source,rgba,output,quality,dest,kind):
    # v5's encode_prism_safe handles any *new* threshold crossings caused by
    # resampling/codec, preserves exact alpha, and fails closed after seven tries.
    subject=Image.fromarray(rgba)
    master=dest/f"{kind}-master.png"
    decoded,constrained=v5.encode_prism_safe(subject,source,master,output,quality)
    if not np.array_equal(rgba[:,:,3],decoded[:,:,3]):raise RuntimeError("alpha mismatch")
    regions=matte.load_regions(WB/JOBS[state]/"semantic-regions.json",subject.width,subject.height)
    # The resized approved CLEAN reference owns inherited prismatic colors.
    reference=png_data(source.resize(subject.size,Lanczos))
    guard=matte.audit(decoded,regions,source_native_prism=True,prism_reference=reference)
    v5.write_audits(Image.fromarray(decoded),dest/f"{kind}-audit")
    report={"output":str(output.relative_to(ROOT)),"dimensions":list(subject.size),"bytes":output.stat().st_size,
      "sha256":v5.sha256(output),"alpha":v5.alpha_metrics(decoded[:,:,3]),"alpha_equals_resampled_source":True,
      "prism_constraint":constrained,"matte":guard}
    (dest/f"{kind}-report.json").write_text(json.dumps(report,indent=2)+"\n")
    if not guard["pass"]:
        raise RuntimeError(f"decoded matte guard failed for {state} {kind}: {guard['checks']}")
    return report

def run(state,session,provider,quality):
    job=WB/JOBS[state]; dest=job/"overkill"; dest.mkdir(exist_ok=True)
    # Ultra uses the isolated figure. The sword haze remains a separate
    # optional animation/design layer and is not baked into the painting.
    selected=job/"selected"/("figure-audited.png" if state=="ultra" else "matte-audited.png")
    raw_report=job/"selected"/("figure-report.json" if state=="ultra" else "matte-report.json")
    if not json.loads(raw_report.read_text())["pass"]:raise RuntimeError(f"{state} source matte failed")
    source=Image.open(selected).convert("RGBA"); rgba=png_data(source)
    target,small=TARGETS[state]
    work=(target[0]*2,target[1]*2)
    rgb=v5.extend_transparent_rgb(rgba[:,:,:3].astype(np.float32)/255,rgba[:,:,3].astype(np.float32)/255)
    y,cb,cr=v5.rgb_to_ycbcr(rgb); del rgb
    print(f"[{state}] native {source.size}, ArtCNN 2x cascade",flush=True)
    # Unlike v5, target dimensions are not necessarily exactly 2x source.
    # Run both oracle passes at native size then map the luma oracle to the
    # exact 4x target workspace (2x the intended v6 canvas).
    y2=v5.artcnn_2x(y,session)
    print(f"[{state}] 2x complete",flush=True)
    y4=v5.artcnn_2x(y2,session);del y2
    n4=v5.resize_channel(y4,work);del y4
    base=v5.resize_channel(y,work);residual=n4-base;del n4
    stats={"gain":v5.RESIDUAL_GAIN,"clip":v5.RESIDUAL_LIMIT,"mean_absolute":float(np.abs(residual).mean()),"maximum_absolute":float(np.abs(residual).max()),"p99_absolute":float(np.quantile(np.abs(residual),.99))}
    enhanced=np.clip(base+np.clip(residual,-v5.RESIDUAL_LIMIT,v5.RESIDUAL_LIMIT)*v5.RESIDUAL_GAIN,0,1);del base,residual
    print(f"[{state}] tiled 16x -> 4x -> 2x",flush=True)
    final_y=np.clip(v5.overkill_collapse(enhanced),0,1);del enhanced
    final_cb=v5.overkill_collapse(v5.resize_channel(cb,work))
    final_cr=v5.overkill_collapse(v5.resize_channel(cr,work))
    out=np.rint(v5.ycbcr_to_rgb(final_y,final_cb,final_cr)*255).astype(np.uint8)
    alpha=canonical_resize_alpha(source,target);out[alpha==0]=0
    high=np.dstack((out,alpha)); del out
    large=encode(state,source,high,dest/f"lucy-{state}.webp",quality,dest,"large")
    # small is a deterministic downsample of enhanced RGB, direct independent
    # alpha resizing from the approved native figure. Not a second neural pass.
    rgb_small=np.array(Image.fromarray(high[:,:,:3]).resize(small,Lanczos),dtype=np.uint8)
    alpha_small=canonical_resize_alpha(source,small)
    rgb_small[alpha_small==0]=0
    sm=encode(state,source,np.dstack((rgb_small,alpha_small)),dest/f"lucy-{state}-s.webp",quality,dest,"small")
    manifest={"state":state,"source":str(selected.relative_to(ROOT)),"source_sha256":v5.sha256(selected),"source_dimensions":list(source.size),"source_bytes":selected.stat().st_size,
    "mode":"overkill-hybrid adapted to v6 exact canvas","native_oracle_4x":[source.width*4,source.height*4],"numerical_workspace_16x":[work[0]*4,work[1]*4],"full_16x_frame_materialized":False,
    "detail_oracle":"ArtCNN R16F96 luma only, 2x cascade, face_enhance=false","model_sha256":v5.MODEL_SHA256,"runtime":{"python":sys.version.split()[0],"onnxruntime":v5.ort.__version__,"numpy":np.__version__,"pillow":Image.__version__,"cwebp":v5.cwebp_version(),"provider":provider},
    "luma":stats,"chroma":"BT.709 independent deterministic 4x and tiled collapse","alpha":"independent direct source Lanczos, exact decoded bytes verified","quality":quality,"outputs":[large,sm],"elapsed_seconds":None}
    (dest/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
    return manifest

def main():
    p=argparse.ArgumentParser();p.add_argument("--states",nargs="+",choices=TARGETS,default=list(TARGETS));p.add_argument("--quality",type=int,default=88);args=p.parse_args()
    v5.ort.disable_telemetry_events();v5.cwebp_version();v5.ensure_model();sess,provider=v5.make_session("cpu")
    for state in args.states:
        start=time.monotonic();m=run(state,sess,provider,args.quality);m["elapsed_seconds"]=round(time.monotonic()-start,2)
        dest=WB/JOBS[state]/"overkill";(dest/"manifest.json").write_text(json.dumps(m,indent=2)+"\n")
        print(f"[{state}] done {m['elapsed_seconds']}s",flush=True)
if __name__=="__main__":main()
