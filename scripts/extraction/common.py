import json, os, re, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from match import match, norm, load_refs
V = 'C:/Temp/claude/s/733107266082/scratchpad/vid'
_eng = None
def eng():
    global _eng
    if _eng is None:
        import logging
        from rapidocr import RapidOCR
        _eng = RapidOCR()
        logging.getLogger('RapidOCR').setLevel(logging.ERROR)
    return _eng
def rec(img, box, scale=3):
    c = img.crop(tuple(int(v) for v in box)).convert('RGB')
    c = c.resize((c.width*scale, c.height*scale), Image.LANCZOS)
    a = np.asarray(c)
    # pad
    a = np.pad(a, ((20,20),(20,20),(0,0)), mode='edge')
    r = eng()(a, use_det=False, use_cls=False, use_rec=True)
    t = r.txts[0] if r.txts else ''
    return t.strip(), float(r.scores[0]) if r.scores else 0.0
def ocr(page):
    return json.load(open(f'{V}/ocr/{page}.json'))
def page_img(page):
    return Image.open(f'{V}/pages/{page}.png').convert('RGB')
def tokens_in(toks, x0, y0, x1, y1):
    out = []
    for t in toks:
        cx = (t['x0']+t['x1'])/2; cy = (t['y0']+t['y1'])/2
        if x0 <= cx <= x1 and y0 <= cy <= y1: out.append(t)
    return sorted(out, key=lambda t: (t['y0'], t['x0']))
def find(toks, pat, **kw):
    for t in toks:
        if re.search(pat, t['t']): return t
    return None
def bgmask(img, box, thr=38):
    a = np.asarray(img.crop(tuple(int(v) for v in box)).convert('RGB'), dtype=np.int16)
    # navy background ~ low values; icon pixels have higher channel spread/brightness
    m = (a.max(axis=2) - a.min(axis=2) > thr) | (a.max(axis=2) > 120)
    return m
def segments(profile, minlen, thr):
    segs=[]; s=None
    for i,v in enumerate(profile):
        if v>thr and s is None: s=i
        if v<=thr and s is not None:
            if i-s>=minlen: segs.append((s,i))
            s=None
    if s is not None and len(profile)-s>=minlen: segs.append((s,len(profile)))
    return segs
