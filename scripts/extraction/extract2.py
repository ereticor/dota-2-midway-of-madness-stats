"""Extract the hero cheat sheets of TheWonderCow's December 19 video (3 slides per hero).
Run from the folder holding work/ (work/vid = video folder with pages/ and ocr/)."""
import json, os, re, sys
sys.path.insert(0, 'D:/work/repos/midway-of-madness/scripts/extraction')
from common import *
from match import match, match_refine, load_refs
import numpy as np

PI = '../pref/items'

def item_at(img, b):
    return match_refine(img, b, PI, size=(40, 29), top=3, inset=0.06, shift=3)

UNK = []

def icon(img, b, page=None):
    m = item_at(img, b)
    if m[0][1] < 0.8:
        m2 = match_refine(img, b, 'items', size=(40, 29), top=3, inset=0.06, shift=3)
        if m2[0][1] > m[0][1] + 0.03: m = m2
    out = {'key': m[0][0], 'score': m[0][1], 'alt': m[1][0]}
    if m[0][1] < 0.6:
        os.makedirs(f'{V}/unk', exist_ok=True)
        k = f'unk_{len(UNK)}'
        img.crop(tuple(int(v) for v in b)).save(f'{V}/unk/{k}.png')
        UNK.append(k)
        out['crop'] = k
    return out

def toks_of(page):
    return ocr(page)

def T(toks, box, minscore=0.5):
    ts = [t for t in tokens_in(toks, *box) if t['s'] >= minscore]
    return ' '.join(t['t'] for t in sorted(ts, key=lambda t: (round(t['y0'] / 8), t['x0']))).strip()

def TR(img, toks, box):
    s = T(toks, box, 0.8)
    return s if s else rec(img, box)[0]

def hero_of(img):
    m = match(img, (66, 42, 174, 101), '../pref/heroes', size=(64, 36), top=2, inset=0.04)
    return m[0]

def header(img, toks):
    wr = T(toks, (1590, 35, 1700, 90))
    games = T(toks, (1640, 80, 1770, 102))
    since = T(toks, (1780, 50, 1870, 82))
    runs = T(toks, (560, 80, 1100, 105))
    m = re.search(r'([\d.]+\s*[kM])', games)
    r = re.search(r'([\d,]+)\s*runs', runs)
    return {'winRate': wr.replace(' ', ''), 'games': m.group(1).replace(' ', '') if m else None,
            'since': since.replace(' ', ''), 'runs': int(r.group(1).replace(',', '')) if r else None}

# ---------------- slide 1: rounds ----------------
ROUND_NAMES = ['1-1', '1-2', '1-3', 'Boss 1', '2-1', '2-2', '2-3', 'Boss 2', '3-1', '3-2', '3-3', 'Finale', 'Encore', 'Aghanim']
COLX = [296 + 115.77 * i for i in range(14)]
ROWS = [('damage', 472), ('physical', 536), ('magical', 596), ('kills', 662), ('damageTaken', 732), ('deaths', 802), ('goldEarned', 872)]
LINES = {'clown': (175, 200, 232), 'joker': (70, 140, 215), 'jester': (215, 195, 140), 'harlequin': (205, 115, 110)}

def num(t):
    t = t.replace(' ', '').replace('O', '0').replace('o', '0').replace(',', '.')
    m = re.search(r'-?\d+(?:\.\d+)?[kM]?', t)
    return m.group(0) if m else None

NUMRE = r'\d+(?:\.\d+)?\s?[kM]?'

def nums_in(t):
    return [n.replace(' ', '') for n in re.findall(NUMRE, (t or '').replace(',', '.'))]

def two(img, toks, box):
    """Two numbers on one line: page OCR, then the crop alone, then each half alone."""
    x0, y0, x1, y1 = box
    best = nums_in(T(toks, box))
    if len(best) < 2:
        n = nums_in(rec(img, (x0, y0 - 1, x1, y1 + 1))[0])
        if len(n) > len(best): best = n
    if len(best) < 2:
        xm = (x0 + x1) / 2
        n = nums_in(rec(img, (x0, y0 - 1, xm, y1 + 1))[0])[:1] + nums_in(rec(img, (xm, y0 - 1, x1, y1 + 1))[0])[:1]
        if len(n) > len(best): best = n
    return best[:2]

def cell(img, toks, x, y, w=56):
    big = num(TR(img, toks, (x - w, y - 13, x + w, y + 12)) or '')
    if not big:
        n = nums_in(rec(img, (x - w, y - 15, x + w, y + 13), scale=3)[0]) if 'scale' in rec.__code__.co_varnames else nums_in(rec(img, (x - w, y - 15, x + w, y + 13))[0])
        big = n[0] if n else None
    return {'avg': big, 'iqr': two(img, toks, (x - w, y + 13, x + w, y + 29)), 'hq': two(img, toks, (x - w, y + 30, x + w, y + 47))}

def ypct(y):
    return round((399.3 - y) / 2.443, 1)

def trace(img, name, x):
    color = np.array(LINES[name])
    best = None
    for dx in (-6, -3, 0, 3, 6):
        a = np.asarray(img.crop((int(x) + dx, 120, int(x) + dx + 1, 400)).convert('RGB'), dtype=np.int16)[:, 0, :]
        d = np.abs(a - color).sum(axis=1)
        if name == 'clown': d = np.where(a[:, 2] - a[:, 0] > 45, d, 999)
        if name == 'joker': d = np.where(a[:, 2] - a[:, 0] > 90, d, 999)
        i = int(np.argmin(d))
        if d[i] < 75 and (best is None or d[i] < best[0]): best = (d[i], i)
    return ypct(120 + best[1]) if best else None

def rounds(page):
    img = page_img(page); toks = toks_of(page)
    out = {'header': header(img, toks), 'rounds': []}
    for i, x in enumerate(COLX):
        lab = [t for t in tokens_in(toks, x - 55, 115, x + 55, 345) if '%' in t['t']]
        allr = None
        if lab:
            tx = lab[0]['t'].replace(' ', '')
            if tx.startswith('%'): tx = tx[1:][::-1].translate(str.maketrans('69', '96'))
            mm = re.search(r'(\d+(?:\.\d+)?)', tx)
            allr = float(mm.group(1)) if mm else None
        r = {'round': ROUND_NAMES[i], 'successAll': allr}
        r['byDifficulty'] = {k: trace(img, k, x + (8 if i == 0 else 0)) for k in LINES} if i < 13 else {}
        for key, y in ROWS:
            r[key] = cell(img, toks, x, y + (8 if i == 13 else 0))
        out['rounds'].append(r)
    return out

# ---------------- slide 2: shop, builds, item value, NPCs ----------------
IW, PITCH = 40, 43.9

def present(img, b, frac=0.25):
    return bgmask(img, b).mean() > frac

def row_bands(img, box, thr=0.08, minh=20):
    x0, y0, x1, y1 = box
    m = bgmask(img, box)
    return [(y0 + a, y0 + b) for a, b in segments(m.mean(axis=1), minh, thr)]

def seg_icons(img, box, excl=()):
    x0, y0, x1, y1 = box
    m = bgmask(img, box).copy()
    for e in excl:
        a = int(max(0, e['x0'] - x0 - 2)); b = int(min(m.shape[1], e['x1'] - x0 + 2))
        if b > a: m[:, a:b] = False
    prof = m.mean(axis=0)
    out = []
    for c, d in segments(prof, 15, 0.12):
        n = max(1, round((d - c + 4) / PITCH))
        for k in range(n):
            l = x0 + c + PITCH * k
            out.append((l, y0, l + IW, y1))
    return out

def abil_at(img, b, hero):
    r = match(img, b, 'abilities', size=(32, 32), top=60, inset=0.1)
    r = [x for x in r if x[0].startswith(hero + '__')]
    return (r[0][0].split('__', 1)[1], round(r[0][1], 2)) if r else (None, 0)

def shop(page, hero):
    img = page_img(page); toks = toks_of(page)
    out = {'header': header(img, toks), 'firstShop': [], 'skillBuild': None, 'secondaryBuild': None, 'itemValue': [], 'npcs': []}
    labels = sorted([t for t in toks if t['x0'] < 120 and re.match(r'(After|Later)', t['t'])], key=lambda t: t['y0'])
    sb = find(toks, r'^Skill build')
    ybot = sb['y0'] - 8 if sb else 500
    m = bgmask(img, (188, 150, 660, ybot))
    prof_y = np.maximum(m.mean(axis=1), bgmask(img, (188, 150, 236, ybot)).mean(axis=1) * 0.5)
    raw = [(150 + a, 150 + b) for a, b in segments(prof_y, 10, 0.08)]
    # icons shrink when a hero has many items: try 9 to 13 icons per row and keep the grid whose cells match best
    t0, b0 = raw[0]
    best = None
    for n in range(9, 14):
        p_ = 441 / n
        rh = p_ * 0.7
        c0 = t0 + min(b0 - t0, rh) / 2
        tb = (c0 - rh / 2, c0 + rh / 2)
        sc = []
        for k in range(n):
            bb = (191 + p_ * k, tb[0], 191 + p_ * k + p_ * 0.9, tb[1])
            if present(img, bb): sc.append(item_at(img, bb)[0][1])
        v = np.mean(sc) if sc else 0
        if best is None or v > best[0]: best = (v, p_)
    pitch = best[1]
    iw = pitch * 0.9
    rowh = pitch * 0.7
    x_start = 191
    bands = []
    for t, b in raw:
        n = max(1, round((b - t + 4) / (rowh + 4)))
        hh = (b - t) / n
        for k in range(n):
            c = t + hh * (k + 0.5)
            bands.append((c - rowh / 2, c + rowh / 2))
    for li, l in enumerate(labels):
        ytop = l['y0'] - 12; ynext = labels[li + 1]['y0'] - 12 if li + 1 < len(labels) else ybot
        sec = {'label': l['t'], 'items': []}
        for (t, b) in bands:
            if not (ytop <= (t + b) / 2 < ynext): continue
            if l['t'].startswith('Later'):
                inl = [x for x in toks if x['x0'] > 180 and x['x1'] < 660 and t - 6 < (x['y0'] + x['y1']) / 2 < b + 6]
                mm = bgmask(img, (188, t, 660, b)).copy()
                for e in inl:
                    a_ = int(max(0, e['x0'] - 188 - 2)); b_ = int(min(mm.shape[1], e['x1'] - 188 + 2))
                    if b_ > a_: mm[:, a_:b_] = False
                for c_, d_ in segments(mm.mean(axis=0), 12, 0.12):
                    for k in range(max(1, round((d_ - c_ + 4) / pitch))):
                        lft = 188 + c_ + pitch * k
                        ic = (lft, t, lft + iw, b)
                        lab = [x for x in inl if x['x1'] < ic[0] + 5]
                        sec['items'].append(dict(icon(img, ic), when=lab[-1]['t'] if lab else ''))
            else:
                k = 0
                while True:
                    lft = x_start + pitch * k
                    if lft + iw > 662: break
                    bb = (lft, t, lft + iw, b)
                    if present(img, bb, 0.08):
                        ic_ = icon(img, bb)
                        if ic_["score"] >= 0.6 or present(img, bb, 0.2): sec["items"].append(ic_)
                    k += 1
        out['firstShop'].append(sec)
    for key, pat in (('skillBuild', r'^Skill build'), ('secondaryBuild', r'^Secondary build')):
        L = find(toks, pat)
        if not L: continue
        info = T(toks, (160, L['y0'] - 4, 660, L['y1'] + 4))
        bands2 = row_bands(img, (70, int(L['y1']) + 2, 660, int(L['y1']) + 80), thr=0.3, minh=18)
        if not bands2: continue
        t, b = bands2[-1] if key == 'skillBuild' else bands2[0]
        out[key] = {'info': info, 'levels': [abil_at(img, (91 + 39.15 * i - 17, t, 91 + 39.15 * i + 17, b), hero) for i in range(15)]}
    # item value: three groups of up to 11 rows
    AA = find(toks, r'Available Antiques')
    ylim = AA['y0'] - 8 if AA else 540
    for g, gx in enumerate((692, 1085, 1478)):
        for i in range(16):
            c = 194 + 25 * i
            if c + 10 > ylim: break
            b = (gx + 6, c - 11, gx + 38, c + 12)
            if not present(img, b, 0.3): continue
            first = T(toks, (gx + 160, c - 11, gx + 215, c + 11))
            own = T(toks, (gx + 330, c - 11, gx + 375, c + 11))
            f = re.search(r'[-+]?\d+(?:\.\d+)?|–|-$', first.replace(' ', ''))
            o = re.search(r'[-+]?\d+(?:\.\d+)?|–|-$', own.replace(' ', ''))
            if not f:
                f = re.search(r'[-+]?\d+(?:\.\d+)?', rec(img, (gx + 160, c - 11, gx + 215, c + 11))[0].replace(' ', ''))
            if not o:
                o = re.search(r'[-+]?\d+(?:\.\d+)?', rec(img, (gx + 330, c - 11, gx + 375, c + 11))[0].replace(' ', ''))
            ic = match_refine(img, b, PI, size=(32, 23), top=3, inset=0.04, shift=3)
            out['itemValue'].append({'item': ic[0][0], 'score': ic[0][1], 'firstOffer': f.group(0) if f else None, 'ownBy31': o.group(0) if o else None})
    N = find(toks, r'^NPC Strategy')
    if N:
        for r_ in range(2):
            ytop = N['y1'] + 25 + 136 * r_
            for k in range(8):
                x0 = 64 + 225 * k
                box = tokens_in(toks, x0, ytop, x0 + 218, ytop + 130)
                if not box: continue
                name = box[0]['t']
                lines = {}
                for t in box[1:]:
                    lines.setdefault(round(((t['y0'] + t['y1']) / 2) / 19), []).append(t)
                opts = []
                for yk in sorted(lines):
                    ts = sorted(lines[yk], key=lambda t: t['x0'])
                    left = ' '.join(t['t'] for t in ts if t['x0'] < x0 + 125)
                    right = ' '.join(t['t'] for t in ts if t['x0'] >= x0 + 125)
                    if re.fullmatch(r'[0O口□\s]*', left) and not right: continue
                    opts.append({'choice': left, 'verdict': right})
                out['npcs'].append({'name': name, 'options': opts})
    return out

# ---------------- slide 3: souvenirs, pairs, augments, allies ----------------
def dk(img, box, thr=45):
    a = np.asarray(img.crop(tuple(int(v) for v in box)).convert('RGB'), dtype=np.int16)
    return (np.abs(a - np.array([14, 22, 40])).sum(axis=2) > thr).mean()

def souv(page, hero, pool):
    img = page_img(page); toks = toks_of(page)
    out = {'header': header(img, toks), 'souvenirs': [], 'pairs': [], 'augments': [], 'bestAllies': [], 'worstAllies': []}
    for i in range(12):
        c = 180 + 70 * i
        name = TR(img, toks, (186, c - 22, 530, c + 1))
        if not name: continue
        runs = T(toks, (186, c + 2, 400, c + 24)) or rec(img, (186, c + 2, 400, c + 24))[0]
        ov = TR(img, toks, (530, c - 22, 600, c + 2)); ovd = TR(img, toks, (530, c + 2, 600, c + 22))
        hq = TR(img, toks, (622, c - 22, 690, c + 2)); hqd = TR(img, toks, (622, c + 2, 690, c + 22))
        core = []
        for xc in (743, 795, 846, 897):
            b = (xc - 24, c - 18, xc + 24, c + 17)
            if dk(img, b) > 0.3 and np.asarray(img.crop(tuple(int(v) for v in b)).convert('L')).std() > 25:
                core.append(icon(img, b))
        aug = TR(img, toks, (978, c - 16, 1132, c + 16))
        out['souvenirs'].append({'rank': i + 1, 'name': name, 'runs': runs, 'overall': ov, 'overallDelta': ovd,
                                 'harlequin': hq, 'harlequinDelta': hqd, 'coreItems': core, 'augment': aug})
    TA = find(toks, r'Top\s*augments'); BA = find(toks, r'Best\s*allies')
    ta_y = TA['y0'] if TA else 510
    ba_y = BA['y0'] if BA else 882
    for i in range(5):
        c = 192 + 68 * i
        if c > ta_y - 20: break
        a = T(toks, (1285, c - 20, 1515, c)); b = T(toks, (1285, c, 1515, c + 21))
        if not a: continue
        out['pairs'].append({'souvenirs': [a, b.lstrip('+').strip()],
                             'overall': TR(img, toks, (1520, c - 18, 1590, c + 18)), 'harlequin': TR(img, toks, (1592, c - 18, 1660, c + 18)),
                             'peak': TR(img, toks, (1670, c - 18, 1750, c + 18)), 'median': TR(img, toks, (1752, c - 18, 1835, c + 18))})
    def pc(v):
        v = v.replace(' ', '')
        return v[1:][::-1].translate(str.maketrans('69', '96')) + '%' if v.startswith('%') else v
    for t in sorted([t for t in tokens_in(toks, 1610, ta_y + 15, 1690, ba_y - 5) if '%' in t['t']], key=lambda t: t['y0']):
        c = (t['y0'] + t['y1']) / 2
        a_ = T(toks, (1235, c - 22, 1610, c + 2)); b_ = T(toks, (1235, c + 3, 1610, c + 24))
        if not a_: continue
        out['augments'].append({'augment': a_, 'ability': b_, 'overall': t['t'], 'harlequin': TR(img, toks, (1688, c - 16, 1750, c + 16)),
                                'picked': pc(TR(img, toks, (1770, c - 16, 1835, c + 16)))})
    for i in range(6):
        x = 1228 + 114.3 * i
        py0 = ba_y + 30
        h = match_refine(img, (x - 48, py0, x + 48, py0 + 55), '../pref/heroes', size=(64, 36), top=2, inset=0.04, shift=6, restrict=lambda n: n != hero)
        v = T(toks, (x - 50, py0 + 58, x + 50, py0 + 92)) or rec(img, (x - 50, py0 + 58, x + 50, py0 + 92))[0]
        (out['bestAllies'] if i < 3 else out['worstAllies']).append({'hero': h[0][0], 'score': round(h[0][1], 2), 'delta': v.replace(' ', '')})
    return out

if __name__ == '__main__':
    pages = sorted(p[:-4] for p in os.listdir(f'{V}/pages'))[1:]  # p_001 is the tutorial example
    pool = sorted(f[:-4] for f in os.listdir('work/pref/heroes'))
    only = sys.argv[1:]
    res = {}
    for k in range(0, len(pages), 3):
        pr, ps, pv = pages[k:k + 3]
        hero, sc = hero_of(page_img(pr))
        if only and hero not in only: continue
        print(hero, sc, pr, flush=True)
        res[hero] = {'pages': [pr, ps, pv], 'rounds': rounds(pr), 'shop': shop(ps, hero), 'souvenirs': souv(pv, hero, pool)}
    json.dump(res, open(f'{V}/raw2{"_" + "_".join(only) if only else ""}.json', 'w'), indent=1)
