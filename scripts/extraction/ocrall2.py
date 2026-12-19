from rapidocr import RapidOCR
import json,os,logging
from PIL import Image
eng=RapidOCR(); logging.getLogger('RapidOCR').setLevel(logging.ERROR)
P='work/vid/pages'; O='work/vid/ocr'; os.makedirs(O,exist_ok=True)
for fn in sorted(os.listdir(P)):
    out=f'{O}/{fn[:-4]}.json'
    if os.path.exists(out): continue
    im=Image.open(f'{P}/{fn}').convert('RGB')
    im2=im.resize((im.width*2,im.height*2),Image.LANCZOS)
    tmp=f'{O}/_tmp.png'; im2.save(tmp)
    r=eng(tmp)
    res=[]
    for box,txt,sc in zip(r.boxes,r.txts,r.scores):
        xs=[p[0]/2 for p in box]; ys=[p[1]/2 for p in box]
        res.append({'x0':float(min(xs)),'x1':float(max(xs)),'y0':float(min(ys)),'y1':float(max(ys)),'t':txt,'s':round(float(sc),3)})
    json.dump(res,open(out,'w'),indent=0)
    print(fn,len(res),flush=True)
