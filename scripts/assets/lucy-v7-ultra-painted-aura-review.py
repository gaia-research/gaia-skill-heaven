#!/usr/bin/env python3
"""Align the three owner-authorized isolated painted VFX layers to Ultra C.

Never repaints the figure, never changes its opaque pixels. Raw generated
layers remain immutable, and only transparency/registration/fringe handling
is changed for review. Separate transparent effect outputs are not promoted.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import hashlib,json,importlib.util
import numpy as np
ROOT=Path(__file__).resolve().parents[2]
JOB=ROOT/'packages/site/assets/workbench/lucy/GEN-V7-ULTRA-C'
WB=JOB/'aura-painted'
OUT=ROOT/'docs/lucy/production/runs/v7-candidates'
SRC=JOB/'selected/figure-audited.png'
NAMES={'a':'Ember Veil','b':'Solar Bloom','c':'Golden Tempest'}
# x/y fit and opacity are chosen to leave glass fan negative space, with
# gradually more dense smoke. Mapping records all adjustments.
MAP={'a':{'size':(1018,1360),'offset':(19,88),'opacity':(.52,.41)},'b':{'size':(1004,1328),'offset':(26,110),'opacity':(.43,.42)},'c':{'size':(1024,1335),'offset':(16,110),'opacity':(.43,.46)}}
spec=importlib.util.spec_from_file_location('matte',ROOT/'scripts/assets/lucy-matte-guard.py');matte=importlib.util.module_from_spec(spec);spec.loader.exec_module(matte)
W,H=1056,1489
Y,X=np.mgrid[:H,:W]
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def smooth(x):x=np.clip(x,0,1);return x*x*(3-2*x)
def plate(im):
 b=Image.new('RGBA',im.size,(7,5,3,255));b.alpha_composite(im);return b.convert('RGB')
def main():
 figure=Image.open(SRC).convert('RGBA');f=np.array(figure);fs=sha(SRC);assert figure.size==(W,H)
 regions=matte.load_regions(JOB/'semantic-regions.json',W,H)
 sheet=Image.new('RGB',(3*528,806),(7,5,3));d=ImageDraw.Draw(sheet)
 report={}
 for i,(key,name) in enumerate(NAMES.items()):
  p=WB/key/'raw.png';raw=Image.open(p).convert('RGBA');params=MAP[key]
  # PIL's RGBA resampling uses premultiplied colors; no chroma matte invented.
  layer=Image.new('RGBA',(W,H));layer.paste(raw.resize(params['size'],Image.Resampling.LANCZOS),params['offset'])
  a=np.array(layer);rgb=a[:,:,:3].astype(float);oldalpha=a[:,:,3].astype(float)
  luma=rgb@np.array([.2126,.7152,.0722])
  # Suppress only excessive smoke opacity, retaining sharp luminous folds.
  # No blur, no filter of character art. Keep highlights more substantial.
  low,high=params['opacity'];tone=low+high*smooth((luma-127)/115)
  upper=smooth((Y-535)/76);border=smooth(np.minimum(np.minimum(X,W-1-X),np.minimum(Y,H-1-Y))/29)
  new_alpha=np.rint(oldalpha*tone*upper*border).astype(np.uint8);new_alpha[new_alpha<=2]=0
  # Despill low-opacity chroma noise only. Gold spectrum may be warm, but
  # red/yellow generator fringe artifacts are not a colored matte.
  low_band=(new_alpha>0)&(new_alpha<105)
  R,G,B=rgb[:,:,0],rgb[:,:,1],rgb[:,:,2]
  g0=G.copy();b0=B.copy()
  G[low_band]=np.clip(G[low_band],R[low_band]*.66,np.minimum(255,R[low_band]+8))
  B[low_band]=np.clip(B[low_band],G[low_band]*.37,np.minimum(255,G[low_band]+5))
  a[:,:,:3]=np.rint(rgb).astype(np.uint8);a[:,:,3]=new_alpha;a[new_alpha==0,:3]=0
  smoke=Image.fromarray(a,'RGBA')
  composite=Image.alpha_composite(smoke,figure);c=np.array(composite)
  # A weak new golden pixel can blend with an inherited cyan near-transparent
  # rim to make a new apparent green edge. Clear only the NEW effect pixel
  # at those measured crossing locations; never modify the character.
  cr,cg,cb=np.moveaxis(c[:,:,:3].astype(np.int16),-1,0)
  crossing=matte.interior_boundary_band(c[:,:,3]) & (cg>=140)&(cr<=175)&(cb<=175)&(cg>=cr+15)&(cg>=cb+8)&(a[:,:,3]>0)
  a[crossing]=0
  if np.any(crossing):
   smoke=Image.fromarray(a,'RGBA');composite=Image.alpha_composite(smoke,figure);c=np.array(composite)
  new_alpha=a[:,:,3]
  # Source matte is already audited; ensure opaque character never changes
  # and new alpha doesn't introduce background RGB/fringe.
  assert np.array_equal(c[f[:,:,3]==255],f[f[:,:,3]==255]);assert sha(SRC)==fs
  assert not np.any(new_alpha[:535]);assert not np.any(a[new_alpha==0,:3])
  assert not np.any(np.r_[new_alpha[0],new_alpha[-1],new_alpha[:,0],new_alpha[:,-1]])
  metrics=matte.audit(c,regions,source_native_prism=False,prism_reference=None)
  dest=WB/key;ep=dest/'aura.png';cp=dest/'composite.png';smoke.save(ep);composite.save(cp)
  # Output review plates only; the runtime WebP engineering is Opus's job.
  prev=OUT/f'ultra-c-aura-painted-{key}.webp';plate(composite).save(prev,'WEBP',quality=92,method=6)
  thumb=plate(composite);thumb.thumbnail((528,744),Image.Resampling.LANCZOS);sheet.paste(thumb,(i*528,52))
  d.text((i*528+18,13),key.upper()+' - '+name,fill=(255,234,191),font=ImageFont.load_default(size=23))
  report[key]={'name':name,'raw_dimensions':list(raw.size),'raw_bytes':p.stat().st_size,'raw_sha256':sha(p),'figure_sha256':fs,'fit':params,'aura_sha256':sha(ep),'composite_sha256':sha(cp),'preview_sha256':sha(prev),'glass_reserved_pixels_with_aura':int((new_alpha[:535]>0).sum()),'opaque_figure_pixels_unchanged':int((f[:,:,3]==255).sum()),'new_effect_pixels_cleared_for_boundary_crossing':int(crossing.sum()),'extreme_chroma_corrected_pixels':int(np.count_nonzero((G!=g0)|(B!=b0))),'aura_alpha_positive':int((new_alpha>0).sum()),'matte_composite':metrics}
  print(key,raw.size,'alpha support',report[key]['aura_alpha_positive'],'composite matte',metrics['pass'],{k:v for k,v in metrics['checks'].items() if not v},flush=True)
 sheet.save(OUT/'ultra-c-aura-painted-comparison.webp','WEBP',quality=92,method=6)
 (OUT/'ultra-c-aura-painted-report.json').write_text(json.dumps(report,indent=2)+'\n')
if __name__=='__main__':main()
