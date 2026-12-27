#!/usr/bin/env python3
"""Three deterministic, sword-linked smoke layers on the immutable Ultra C figure.

No repaint, model call, or write to source figure. Variants are selection-only.
Silhouette, hands, steel, and eye state stay untouched; upper flanks reserve the
glass wing fan from the canonical Ultra stage. Separate RGBA layers stay ignored.
"""
import hashlib, json
from pathlib import Path
import numpy as np
from scipy import ndimage
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT=Path(__file__).resolve().parents[2]
JOB=ROOT/'packages/site/assets/workbench/lucy/GEN-V7-ULTRA-C'
OUT=ROOT/'docs/lucy/production/runs/v7-candidates'
WORK=JOB/'aura-variants'
SOURCE=JOB/'selected/figure-audited.png'
W,H=1056,1489
Y,X=np.mgrid[:H,:W].astype(np.float32)
F=np.float32
STYLES={
 'a':dict(name='Ember Veil',seed=87131,spread=.73,depth=.83,warp=19,plume=.26,ambient=.11,sparks=29,edge=.88,highlight=.94),
 'b':dict(name='Solar Bloom',seed=87189,spread=.93,depth=.98,warp=25,plume=.74,ambient=.35,sparks=48,edge=1.12,highlight=1.06),
 'c':dict(name='Golden Tempest',seed=87219,spread=1.11,depth=1.08,warp=33,plume=1.,ambient=.57,sparks=70,edge=1.23,highlight=1.16),
}

def digest(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def noise(rng,scale):
    small=rng.random((max(3,round(H/scale)),max(3,round(W/scale))),dtype=F)
    return np.clip(np.asarray(Image.fromarray(small,mode='F').resize((W,H),Image.Resampling.BICUBIC)),0,1)
def smooth(t): t=np.clip(t,0,1); return t*t*(3-2*t)
def rgba(rgb,alpha):
    aa=np.rint(np.clip(alpha,0,1)*255).astype(np.uint8)
    aa[aa<3]=0
    arr=np.dstack((np.rint(np.clip(rgb,0,255)).astype(np.uint8),aa))
    arr[aa==0,:3]=0
    return Image.fromarray(arr,'RGBA')
def gauss(x,y,cx,cy,sx,sy,theta=0):
    c=np.cos(theta);s=np.sin(theta);u=(x-cx)*c+(y-cy)*s;v=-(x-cx)*s+(y-cy)*c
    return np.exp(-.5*((u/sx)**2+(v/sy)**2))
def composite_black(im):
    b=Image.new('RGBA',im.size,(7,5,3,255));b.alpha_composite(im);return b.convert('RGB')
def preview(path,im): composite_black(im).save(path,'WEBP',quality=91,method=6)

def render(spec):
    rng=np.random.default_rng(spec['seed'])
    ns={n:noise(rng,n) for n in (110,65,37,21,12,7,4)}
    # Large vortices plus smaller turbulence. Domain-warp the actual density
    # contours rather than painting smooth blur across the blades.
    dx=(ns[65]-.5)*spec['warp']*2.8+(ns[21]-.5)*spec['warp']*.85
    dy=(ns[110]-.5)*spec['warp']*2.3+(ns[37]-.5)*spec['warp']
    wx=X+dx;wy=Y+dy
    sleeve=np.zeros((H,W),dtype=F); blade_core=np.zeros_like(sleeve); ambient=np.zeros_like(sleeve)
    for side in (-1,1):
        # Actual curved blade traced at six points in the native C canvas.
        pts=np.array([[797,194],[866,168],[974,129],[1080,94],[1180,75],[1263,69]])
        if side>0:pts[:,1]=1056-pts[:,1]+np.array([19,17,13,7,0,-3])
        for t in np.linspace(.015,.98,24):
            py=float(np.interp(t,[0,1],[797,1263]));px=float(np.interp(py,pts[:,0],pts[:,1]))
            # Smoke envelopes have multiple overlapping lobes with nonmatching
            # offsets and lengths. They grow out from steel, not from hair.
            s=spec['spread']; phase=t*5.6+side*1.1
            off=side*(3+28*np.sin(phase)**2)*s-side*(spec['plume']*.62)*34*np.sin(phase*1.27)
            sx=(20+23*np.sin(np.pi*t)+rng.uniform(1,12))*s
            sy=(30+25*np.sin(np.pi*t)+rng.uniform(0,16))*s
            cx=px+off+rng.uniform(-18,18)*s;cy=py+rng.uniform(-17,17)
            sleeve+=rng.uniform(.10,.28)*(.64+.57*np.sin(np.pi*t*2.4+side)**2)*gauss(wx,wy,cx,cy,sx,sy,-side*.28)
            # Inward lobe is a shorter billow with a denser outer rim.
            sleeve+=rng.uniform(.08,.19)*gauss(wx,wy,px-side*(38+55*np.sin(phase)**2)*s,py+rng.uniform(-16,11),sx*1.13,sy*.82,side*.44)
            blade_core+=.24*gauss(X,Y,px,py,8+5*s,25)
        # Secondary hot smoke rises along the flanks, below the wing fan.
        # Actual glass fan is free above y~570 except its own crown/character.
        upper=[(815,211,45,47,.49),(755,176,51,41,.48),(704,157,60,48,.42),(657,178,70,44,.34),(611,195,60,37,.22)]
        for py,lx,sx,sy,gain in upper:
            px=lx if side<0 else W-lx
            px+=rng.uniform(-26,26);py+=rng.uniform(-27,27)
            sleeve+=spec['plume']*gain*gauss(wx,wy,px,py,sx*spec['spread'],sy*spec['spread'],side*.28)
        # Lower floating clusters, not a continuous wing or hair shape.
        for i in range(9):
            py=rng.uniform(885,1320);base_x=float(np.interp(py,pts[:,0],pts[:,1]))
            px=base_x-side*rng.uniform(85,140)*spec['spread']
            sx=rng.uniform(25,56);sy=rng.uniform(28,58)
            ambient+=spec['ambient']*rng.uniform(.65,1.10)*gauss(wx,wy,px,py,sx,sy,side*.4)
        # A separate pulse of volumetric aura at the lower body's flanks, for
        # B/C only. It does not trace her silhouette or attach to the hair.
        for py,lx,sx,sy,g in [(805,310,65,48,.30),(879,342,67,54,.42),(1003,328,50,77,.28),(1150,353,47,55,.14)]:
            px=lx if side<0 else W-lx
            ambient+=spec['ambient']*g*gauss(wx,wy,px+rng.uniform(-20,20),py+rng.uniform(-25,25),sx,sy,side*.4)
    # Narrowing/fade at the glass reserve. Soft amber volume may be present in
    # lower flank; no smoke bridges the face/hair or spans the wing fan.
    upper_fade=smooth((Y-535)/118)
    border=smooth(np.minimum(np.minimum(X,W-1-X),np.minimum(Y,H-1-Y))/70)
    # High frequency cuts split each broad puff into dense lobes/voids.
    multifractal=.35*ns[65]+.28*ns[37]+.18*ns[21]+.10*ns[12]+.06*ns[7]+.03*ns[4]
    erosion=(.55-multifractal)*1.74
    support=np.clip(sleeve+ambient,0,2.8)
    structure=np.maximum(0,(support*(.51+1.38*multifractal)-erosion-.21))
    structure*=smooth((support-.065)/.20)
    structure=ndimage.gaussian_filter(structure,.64)
    optical=np.clip(structure*spec['depth']*upper_fade*border,0,2.4)
    # Approximate directional volumetric illumination. Backlit wisps get gold
    # edging from the steel and their local surface slope, not a flat glow.
    smooth_d=ndimage.gaussian_filter(optical,1.6)
    gy,gx=np.gradient(smooth_d)
    # Inner-facing light direction approximates the respective glowing blade.
    side_dir=np.where(X<W/2,1.,-1.)
    slope=side_dir*gx*.73-gy*.67
    rim=np.clip(slope*17.4,0,1)*spec['edge']
    edgefil=np.clip(np.maximum(0,smooth_d-ndimage.shift(smooth_d,(2.6,-1.8),order=1,mode='nearest'))*6.5,0,.85)
    translucent=np.clip(1-np.exp(-1.3*optical),0,.90)
    alpha=(.60*translucent+.17*rim+.12*edgefil)*upper_fade*border
    # Core glow has a crisp small falloff and rich internal contrast.
    core=np.clip(blade_core*.43,0,.61)*upper_fade*border
    hot=np.clip(.32+.40*multifractal+.57*rim+.44*edgefil+.43*core,0,1)*spec['highlight']
    hot=np.clip(hot,0,1)
    # Atrament-like amber shadows to near-white gilded surfaces.
    color=np.empty((H,W,3),dtype=F)
    color[:,:,0]=180+75*hot
    color[:,:,1]=88+151*hot
    color[:,:,2]=12+180*hot**1.52
    # Inner luminous micro-wisps, no repeating long ribbons.
    wisp=np.clip((ns[12]*.42+ns[7]*.34+ns[4]*.24-.54)*2.3,0,1)
    wisp*=np.clip(rim*1.45+edgefil*.55,0,1)*smooth((optical-.12)/.25)
    color[:,:,0]=np.minimum(255,color[:,:,0]+65*wisp)
    color[:,:,1]=np.minimum(255,color[:,:,1]+110*wisp)
    color[:,:,2]=np.minimum(255,color[:,:,2]+175*wisp)
    smoke=rgba(color,alpha)
    # Small discontinuous luminous cloud ridges, like the prismatic artwork's
    # sharp golden highlights reflected in smoke. No large continuous ribbons.
    contour=.39*ns[37]+.28*ns[21]+.18*ns[12]+.10*ns[7]+.05*ns[4]
    ridge=np.exp(-((contour-.54)/.037)**2)
    lit_patch=smooth((ns[65]-.29)/.34)*smooth((ns[110]-.31)/.36)
    lit=np.clip((.35*rim+.31*edgefil+.26*ridge*lit_patch)*smooth((optical-.10)/.34),0,.65)
    lit*=spec['highlight']*upper_fade*border
    lit_rgb=np.dstack((np.full_like(lit,255),np.clip(200+55*rim,0,255),np.clip(95+150*rim,0,255)))
    smoke=Image.alpha_composite(smoke,rgba(lit_rgb,lit))
    # Narrow soft internal radiance underneath the brighter ridges.
    bloom=ndimage.gaussian_filter(lit,4.2)*.30
    smoke=Image.alpha_composite(rgba(np.dstack((np.full_like(lit,255),np.full_like(lit,169),np.full_like(lit,38))),bloom),smoke)
    # Grounded light immediately around steel. Very small, not the prior
    # aggressively blurred atmospheric columns.
    blade_rgb=np.dstack((np.full_like(core,255),178+70*core,45+180*core))
    glow=rgba(blade_rgb,core*.33)
    back=Image.alpha_composite(smoke,glow)
    # Irregular fine sparks; size and flare depend on density, not a grid.
    dust=Image.new('RGBA',(W,H));d=ImageDraw.Draw(dust)
    valid=np.where((alpha>.115)&(alpha<.62)&(Y>600)&(Y<1370)&(X>20)&(X<W-20))
    prob=(alpha[valid]*(.3+hot[valid])**2).astype(float);prob/=prob.sum()
    idx=rng.choice(len(prob),size=spec['sparks'],replace=False,p=prob)
    for j in idx:
        yy,xx=int(valid[0][j]),int(valid[1][j]);r=float(rng.uniform(.65,2.3))
        lum=int(rng.integers(105,229));d.ellipse((xx-r,yy-r,xx+r,yy+r),fill=(255,207+int(rng.integers(0,38)),112+int(rng.integers(0,105)),lum))
        if r>1.87:
            d.line((xx-r*2.8,yy,xx+r*2.8,yy),fill=(255,218,141,lum//2),width=1)
            d.line((xx,yy-r*2.8,xx,yy+r*2.8),fill=(255,218,141,lum//2),width=1)
    halo=dust.filter(ImageFilter.GaussianBlur(2.2));back=Image.alpha_composite(back,halo);back=Image.alpha_composite(back,dust)
    ar=np.array(back);ar[:535]=0;ar[ar[:,:,3]<3]=0
    return Image.fromarray(ar,'RGBA')

def main():
    if not SOURCE.exists():raise RuntimeError('restore selected master ZIP before generating effects')
    figure=Image.open(SOURCE).convert('RGBA')
    assert figure.size==(W,H)
    source_sha=digest(SOURCE);WORK.mkdir(exist_ok=True);OUT.mkdir(exist_ok=True)
    manifest={}; thumbs=[]
    for key,spec in STYLES.items():
        smoke=render(spec);comp=Image.alpha_composite(smoke,figure)
        # Compositing never alters an opaque character pixel.
        fa=np.array(figure);ca=np.array(comp);opaque=fa[:,:,3]==255
        assert np.array_equal(fa[opaque],ca[opaque])
        p=WORK/f'{key}-sword-aura.png';q=WORK/f'{key}-composite.png'
        smoke.save(p);comp.save(q)
        prev=OUT/f'ultra-c-aura-{key}.webp';preview(prev,comp)
        a=np.array(smoke)[:,:,3]
        manifest[key]={'name':spec['name'],'config':spec,'figure_sha256':source_sha,'opaque_figure_pixels_unchanged':int(opaque.sum()),'aura_sha256':digest(p),'composite_sha256':digest(q),'preview_sha256':digest(prev),'aura_alpha_support_pixels':int((a>0).sum()),'main_glass_reserve_y_lt_535_pixels':int((a[:535]>0).sum()),'alpha_zero_hidden_rgb_pixels':int(((a==0)&np.any(np.array(smoke)[:,:,:3]!=0,axis=2)).sum()),'preview':str(prev.relative_to(ROOT))}
        assert not manifest[key]['alpha_zero_hidden_rgb_pixels']
        assert not manifest[key]['main_glass_reserve_y_lt_535_pixels']
        print(key,json.dumps(manifest[key]),flush=True)
        thumbs.append((key,spec['name'],composite_black(comp)))
    assert digest(SOURCE)==source_sha
    sheet=Image.new('RGB',(3*528,800),(7,5,3));d=ImageDraw.Draw(sheet)
    for i,(key,name,im) in enumerate(thumbs):
        im.thumbnail((528,744),Image.Resampling.LANCZOS)
        sheet.paste(im,(i*528,48))
        d.text((i*528+18,12),key.upper()+' - '+name,fill=(255,234,191),font=ImageFont.load_default(size=23))
    sheet.save(OUT/'ultra-c-aura-variations.webp','WEBP',quality=91,method=6)
    (OUT/'ultra-c-aura-variations.json').write_text(json.dumps(manifest,indent=2)+'\n')
if __name__=='__main__':main()
