# build a verification sheet: rows of crop + top3 refs with names
from PIL import Image, ImageDraw, ImageFont
import os
REF='C:/Temp/claude/s/733107266082/scratchpad/ref'
def sheet(entries, out, kind='items', cell=(88,64)):
    # entries: list of (label, PIL crop, [(name,score),...])
    W = 160 + (cell[0]+150)*4
    H = (cell[1]+10)*len(entries)+10
    S = Image.new('RGB',(W,H),(20,20,20)); d=ImageDraw.Draw(S)
    try: f=ImageFont.truetype('arial.ttf',13)
    except: f=ImageFont.load_default()
    for i,(lab,crop,cands) in enumerate(entries):
        y=10+i*(cell[1]+10)
        d.text((5,y+20),lab,fill=(255,255,0),font=f)
        S.paste(crop.resize(cell),(160,y))
        for j,(n,sc) in enumerate(cands[:3]):
            x=160+(cell[0]+150)*(j+1)
            p=os.path.join(REF,kind,n+'.png')
            if os.path.exists(p): S.paste(Image.open(p).convert('RGB').resize(cell),(x-140,y))
            d.text((x-140+cell[0]+4,y+20),f'{n}\n{sc:.2f}',fill=(255,255,255),font=f)
    S.save(out)
