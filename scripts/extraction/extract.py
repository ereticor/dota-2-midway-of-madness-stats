from icons import *
import json, re, sys
ICONS = []  # occurrences
def icon(img, b, page, kind='item', top=3):
    m = item_at(img, b, top)
    i = len(ICONS)
    crop = img.crop(tuple(int(v) for v in b))
    os.makedirs(f'{V}/crops', exist_ok=True)
    crop.save(f'{V}/crops/{i}.png')
    ICONS.append({'id': i, 'page': page, 'box': [round(v,1) for v in b], 'match': m, 'kind': kind})
    return i
def dk(img, box, thr=45):
    a=np.asarray(img.crop(tuple(int(v) for v in box)).convert('RGB'),dtype=np.int16)
    bg=np.median(a.reshape(-1,3),axis=0) if False else np.array([14,22,40])
    return (np.abs(a-bg).sum(axis=2)>thr).mean()
ROUND_NAMES = ['1-1','1-2','1-3','Boss 1','Side 1','2-1','2-2','2-3','Boss 2','Side 2','3-1','3-2','3-3','Finale']
COLX = [296 + 115.85*i for i in range(14)]
def clean_num(t):
    t = t.replace(' ','').replace('O','0').replace('o','0').replace(',','.')
    return t
def header(img, toks):
    wr = tokens_in(toks, 1560, 30, 1670, 95)
    wr = next((t['t'] for t in wr if '%' in t['t']), None)
    if not wr: wr = rec(img,(1580,40,1665,85))[0]
    games = tokens_in(toks, 1600, 75, 1745, 105)
    g = None
    for t in games:
        m = re.search(r'over\s*([\d.]+\s*[kM])\s*games', t['t'])
        if m: g = m.group(1).replace(' ','')
    if not g: 
        m = re.search(r'([\d.]+[kM])', rec(img,(1620,82,1740,100))[0]); g = m.group(1) if m else None
    sl = rec(img,(1795,52,1862,82))[0]
    return {'winRate': wr.replace(' ',''), 'games': g, 'sinceLaunch': sl}
def txt(img, toks, box, minscore=0.85):
    ts = tokens_in(toks, *box)
    ts = [t for t in ts if t['s']>=minscore]
    if ts: return ' '.join(t['t'] for t in ts).strip()
    return rec(img, box)[0]
def numclean(t):
    t = t.replace(' ','').replace('O','0').replace('o','0').replace(',','.')
    m = re.search(r'-?\d+(?:\.\d+)?[kM]?', t)
    return m.group(0) if m else t
def pct(s):
    m = re.search(r'(-?\d+(?:\.\d+)?)', s or ''); return float(m.group(1)) if m else None

# ---------------- ROUNDS ----------------
ROWS = [('damage',476,499),('physical',526,549),('magical',572,595),('kills',626,649),('damageTaken',684,707),('deaths',742,765),('goldEarned',800,823)]
def trace(img, color, x):
    for off in (0, 10, -10, 15, -15):
        v = _trace(img, color, x+off)
        if v is not None: return v
    return None
def _trace(img, color, x):
    a = np.asarray(img.crop((int(x)-1,125,int(x)+2,420)).convert('RGB'),dtype=np.int16).mean(axis=1)
    d = np.abs(a - np.array(color)).sum(axis=1)
    i = int(np.argmin(d))
    if d[i] > 70: return None
    # take center of all close pixels
    ys = np.where(d < d[i]+25)[0]
    ys = ys[np.abs(ys-i) < 6]
    y = 125 + ys.mean()
    return round((410 - y)/2.55, 1)
def rounds(page):
    img = page_img(page); toks = ocr(page)
    out = {'header': header(img, toks), 'rounds': []}
    # All runs labels from det-OCR near each column
    for i,x in enumerate(COLX):
        lab = [t for t in tokens_in(toks, x-60, 110, x+60, 300) if '%' in t['t']]
        allr = None
        if lab:
            s = lab[0]['t'].replace(' ','')
            if s.startswith('%'): s = s[1:][::-1].translate(str.maketrans('69','96')) + '%'
            allr = pct(s)
        r = {'round': ROUND_NAMES[i], 'successAll': allr,
             'successByDifficulty': {k: trace(img, c, x) for k,c in (('d0',(113,171,225)),('d1',(222,199,125)),('d2',(215,119,114)))}}
        for key,yb,ys in ROWS:
            big = rec(img,(x-55,yb-4,x+55,yb+22))[0]
            small = rec(img,(x-55,ys-1,x+55,ys+16))[0]
            parts = re.split(r'[-–—~]', clean_num(small))
            r[key] = {'avg': numclean(big), 'iqr': [numclean(p) for p in parts if p][:2]}
        out['rounds'].append(r)
    return out

# ---------------- SOUVENIRS ----------------
def pv(img, toks, box):
    ts=[t['t'].replace(' ','') for t in tokens_in(toks,*box)]
    cand=ts+[rec(img,box)[0].replace(' ','')]
    for v in cand:
        m=re.fullmatch(r'[-+]?\d+(?:\.\d+)?',v)
        if m: return v
    # dark pixels only -> dash / empty
    return '–'
def star(img, x, c):
    a=np.asarray(img.crop((x-4,c-20,x+8,c-6)).convert('L'),dtype=np.int16)
    return bool((a>120).sum() >= 4)
def souv(page, hero):
    img = page_img(page); toks = ocr(page)
    out = {'header': header(img, toks), 'souvenirs': [], 'pairs': [], 'augments': [], 'bestAllies': [], 'worstAllies': []}
    for i in range(12):
        c = 180 + 70*i
        name = txt(img,toks,(186,c-22,540,c+1))
        runs = txt(img,toks,(186,c+3,400,c+24))
        wr = txt(img,toks,(548,c-22,625,c+1))
        dl = txt(img,toks,(548,c+3,625,c+24))
        core = []
        for xc in (678,738,797,856):
            b=(xc-26,c-20,xc+26,c+19)
            if dk(img,b) > 0.3 and np.asarray(img.crop(tuple(int(v) for v in b)).convert('L')).std() > 25:
                core.append(icon(img,b,page,'core'))
        aug = txt(img,toks,(938,c-16,1132,c+16))
        if not name: continue
        out['souvenirs'].append({'rank':i+1,'name':name,'runs':runs,'winRate':wr,'delta':dl,'coreItems':core,'augmentToChase':aug,'lowSample':star(img,616,c)})
    TA = find(toks, r'Top\s*augments'); BA = find(toks, r'Best\s*allies')
    ta_y = TA['y0'] if TA else 506
    ba_y = BA['y0'] if BA else 872
    for i in range(5):
        c = 180 + 68*i
        if c > ta_y - 20: break
        a = txt(img,toks,(1290,c-20,1630,c)); b = txt(img,toks,(1290,c,1630,c+21))
        wr = txt(img,toks,(1640,c-18,1715,c+18)); pk = txt(img,toks,(1732,c-18,1840,c+18))
        if a: out['pairs'].append({'souvenirs':[a, b.lstrip('+').strip()], 'winRate':wr, 'peakDamage':pk, 'lowSample': star(img,1702,c)})
    anchors = sorted([t for t in tokens_in(toks,1630,ta_y+10,1725,ba_y-5) if '%' in t['t']], key=lambda t:t['y0'])
    for t in anchors:
        c = (t['y0']+t['y1'])/2
        a_ = txt(img,toks,(1240,c-22,1630,c+3)); b_ = txt(img,toks,(1240,c+4,1630,c+27))
        pk = txt(img,toks,(1732,c-18,1800,c+18))
        if a_: out['augments'].append({'augment':a_,'ability':b_,'winRate':t['t'],'picked':pk,'lowSample': star(img,1702,c)})
    for i in range(6):
        x = 1228 + 114.3*i
        py0 = ba_y + 33
        POOL={'gyrocopter','lina','legion_commander','sniper','kunkka','shredder','crystal_maiden','axe','dark_seer','hoodwink','muerta','troll_warlord','void_spirit','venomancer','kez','largo','snapfire','mirana','marci','techies'}
        h = [m for m in match(img,(x-48,py0,x+48,py0+55),'heroes',size=(64,36),top=40,inset=0.04) if m[0] in POOL][0]
        v = txt(img,toks,(x-50,py0+55,x+50,py0+88))
        (out['bestAllies'] if i<3 else out['worstAllies']).append({'hero':h[0],'score':round(h[1],2),'delta':v})
    return out

# ---------------- SHOP ----------------
def abil_at(img,b,hero):
    names,_ = load_refs('abilities',(32,32),(0.1,0.1,0.9,0.9))
    r = match(img,b,'abilities',size=(32,32),top=40,inset=0.1)
    r = [x for x in r if x[0].startswith(hero+'__')]
    return (r[0][0].split('__',1)[1], round(r[0][1],2)) if r else (None,0)
def shop(page, hero):
    img = page_img(page); toks = ocr(page)
    out = {'header': header(img, toks), 'firstShop': [], 'skillBuild': None, 'secondaryBuild': None, 'itemWinRates': [], 'antiques': [], 'npcs': []}
    labels = [t for t in toks if t['x0']<120 and re.match(r'(After|Later)', t['t'])]
    labels.sort(key=lambda t:t['y0'])
    sb = find(toks, r'^Skill build')
    ybot = sb['y0']-8 if sb else 470
    bands = row_bands(img,(188,150,660,ybot),thr=0.04,minh=20)
    for li,l in enumerate(labels):
        ytop = l['y0']-12; ynext = labels[li+1]['y0']-12 if li+1<len(labels) else ybot
        sec = {'label': l['t'], 'items': []}
        for (t,b) in bands:
            if not (ytop <= (t+b)/2 < ynext): continue
            if l['t'].startswith('Later'):
                inl = [x for x in toks if x['x0']>180 and x['x1']<660 and t-6<(x['y0']+x['y1'])/2<b+6]
                ics = seg_icons(img,(188,t,660,b),excl=inl)
                for ic in ics:
                    lab = [x for x in inl if x['x1']<ic[0]+5]
                    lab = lab[-1]['t'] if lab else ''
                    sec['items'].append({'when':lab,'icon':icon(img,ic,page,'shop')})
            else:
                for ic in grid_icons(img,191,t,b,660):
                    sec['items'].append({'icon':icon(img,ic,page,'shop')})
        out['firstShop'].append(sec)
    for key,pat in (('skillBuild',r'^Skill build'),('secondaryBuild',r'^Secondary build')):
        L = find(toks, pat)
        if not L: continue
        info = [t['t'] for t in tokens_in(toks,160,L['y0']-4,660,L['y1']+4)]
        y0 = L['y0'] + (47 if key=='skillBuild' else 22)
        # locate icon band below label
        bands2 = row_bands(img,(70,int(L['y1'])+2,660,int(L['y1'])+80),thr=0.3,minh=18)
        if not bands2: continue
        t,b = bands2[-1] if key=='skillBuild' else bands2[0]
        seq=[]
        for i in range(15):
            x = 91 + 39.15*i
            seq.append(abil_at(img,(x-17,t,x+17,b),hero))
        out[key] = {'info': ' '.join(info), 'levels': seq}
    # item win rates
    for i in range(12):
        c = 198 + 39*i
        row = tokens_in(toks, 760, c-18, 1130, c+18)
        pcts = sorted([t for t in row if '%' in t['t']], key=lambda t:t['x0'])
        if not pcts: break
        b = (703, c-17, 747, c+15)
        def cell(x0,x1):
            return [t['t'] for t in tokens_in(toks, x0, c-21, x1, c+21)]
        out['itemWinRates'].append({
            'icon': icon(img,b,page,'wr'),
            'passed': pcts[0]['t'] if pcts else None,
            'purchased': pcts[1]['t'] if len(pcts)>1 else None,
            'gainLow': cell(1195,1265), 'gainHigh': cell(1420,1500),
            'passVsBuy': pv(img,toks,(1580,c-17,1690,c+17)), 'pinVsPass': pv(img,toks,(1740,c-17,1850,c+17))})
    A = find(toks, r'Available Antiques')
    if A:
        def grayish(x,y):
            L=np.asarray(img.crop((int(x)-10,int(y)-10,int(x)+10,int(y)+12)).convert('L'),dtype=np.int16)
            best_=0.0
            for r in range(0,L.shape[0]-4):
                for c in range(0,L.shape[1]-6):
                    w=L[:,c:c+6]
                    v=min(w[r].min(), w[r+3:r+5].max(axis=0).min()) - max(w[r+1:r+3].max(), 0)
                    sc_=1.0 if (w[r].min()>130 and w[r+3:r+5].max(axis=0).min()>130 and w[r+1:r+3].max()<110 and (w[r-2].max() if r>=2 else 0)<110) else 0.0
                    if sc_>best_: best_=sc_
            return best_
        y1 = A['y1'] + 30
        best=None
        for n in (4,5,6,7):
            p=(1856-692+8)/n
            sc=np.mean([grayish(692+p*k+60, y1) for k in range(n)])
            if best is None or sc>best[0]: best=(sc,n,p)
        _,n,p = best
        for r_ in range(3):
            y = y1 + 46*r_
            for k in range(n):
                if grayish(692+p*k+60, y) < 0.05: continue
                x = 692 + p*k + 28
                b = (x-20, y-17, x+20, y+15)
                out['antiques'].append(icon(img,b,page,'antique'))
    N = find(toks, r'^NPC Strategy')
    if N:
        for r_ in range(2):
            ytop = N['y1'] + 25 + 136*r_
            for k in range(8):
                x0 = 64 + 225*k
                box = tokens_in(toks, x0, ytop, x0+218, ytop+130)
                if not box: continue
                name = box[0]['t']
                lines = {}
                for t in box[1:]:
                    yk = round(((t['y0']+t['y1'])/2)/19)
                    lines.setdefault(yk, []).append(t)
                opts=[]
                for yk in sorted(lines):
                    ts = sorted(lines[yk], key=lambda t:t['x0'])
                    left = ' '.join(t['t'] for t in ts if t['x0'] < x0+125)
                    right = ' '.join(t['t'] for t in ts if t['x0'] >= x0+125)
                    if re.fullmatch(r'[0O口□\s]*', left) and not right: continue
                    opts.append({'choice': left, 'verdict': right})
                out['npcs'].append({'name': name, 'options': opts})
    return out

if __name__ == '__main__':
    pages = json.load(open(f'{V}/pagemap.json'))
    res = {}
    only = sys.argv[1:] 
    for hero, ps in pages.items():
        if only and hero not in only: continue
        print(hero, flush=True)
        res[hero] = {'rounds': rounds(ps['rounds']), 'shop': shop(ps['shop'], hero), 'souvenirs': souv(ps['souv'], hero)}
    json.dump(ICONS, open(f'{V}/icons{"_"+"_".join(only) if only else ""}.json','w'))
    json.dump(res, open(f'{V}/raw_extract{"_"+"_".join(only) if only else ""}.json','w'), indent=1)
