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
# What a lossy codec may leave under alpha 0. A block is 16 px and is predicted from the one beside it, so residue fades
# outwards: past one block it may be 4 of 255 at most, and past four there is none. (Measured on Ultra: 78 at her edge,
# 3 past 16 px, 1 past 24, none past 33. v6 carries full 255 there.) Anything stronger or further is not the codec's.
HIDDEN={"block":16,"strength":4,"reach":64}
# mean and 99th percentile of what the codec may change on her half-transparent rim, in 8-bit steps after compositing
RIM={"mean":4.0,"p99":24.0}

def png_data(image):
    return np.array(image.convert("RGBA"),dtype=np.uint8)
def canonical_resize_alpha(source,target):
    return np.array(source.getchannel("A").resize(target,Lanczos),dtype=np.uint8)
def encode_webp(png,output,quality):
    # v5's settings plus -exact: without it cwebp repaints empty blocks with a neighbour's colour, far away from her.
    v5.subprocess.run([v5.shutil.which("cwebp"),"-quiet","-exact","-q",str(quality),"-alpha_q","100","-m","6","-pass","10","-sharp_yuv","-mt",str(png),"-o",str(output)],check=True)
def settle(subject,source,master,output,quality,tries=16):
    """v5's encode_prism_safe, for edges that keep coming back. The detector, its thresholds and the exact-alpha rule are
    v5's own. What differs is where the correction goes: lossy WebP keeps one colour per 2x2 px, so a pixel cannot be
    corrected alone. Its block is, and every return of the same edge widens the correction by one step. RGB only."""
    reference=png_data(source.resize(subject.size,Lanczos))
    working,first=v5.constrain_prism(png_data(subject),reference)
    alpha=working[:,:,3].copy();grown=np.zeros(alpha.shape,np.uint8);counts=[]
    for attempt in range(1,tries+1):
        Image.fromarray(working).save(master,format="PNG",optimize=True);encode_webp(master,output,quality)
        decoded=png_data(Image.open(output))
        if not np.array_equal(decoded[:,:,3],alpha):raise RuntimeError(f"encoded WebP alpha is not byte-identical for {output.stem}")
        green,magenta=v5.prism_outliers(decoded,reference);counts.append(int(green.sum()+magenta.sum()))
        if not counts[-1]:
            return decoded,{"iterations":attempt,"constrained_pixels":first,"block_corrected_pixels":int((grown>0).sum()),"outliers_per_try":counts,"decoded_new_green_pixels":0,"decoded_new_magenta_pixels":0}
        for hit,sign in ((green,-1),(magenta,1)):
            if not hit.any():continue
            ys,xs=np.nonzero(hit);cell=np.zeros(alpha.shape,bool)
            for y,x in zip(ys//2*2,xs//2*2):cell[max(0,y-2):y+4,max(0,x-2):x+4]=True
            cell&=alpha>0;grown[cell]+=1
            # towards the grey of the same pixel, a fifth of the way for each return
            rgb=working[cell][:,:3].astype(np.float32);mean=rgb.mean(1,keepdims=True)
            working[cell,:3]=np.clip(np.rint(rgb+(mean-rgb)*np.minimum(1,.2*grown[cell][:,None])),0,255).astype(np.uint8)
    raise RuntimeError(f"WebP prism constraint did not converge for {output.stem}: {counts}")
def as_drawn(decoded):
    """The decoded file as the page receives it: `upload` in front/stage/gl.ts and
    every browser compositor premultiply, so colour under alpha 0 becomes zero."""
    seen=decoded.copy();seen[seen[:,:,3]==0,:3]=0
    return seen
def edge_error(decoded,master):
    """Worst case the codec can add to her outline: both pictures laid on white and
    on black, measured where alpha is fractional."""
    a=master[:,:,3:].astype(np.float32)/255;rim=(master[:,:,3]>0)&(master[:,:,3]<255)
    d=np.abs(decoded[:,:,:3].astype(np.float32)-master[:,:,:3].astype(np.float32))*a
    return {"mean":round(float(d[rim].mean()),3),"p99":round(float(np.quantile(d[rim],.99)),3)}
def encode(state,source,rgba,output,quality,dest,kind):
    subject=Image.fromarray(rgba)
    master=dest/f"{kind}-master.png"
    decoded,constrained=settle(subject,source,master,output,quality)
    if not np.array_equal(rgba[:,:,3],decoded[:,:,3]):raise RuntimeError("alpha mismatch")
    regions=matte.load_regions(WB/JOBS[state]/"semantic-regions.json",subject.width,subject.height)
    # The resized approved CLEAN reference owns inherited prismatic colors.
    reference=png_data(source.resize(subject.size,Lanczos))
    # 1. The guard, whole and unchanged, on the lossless picture the encoder is given.
    # Hidden RGB must be exactly zero there: this is where matte contamination would live.
    given=png_data(Image.open(master))
    strict=matte.audit(given,regions,source_native_prism=True,prism_reference=reference)
    if not strict["pass"]:raise RuntimeError(f"master matte guard failed for {state} {kind}: {strict['checks']}")
    # 2. Lossy WebP has no way to store "exactly zero" next to paint: its blocks ring into
    # alpha 0 (v5 and v6 ship 32k to 673k such pixels, all of it unreachable: see as_drawn). So the decoded file is judged in the form
    # it is drawn in, by the same guard, and what the codec adds is bounded on its own.
    drawn=matte.audit(as_drawn(decoded),regions,source_native_prism=True,prism_reference=reference)
    hidden=(decoded[:,:,3]==0)&decoded[:,:,:3].any(axis=2)
    away=v5.ndimage.distance_transform_edt(decoded[:,:,3]==0);far=away[hidden]
    beyond=decoded[:,:,:3].max(axis=2)[hidden&(away>HIDDEN["block"])]
    codec={"raw_hidden_rgb_pixels":int(hidden.sum()),"share_of_transparent":round(float(hidden.sum()/max(1,(decoded[:,:,3]==0).sum())),5),
      "farthest_from_paint_px":round(float(far.max()),2) if far.size else 0,"strongest_past_one_block":int(beyond.max()) if beyond.size else 0,"hidden_limits":HIDDEN,"rim_error_8bit":edge_error(decoded,given),"rim_limits":RIM}
    v5.write_audits(Image.fromarray(decoded),dest/f"{kind}-audit")
    checks={"master_guard":strict["pass"],"decoded_as_drawn_guard":drawn["pass"],
      "codec_residue_stays_at_the_edge":codec["farthest_from_paint_px"]<=HIDDEN["reach"] and codec["strongest_past_one_block"]<=HIDDEN["strength"],
      "codec_leaves_the_rim_alone":codec["rim_error_8bit"]["mean"]<=RIM["mean"] and codec["rim_error_8bit"]["p99"]<=RIM["p99"]}
    report={"output":str(output.relative_to(ROOT)),"dimensions":list(subject.size),"bytes":output.stat().st_size,
      "sha256":v5.sha256(output),"alpha":v5.alpha_metrics(decoded[:,:,3]),"alpha_equals_resampled_source":True,
      "prism_constraint":constrained,"checks":checks,"codec":codec,"matte_master":strict,"matte_decoded_as_drawn":drawn}
    (dest/f"{kind}-report.json").write_text(json.dumps(report,indent=2)+"\n")
    if not all(checks.values()):
        raise RuntimeError(f"decoded checks failed for {state} {kind}: {checks} {codec}")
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
    # The neural pass takes minutes and the encoder seconds: its result is kept until the source or this recipe changes.
    recipe=v5.hashlib.sha256((v5.sha256(selected)+v5.MODEL_SHA256+repr((target,small,v5.RESIDUAL_GAIN,v5.RESIDUAL_LIMIT,"shown-before-clear"))).encode()).hexdigest()
    kept=dest/"consolidated.npz"
    if kept.exists() and str(np.load(kept)["recipe"])==recipe:
        k=np.load(kept);high,low,stats=k["large"],k["small"],json.loads(str(k["stats"]))
    else:
        high,low,stats=consolidate(state,session,source,rgba,target,small)
        np.savez(kept,recipe=recipe,large=high,small=low,stats=json.dumps(stats))
    work=(target[0]*2,target[1]*2)
    large=encode(state,source,high,dest/f"lucy-{state}.webp",quality,dest,"large")
    sm=encode(state,source,low,dest/f"lucy-{state}-s.webp",quality,dest,"small")
    manifest={"state":state,"source":str(selected.relative_to(ROOT)),"source_sha256":v5.sha256(selected),"source_dimensions":list(source.size),"source_bytes":selected.stat().st_size,
    "mode":"overkill-hybrid adapted to v6 exact canvas","native_oracle_4x":[source.width*4,source.height*4],"numerical_workspace_16x":[work[0]*4,work[1]*4],"full_16x_frame_materialized":False,
    "detail_oracle":"ArtCNN R16F96 luma only, 2x cascade, face_enhance=false","model_sha256":v5.MODEL_SHA256,"runtime":{"python":sys.version.split()[0],"onnxruntime":v5.ort.__version__,"numpy":np.__version__,"pillow":Image.__version__,"cwebp":v5.cwebp_version(),"provider":provider},
    "luma":stats,"chroma":"BT.709 independent deterministic 4x and tiled collapse","alpha":"independent direct source Lanczos, exact decoded bytes verified","quality":quality,"outputs":[large,sm],"elapsed_seconds":None}
    (dest/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
    return manifest

def consolidate(state,session,source,rgba,target,small):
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
    alpha=canonical_resize_alpha(source,target);shown=out.copy();shown[alpha==0]=0
    high=np.dstack((shown,alpha)); del shown
    # small is a deterministic downsample of enhanced RGB, direct independent
    # alpha resizing from the approved native figure. Not a second neural pass.
    # Taken before the hidden colour is cleared, or black would bleed into her outline.
    rgb_small=np.array(Image.fromarray(out).resize(small,Lanczos),dtype=np.uint8);del out
    alpha_small=canonical_resize_alpha(source,small)
    rgb_small[alpha_small==0]=0
    return high,np.dstack((rgb_small,alpha_small)),stats

def main():
    p=argparse.ArgumentParser();p.add_argument("--states",nargs="+",choices=TARGETS,default=list(TARGETS));p.add_argument("--quality",type=int,default=88);args=p.parse_args()
    v5.ort.disable_telemetry_events();v5.cwebp_version();v5.ensure_model();sess,provider=v5.make_session("cpu")
    for state in args.states:
        start=time.monotonic();m=run(state,sess,provider,args.quality);m["elapsed_seconds"]=round(time.monotonic()-start,2)
        dest=WB/JOBS[state]/"overkill";(dest/"manifest.json").write_text(json.dumps(m,indent=2)+"\n")
        print(f"[{state}] done {m['elapsed_seconds']}s",flush=True)
if __name__=="__main__":main()
