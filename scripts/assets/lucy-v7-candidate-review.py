#!/usr/bin/env python3
"""Preselection QA: raw-source comparisons only, never promotes any art."""
from pathlib import Path
import hashlib, json, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
ROOT = Path(__file__).resolve().parents[2]
PACK = ROOT / 'packages/site/src/front/pack-v6'
WB = ROOT / 'packages/site/assets/workbench/lucy'
OUT = ROOT / 'docs/lucy/production/runs/v7-candidates'
OUT.mkdir(exist_ok=True, parents=True)
# Boxes are deliberately within each visible semantic part, normalized on the
# original v6 canvas. Wings are renderer-owned in Heaven/Ultra; Zero has none.
REGIONS = {
 'zero': {
  'face-core': [.36,.225,.48,.271], 'head':[.31,.11,.53,.28],
  'hair':[.29,.07,.47,.205], 'torso':[.40,.36,.55,.55],
  'left-arm-hand':[.30,.56,.36,.61], 'right-arm-hand':[.53,.594,.59,.642],
  'left-leg-foot':[.16,.83,.26,.90], 'right-leg-foot':[.71,.877,.80,.902],
  'weapons':[.66,.631,.89,.649]},
 'heaven': {
  'face-core':[.569,.237,.635,.265], 'head':[.55,.203,.662,.269],
  'hair':[.71,.103,.80,.20], 'torso':[.51,.322,.596,.377],
  'left-arm-hand':[.35,.101,.39,.13], 'right-arm-hand':[.84,.489,.879,.511],
  'left-leg-foot':[.192,.744,.22,.795], 'right-leg-foot':[.45,.597,.48,.63],
  'weapons':[.13,.025,.20,.047]},
 'ultra': {
  'face-core':[.365,.328,.435,.353], 'head':[.335,.295,.465,.36],
  'hair':[.45,.19,.56,.28], 'torso':[.46,.407,.53,.46],
  'left-arm-hand':[.14,.525,.18,.546], 'right-arm-hand':[.725,.22,.755,.242],
  'left-leg-foot':[.145,.867,.185,.9], 'right-leg-foot':[.49,.706,.52,.729],
  'weapons':[.84,.15,.865,.175], 'second-weapon':[.05,.68,.075,.705]}
}
def rgba(p): return Image.open(p).convert('RGBA')
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def mask(im): return np.asarray(im.getchannel('A')) >= 192
def bounds(m):
 y,x=np.where(m); h,w=m.shape
 return [round(float(v),5) for v in (x.min()/w,y.min()/h,(x.max()+1)/w,(y.max()+1)/h)]
def center(m):
 y,x=np.where(m); h,w=m.shape
 return [round(float(x.mean()/w),5),round(float(y.mean()/h),5)]
def comp(im, bg=(27,26,28)):
 plate=Image.new('RGBA',im.size,(*bg,255)); plate.alpha_composite(im); return plate.convert('RGB')
def filtered(im):
 ar=np.array(im,dtype=np.float32); l=ar[:,:,:3] @ np.array([.2126,.7152,.0722])
 l=np.clip(l*1.55,0,255); l=np.clip((l-127.5)*1.06+127.5,0,255)
 ar[:,:,:3]=l[:,:,None]
 return Image.fromarray(np.uint8(np.rint(ar)),'RGBA')
def filter_stats(im,box):
 w,h=im.size; crop=im.crop(tuple(round(v) for v in (box[0]*w,box[1]*h,box[2]*w,box[3]*h)))
 a=mask(crop); z=np.asarray(filtered(crop))[:,:,0][a]
 return {'clipped_white_pct':round(float((z==255).mean()*100),2),'gray_std':round(float(z.std()),2),'p10_p90':list(map(int,np.percentile(z,[10,90])))}
def overlay(ref,can):
 a,b=mask(ref),mask(can); rgb=np.zeros((*a.shape,3),np.uint8)
 rgb[:]=[27,26,28]; rgb[a&b]=[191,192,196]; rgb[a&~b]=[40,202,235]; rgb[b&~a]=[244,80,173]
 return Image.fromarray(rgb)
def thumb(im, width=450, height=600):
 im=im.copy(); im.thumbnail((width,height),Image.Resampling.LANCZOS)
 canvas=Image.new('RGB',(width,height),(27,26,28)); canvas.paste(im,((width-im.width)//2,(height-im.height)//2)); return canvas
def sheet(state,ref,can,metrics):
 W,H=450,600; title=34
 out=Image.new('RGB',(W*3,(H+title)*2),(27,26,28))
 d=ImageDraw.Draw(out)
 for i,(lab,im) in enumerate([('V6 / ORIGINAL',ref),('V7 / CANDIDATE A',can['A']),('V7 / CANDIDATE B',can['B'])]):
  d.text((i*W+12,10),lab,fill='white',font=ImageFont.load_default(size=19))
  out.paste(thumb(comp(im)),(i*W,title))
 for i,v in enumerate(['A','B']):
  m=metrics[v]; x=i*W
  d.text((x+12,H+title+10),f'Overlay {v}: IoU {m["iou"]:.2%}',fill='white',font=ImageFont.load_default(size=18))
  out.paste(thumb(overlay(ref,can[v])),(x,H+title*2))
 d.text((2*W+15,H+title+20),'ALPHA >= 192 / NO REGISTRATION FIT',fill='white',font=ImageFont.load_default(size=18))
 for y,color,t in [(H+title+65,(40,202,235),'V6 only'),(H+title+105,(244,80,173),'V7 only'),(H+title+145,(191,192,196),'Both')]:
  d.rectangle((2*W+15,y,2*W+38,y+23),fill=color); d.text((2*W+50,y),t,fill='white',font=ImageFont.load_default(size=19))
 if state=='zero':
  for i,(lab,im) in enumerate([('V6',ref),('A',can['A']),('B',can['B'])]):
   # Zoom face/hair from normalized region, so the wash's losses are visible.
   x0,y0,x1,y1=[.25,.035,.71,.34]; w,h=im.size
   crop=filtered(im).crop(tuple(round(v) for v in (x0*w,y0*h,x1*w,y1*h)))
   plate=thumb(comp(crop),142,290);out.paste(plate,(2*W+i*150,H+title+205))
   d.text((2*W+i*150+12,H+title+500),lab,fill='white',font=ImageFont.load_default(size=18))
  d.text((2*W+12,H+title+530),'Actual target wash: gray / 1.55 / 1.06',fill='white',font=ImageFont.load_default(size=17))
 path=OUT/f'{state}-comparison.webp';out.save(path,'WEBP',quality=90,method=6)
 return path
all_metrics=json.loads((OUT/'metrics.json').read_text()) if len(sys.argv)>1 and (OUT/'metrics.json').exists() else {}
for state,regions in REGIONS.items():
 if len(sys.argv)>1 and state!=sys.argv[1]:continue
 refpath=PACK/f'lucy-{state}.webp';ref=rgba(refpath)
 origmask=mask(ref); metrics={}; can={}
 if state=='zero':
  all_metrics['zero_v6_wash']={k:filter_stats(ref,regions[k]) for k in ('face-core','hair')}
 for variant in ('A','B'):
  job=f'GEN-V7-{state.upper()}-{variant}'; work=WB/job; raw=work/'raw.png'; im=rgba(raw)
  can[variant]=im.resize(ref.size,Image.Resampling.LANCZOS)
  a=mask(can[variant]); bb=bounds(a); rb=bounds(origmask); cc=center(a); rc=center(origmask)
  m={'job':job,'raw_size':list(im.size),'raw_bytes':raw.stat().st_size,'sha256':sha(raw),
    'backup_sha_match':sha(raw)==sha(ROOT/'lucy-masters-backup'/raw.relative_to(ROOT)),
    'reference_size':list(ref.size),'reference_sha256':sha(refpath),
    'iou':float(np.count_nonzero(a&origmask)/np.count_nonzero(a|origmask)),
    'bbox_v6':rb,'bbox_candidate':bb,'bbox_delta_pp':[round((x-y)*100,3) for x,y in zip(bb,rb)],
    'centroid_delta_pp':[round((x-y)*100,3) for x,y in zip(cc,rc)]}
  if state=='zero':m['wash']={k:filter_stats(can[variant],regions[k]) for k in ('face-core','hair')}
  sem=[{'name':k,'box':box,'minimum_alpha_128_fraction':.35 if k!='hair' else .15} for k,box in regions.items()]
  sem.append({'name':'wings','box':[0,0,1,1],'expected':'canonically-absent' if state=='zero' else 'source-external','reason':'No wings or shards in Zero' if state=='zero' else 'Immutable separate stage glass wing pack; not in painting'})
  (work/'semantic-regions.json').write_text(json.dumps({'regions':sem},indent=2)+'\n')
  # Strict raw gate. No inherited-prism exception for unapproved candidates.
  cmd=[sys.executable,str(ROOT/'scripts/assets/lucy-matte-guard.py'),'--input',str(raw),'--output',str(work/'intermediate/alpha.png'),'--audit-dir',str(work/'audit'),'--report',str(work/'matte-report.json'),'--regions',str(work/'semantic-regions.json'),'--candidate',job,'--force']
  result=subprocess.run(cmd,capture_output=True,text=True)
  report=json.loads((work/'matte-report.json').read_text()); a_metrics=report.get('metrics',{})
  m['matte_pass']=report['pass'];m['matte_failed_checks']=[k for k,v in a_metrics.get('checks',{}).items() if not v]
  m['alpha_counts']={k:a_metrics.get(k) for k in ['transparent_pixels','opaque_pixels','fractional_alpha_pixels','border_foreground_pixels','strong_green_exterior_pixels','strong_magenta_exterior_pixels','strong_green_interior_boundary_pixels']}
  m['failed_semantic_regions']=[p['name'] for p in a_metrics.get('semantic_regions',[]) if not p['pass']]
  m['face_alpha192_fraction']=next((p['alpha_192_fraction'] for p in a_metrics.get('semantic_regions',[]) if p['name']=='face-core'),None)
  m['face_median_alpha']=next((p['median_nonzero_alpha'] for p in a_metrics.get('semantic_regions',[]) if p['name']=='face-core'),None)
  metrics[variant]=m
  print(job,json.dumps(m))
  # The guard creates PNG intermediates and audits even on a rejected run.
  subprocess.run([str(ROOT/'scripts/assets/backup-lucy-pngs.sh')],cwd=ROOT,check=True,stdout=subprocess.DEVNULL)
 all_metrics[state]=metrics
 sheet(state,ref,can,metrics)
(OUT/'metrics.json').write_text(json.dumps(all_metrics,indent=2)+'\n')
