import numpy as np, os, json
from PIL import Image
REF='C:/Temp/claude/s/733107266082/scratchpad/ref'
_cache={}
def load_refs(kind, size, crop_frac=None):
    key=(kind,size,crop_frac)
    if key in _cache: return _cache[key]
    names=[];arrs=[]
    d=os.path.join(REF,kind)
    for fn in sorted(os.listdir(d)):
        try: im=Image.open(os.path.join(d,fn)).convert('RGB')
        except Exception: continue
        if crop_frac:
            w,h=im.size; l,t,r,b=crop_frac
            im=im.crop((int(l*w),int(t*h),int(r*w),int(b*h)))
        im=im.resize(size,Image.LANCZOS)
        names.append(fn[:-4]); arrs.append(norm(np.asarray(im,dtype=np.float32)))
    _cache[key]=(names,np.stack(arrs))
    return _cache[key]
def norm(a):
    a=a-a.mean(); s=np.sqrt((a*a).sum())+1e-6; return a/s
def match(img, box, kind, size=(40,30), crop_frac=None, top=3, inset=0.08):
    l,t,r,b=box
    w=r-l;h=b-t
    l+=w*inset;r-=w*inset;t+=h*inset;b-=h*inset
    c=img.crop((int(l),int(t),int(r),int(b))).convert('RGB').resize(size,Image.LANCZOS)
    v=norm(np.asarray(c,dtype=np.float32))
    if crop_frac is None: crop_frac=(inset,inset,1-inset,1-inset)
    names,arr=load_refs(kind,size,crop_frac)
    if inset and crop_frac is None:
        pass
    sc=(arr*v).sum(axis=(1,2,3))
    idx=np.argsort(-sc)[:top]
    return [(names[i],float(sc[i])) for i in idx]
def std(img, box):
    c=np.asarray(img.crop(tuple(int(x) for x in box)).convert('L'),dtype=np.float32)
    return float(c.std()), float(c.mean())

def match_refine(img, box, kind, size=(40,29), top=3, inset=0.05, shift=3, restrict=None):
    l,t,r,b = box
    w=r-l; h=b-t
    l+=w*inset; r-=w*inset; t+=h*inset; b-=h*inset
    names, arr = load_refs(kind, size, (inset,inset,1-inset,1-inset))
    if restrict is not None:
        idx=[i for i,n in enumerate(names) if restrict(n)]
        names=[names[i] for i in idx]; arr=arr[idx]
    flat = arr.reshape(len(names), -1)
    best = None
    for dx in range(-shift, shift+1, 1):
        for dy in range(-shift, shift+1, 1):
            c = img.crop((int(l+dx),int(t+dy),int(r+dx),int(b+dy))).convert('RGB').resize(size, Image.LANCZOS)
            v = norm(np.asarray(c, dtype=np.float32)).reshape(-1)
            sc = flat @ v
            m = sc.max()
            if best is None or m > best[0]: best = (m, sc, (dx,dy))
    sc = best[1]; idx = np.argsort(-sc)[:top]
    return [(names[i], round(float(sc[i]),3)) for i in idx]
