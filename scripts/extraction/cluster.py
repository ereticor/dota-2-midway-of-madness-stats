import json, numpy as np, sys
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0,'.')
from match import norm
V='C:/Temp/claude/s/733107266082/scratchpad/vid'
I=json.load(open(f'{V}/icons.json'))
def vec(im):
    w,h=im.size; im=im.crop((int(w*.06),int(h*.06),int(w*.94),int(h*.94))).convert('RGB').resize((40,29),Image.LANCZOS)
    return norm(np.asarray(im,dtype=np.float32)).reshape(-1)
low=[i for i in I if i['match'][0][1]<0.78]
vs=[vec(Image.open(f"{V}/crops/{i['id']}.png")) for i in low]
cl=[]  # list of (rep_vec, [ids])
for i,v in zip(low,vs):
    best=None
    for k,(rv,ids) in enumerate(cl):
        s=float(rv@v)
        if s>0.8 and (best is None or s>best[0]): best=(s,k)
    if best: cl[best[1]][1].append(i['id'])
    else: cl.append((v,[i['id']]))
print(len(low),'low ->',len(cl),'clusters')
cl.sort(key=lambda c:-len(c[1]))
out=[{'ids':ids} for _,ids in cl]
json.dump(out,open(f'{V}/clusters.json','w'))
# sheet
byid={i['id']:i for i in I}
f=ImageFont.truetype('arial.ttf',12)
per=30
for p in range(0,len(out),per):
    chunk=out[p:p+per]
    S=Image.new('RGB',(1000,len(chunk)*70+10),(25,25,25)); d=ImageDraw.Draw(S)
    for r,c in enumerate(chunk):
        y=5+r*70
        d.text((4,y+20),f'U{p+r} n={len(c["ids"])}',fill=(255,255,0),font=f)
        for j,iid in enumerate(c['ids'][:4]):
            S.paste(Image.open(f'{V}/crops/{iid}.png').convert('RGB').resize((88,64)),(90+j*92,y))
        m=byid[c['ids'][0]]['match']
        for j,(n,sc) in enumerate(m[:3]):
            try: S.paste(Image.open(f'C:/Temp/claude/s/733107266082/scratchpad/ref/items/{n}.png').convert('RGB').resize((66,48)),(470+j*175,y))
            except: pass
            d.text((540+j*175,y+15),f'{n[:16]}\n{sc:.2f}',fill=(220,220,220),font=f)
    S.save(f'{V}/ver_unk_{p//per}.png')
