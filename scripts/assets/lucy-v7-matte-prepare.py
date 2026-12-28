#!/usr/bin/env python3
"""Deterministic matte remediation of selected v7 Lucy raw masters.

Never writes raw.png. Ultra's optional sword-haze experiment retains the
painted figure RGB and constructs separately inspectable background aura.
"""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
WB = ROOT / "packages/site/assets/workbench/lucy"
SELECTED = {"zero":"B", "heaven":"B", "ultra":"C"}

def band(a, radius):
    return ndimage.binary_dilation(a == 0, iterations=radius) & (a > 0)

def clean(image):
    rgba = np.array(image.convert("RGBA"), dtype=np.uint8)
    orig = rgba.copy()
    a = rgba[:,:,3]
    a[a <= 2] = 0
    # Near-opaque pixels are effectively solid. Restore generator's 250..254
    # opacity ceiling without converting intentional semi-transparent smoke.
    a[a >= 250] = 255
    # The source has at most alpha 16 on its border. Remove only the tiny
    # outer 3 px and fade the following 4 px for a clean margin.
    h,w = a.shape
    distance = np.minimum(np.minimum(np.arange(h)[:,None], h-1-np.arange(h)[:,None]),
                          np.minimum(np.arange(w)[None,:], w-1-np.arange(w)[None,:]))
    a[:] = np.rint(a * np.clip((distance-2)/5,0,1)).astype(np.uint8)
    rgb = rgba[:,:,:3].astype(np.int16)
    edge = band(a,4) & (a<255)
    interior = band(a,2)
    r,g,b = rgb[:,:,0],rgb[:,:,1],rgb[:,:,2]
    green = edge & (g > r+30) & (g>b+30)
    green |= interior & (g>=140) & (r<=175)&(b<=175)&(g>=r+15)&(g>=b+8)
    magenta = edge & (r>170)&(b>170)&(g<100)
    rgba[:,:,1][green] = np.minimum(g[green], np.maximum(r[green],b[green])+5)
    rgba[:,:,1][magenta] = 100
    rgba[a==0,:3] = 0
    stats = {"alpha_zeroed":int(((orig[:,:,3]>0)&(a==0)).sum()),"alpha_hardened":int(((orig[:,:,3]<255)&(a==255)).sum()),
             "green_despilled":int(green.sum()),"magenta_despilled":int(magenta.sum()),"alpha_pixels_changed":int((orig[:,:,3]!=a).sum()),
             "max_alpha_delta":int(np.abs(a.astype(int)-orig[:,:,3].astype(int)).max()),
             "alpha_mass_delta_fraction":float((a.sum(dtype=float)-orig[:,:,3].sum(dtype=float))/orig[:,:,3].sum(dtype=float))}
    return Image.fromarray(rgba),stats

def zero_wash_protection(image, regions):
    rgba=np.array(image,dtype=np.uint8); rgb=rgba[:,:,:3].astype(float)/255
    a=rgba[:,:,3]
    y=rgb @ np.array([.2126,.7152,.0722])
    # CSS grayscale -> brightness -> contrast clips above this value.
    clip=(1+.03)/(1.55*1.06)
    h,w=a.shape
    masks=np.zeros((h,w),dtype=np.float32)
    yy,xx=np.mgrid[:h,:w]
    # Protect the head/face, including its surrounding hair. Smoothly fade
    # over the neck and ears; do not change body or underlying alpha.
    boxes={r["name"]:r["box"] for r in regions["regions"]}
    face=boxes["face-core"]; head=boxes["head"]
    cx=(head[0]+head[2])/2*w; cy=(head[1]+head[3])/2*h
    rx=max((head[2]-head[0])*w*.92,90); ry=max((head[3]-head[1])*h*.9,110)
    rr=np.sqrt(((xx-cx)/rx)**2+((yy-cy)/ry)**2)
    masks=np.clip((1.28-rr)/.42,0,1)
    # Compress luminance above 0.36 rather than clipping its details at
    # 0.627. Retain hue and original tonal ordering.
    target=np.where(y<=.36,y,.36+(y-.36)*.40)
    scale=np.where(y>1e-6,1-masks*(1-target/np.maximum(y,1e-6)),1)
    rgb*=scale[:,:,None]
    toned=np.dstack((np.rint(np.clip(rgb,0,1)*255).astype(np.uint8),a))
    yp=(toned[:,:,:3]/255.)@np.array([.2126,.7152,.0722])
    report={}
    for name in ("face-core","head","hair"):
        x1,y1,x2,y2=boxes[name]; sl=np.s_[round(y1*h):round(y2*h),round(x1*w):round(x2*w)]
        visible=a[sl]>=192
        report[name]={"before_clip_fraction":float((y[sl][visible]>=clip).mean()),"after_clip_fraction":float((yp[sl][visible]>=clip).mean())}
    return Image.fromarray(toned),report

def poly(draw, points):
    draw.polygon(points, fill=255)

def ultra_layered(image):
    # Pixel coordinates measured against C's original 1056 x 1489 canvas.
    # Broad masks deliberately protect existing character/katana pixels and
    # only attenuate outer ribbon-shaped aura. This cannot recover occluded art.
    W,H=image.size
    if (W,H)!=(1056,1489): raise ValueError("Ultra C mask is tied to original canvas")
    hard=Image.new("L",(W,H)); d=ImageDraw.Draw(hard)
    # Traced torso, sleeves, skirt, hands. Overlap at joints is intentional.
    poly(d,[(458,390),(493,383),(566,384),(603,394),(628,409),(670,442),(647,456),(676,519),(712,556),(757,567),(789,595),(801,623),(790,653),(788,672),(811,694),(831,729),(836,754),(810,771),(785,757),(766,731),(749,695),(738,667),(712,656),(693,645),(660,612),(635,576),(618,549),(614,582),(621,609),(594,634),(586,643),(619,657),(647,645),(681,649),(725,661),(747,703),(750,747),(730,777),(691,809),(655,827),(609,835),(545,824),(509,824),(455,817),(400,834),(360,816),(331,788),(307,753),(307,708),(331,672),(369,652),(403,650),(441,637),(455,609),(429,602),(429,579),(444,546),(435,522),(416,554),(383,593),(360,620),(321,648),(285,661),(274,681),(266,710),(251,744),(248,766),(222,771),(198,755),(203,723),(212,699),(234,663),(240,646),(238,618),(244,594),(272,567),(308,553),(344,525),(374,489),(402,456),(375,444),(399,417),(435,398)])
    # legs and feet: mild margin around actual silhouette, no invented pixels.
    poly(d,[(403,749),(484,768),(522,815),(521,902),(519,947),(506,994),(500,1054),(485,1138),(479,1194),(489,1241),(494,1290),(491,1334),(480,1362),(453,1362),(437,1340),(436,1295),(444,1244),(440,1202),(438,1160),(429,1111),(427,1042),(433,998),(448,953),(441,894),(417,837)])
    poly(d,[(530,785),(633,776),(639,822),(612,886),(587,944),(581,989),(591,1034),(592,1090),(573,1150),(556,1206),(543,1265),(549,1305),(542,1355),(541,1395),(531,1417),(513,1433),(487,1435),(480,1415),(479,1370),(494,1327),(497,1292),(507,1249),(510,1197),(509,1137),(511,1090),(508,1038),(515,994),(521,963),(516,905),(521,844)])
    # Full katana handles, tsuba, blade and tip; retain original steel.
    poly(d,[(274,670),(284,680),(260,733),(244,756),(247,778),(240,801),(212,817),(200,848),(171,921),(142,993),(115,1071),(95,1151),(80,1246),(72,1274),(56,1268),(53,1240),(57,1184),(72,1107),(92,1024),(118,947),(139,890),(171,816),(165,788),(181,765),(210,756),(235,701)])
    poly(d,[(750,681),(768,672),(786,696),(809,749),(831,762),(853,765),(869,787),(865,811),(884,858),(912,925),(936,993),(956,1065),(977,1140),(980,1211),(976,1265),(962,1276),(950,1247),(944,1197),(929,1139),(911,1080),(892,1019),(868,953),(842,886),(820,832),(794,813),(785,792),(789,775),(766,729)])
    # Head, face, neck and main hair. Avoid collecting large disconnected gold
    # curls by using the blue/purple optical hair core and a limited halo.
    poly(d,[(426,257),(478,230),(549,229),(610,259),(633,309),(632,358),(608,389),(578,404),(563,421),(498,420),(481,402),(462,395),(432,377),(420,340)])
    base=np.asarray(hard.filter(ImageFilter.GaussianBlur(4)),dtype=float)/255
    a=np.array(image,dtype=np.uint8)
    rgb=a[:,:,:3].astype(float)
    R,G,B=rgb[:,:,0],rgb[:,:,1],rgb[:,:,2]
    hair_shape=Image.new("L",(W,H)); hd=ImageDraw.Draw(hair_shape)
    poly(hd,[(302,205),(334,163),(371,111),(435,122),(476,90),(524,71),(564,26),(610,7),(640,35),(649,80),(629,121),(672,112),(694,166),(698,199),(748,212),(768,264),(732,316),(701,359),(659,405),(601,411),(570,390),(476,398),(416,411),(349,378),(308,337),(284,290)])
    allowed=np.asarray(hair_shape)>0
    blue=allowed & (a[:,:,3]>35) & ((B>R+7)|(B>G+17)) & (B>95)
    # Close small interior gaps in the blue hair; gold/white highlights in
    # its immediate neighborhood survive, disconnected gold smoke does not.
    nearness=ndimage.distance_transform_edt(~blue)
    hair=np.clip((27-nearness)/12,0,1) * (np.asarray(hair_shape.filter(ImageFilter.GaussianBlur(3)))/255)
    keep=np.maximum(base,hair)
    char=a.copy()
    char[:,:,3]=np.rint(a[:,:,3]*keep).astype(np.uint8)
    char[char[:,:,3]==0,:3]=0
    # Soft sword-originating volumetric haze: layered, non-repeating cloudy
    # density with substantial diffusion and no sharp ribbon edges.
    yy,xx=np.mgrid[:H,:W]
    rng=np.random.default_rng(7719)
    noise=np.zeros((H,W),float)
    for scale,gain in [(17,.45),(33,.3),(68,.25)]:
        small=rng.random((max(2,H//scale),max(2,W//scale)))
        n=np.asarray(Image.fromarray(small.astype(np.float32),mode="F").resize((W,H),Image.Resampling.BICUBIC))
        noise+=gain*np.clip(n,0,1)
    density=np.zeros((H,W))
    # diffuse cloud puffs following and blooming out beyond each blade
    for side in [-1,1]:
        for t in np.linspace(.04,.96,15):
            y=790+480*t
            x=(205-140*t) if side<0 else (830+140*t)
            spread=28+35*np.sin(t*np.pi)+18*t
            outward=side*(8+12*np.sin(2.3*np.pi*t)**2)
            cx=x+outward
            px=spread*1.30; py=spread*.87
            density+=.16*np.exp(-(((xx-cx)/px)**2+((yy-y)/py)**2)/2)
            density+=.09*np.exp(-(((xx-x)/27)**2+((yy-y)/38)**2)/2)
        # broader bloom at guard, tapering into surrounding void.
        cx=203 if side<0 else 833; cy=788
        density+=.20*np.exp(-(((xx-cx)/55)**2+((yy-cy)/66)**2)/2)
    edge_dist=np.minimum(np.minimum(xx,W-1-xx),np.minimum(yy,H-1-yy))
    fade=np.clip(edge_dist/70,0,1); fade=fade*fade*(3-2*fade)
    density=np.clip(density*(.28+1.33*noise)*fade,0,.66)
    haze_alpha=np.array(Image.fromarray(np.uint8(density*255)).filter(ImageFilter.GaussianBlur(12)),dtype=np.uint8)
    haze_alpha[haze_alpha<3]=0
    # Blend amber into buttery highlight while preserving dark voids.
    strength=np.clip(density/.60,0,1)
    hue=np.dstack((np.full_like(strength,255),165+80*strength,35+158*strength))
    aura=np.dstack((np.rint(hue).astype(np.uint8),haze_alpha))
    aura[haze_alpha==0,:3]=0
    figure=Image.fromarray(char); smoke=Image.fromarray(aura)
    combined=Image.alpha_composite(smoke,figure)
    return figure,smoke,combined,{"source_character_mask":"hand-traced guard/swords/body + nearby spectral hair core","manual_reference_only":True,"source_aura_occlusion_recoverable":False}

def main():
    p=argparse.ArgumentParser();p.add_argument("--states",nargs="+",choices=SELECTED,default=list(SELECTED));p.add_argument("--ultra-haze",action="store_true");args=p.parse_args()
    for state in args.states:
        job=WB/f"GEN-V7-{state.upper()}-{SELECTED[state]}"
        raw=Image.open(job/"raw.png").convert("RGBA")
        dest=job/"selected";dest.mkdir(exist_ok=True)
        subject,stats=clean(raw)
        if state=="zero":
            subject,tone=zero_wash_protection(subject,json.loads((job/"semantic-regions.json").read_text()))
            stats["zero_tone"]=tone
            subject,stats["post_tone_matte"]=clean(subject)
        if state=="ultra" and args.ultra_haze:
            figure,smoke,combined,info=ultra_layered(subject)
            figure,stats["isolated_figure_matte"]=clean(figure)
            smoke.save(dest/"sword-haze.png")
            figure.save(dest/"figure.png")
            combined,stats["haze_composite_matte"]=clean(Image.alpha_composite(smoke,figure))
            combined.save(dest/"haze-proposal.png")
            stats["haze_proposal"]=info
        subject.save(dest/"matte.png")
        stats["raw_sha256"]=hashlib.sha256((job/"raw.png").read_bytes()).hexdigest()
        (dest/"cleanup.json").write_text(json.dumps(stats,indent=2)+"\n")
        print(state,json.dumps(stats))
if __name__=="__main__":main()
