from common import *
IW, IH, PITCH = 40, 29.5, 43.9
def row_bands(img, box, thr=0.08, minh=20):
    x0,y0,x1,y1 = box
    m = bgmask(img, box)
    return [(y0+a, y0+b) for a,b in segments(m.mean(axis=1), minh, thr)]
def present(img, b, frac=0.25):
    m = bgmask(img, b)
    return m.mean() > frac
def grid_icons(img, x_start, top, bottom, x_end, pitch=PITCH, w=IW):
    out=[]; k=0
    while True:
        l = x_start + pitch*k
        if l + w > x_end: break
        b = (l, top, l+w, bottom)
        if present(img, b): out.append(b)
        k += 1
    return out
def seg_icons(img, box, excl=()):
    """icons in a row where positions are irregular (labels interleaved)"""
    x0,y0,x1,y1 = box
    m = bgmask(img, box).copy()
    for e in excl:
        a=int(max(0,e['x0']-x0-2)); b=int(min(m.shape[1], e['x1']-x0+2))
        if b>a: m[:, a:b] = False
    prof = m.mean(axis=0)
    out=[]
    for c,d in segments(prof, 15, 0.12):
        n = max(1, round((d-c+4)/PITCH))
        for k in range(n):
            l = x0 + c + PITCH*k
            out.append((l, y0, l+IW, y1))
    return out
from match import match_refine
def item_at(img, b, top=3):
    return match_refine(img, b, 'items', size=(40,29), top=top, inset=0.05, shift=3)
