import json, os, re, shutil, sys
import numpy as np
from PIL import Image
sys.path.insert(0,'.')
from match import norm, match_refine, match
from icons import bgmask
V='C:/Temp/claude/s/733107266082/scratchpad/vid'
REF='C:/Temp/claude/s/733107266082/scratchpad/ref'
APP='D:/work/repos/midway-of-madness/public'
ITEMS=json.load(open(f'{REF}/items.json',encoding='utf8'))
ABIL=json.load(open(f'{REF}/abilities.json',encoding='utf8'))
HEROES=json.load(open(f'{REF}/heroes.json',encoding='utf8'))
HNAME={v['name'].replace('npc_dota_hero_',''):v['localized_name'] for v in HEROES.values()}
ICONS=json.load(open(f'{V}/icons.json'))
RAW=json.load(open(f'{V}/raw_extract.json'))
ALIAS={'aghanims_shard_roshan':'aghanims_shard','ultimate_scepter_roshan':'ultimate_scepter','ultimate_scepter_2':'ultimate_scepter',
       'dagon_2':'dagon','dagon_3':'dagon','dagon_4':'dagon','dagon_5':'dagon','necronomicon_2':'necronomicon','necronomicon_3':'necronomicon',
       'travel_boots_2':'travel_boots'}
CUSTOM={  # key: (representative crop id, label)
 'unk_horned_helm':(295,'Unidentified antique (horned helm)'),
 'unk_armored_boot':(58,'Unidentified antique (armored boot)'),
 'unk_pink_crescent':(56,'Unidentified antique (pink crescent)'),
 'unk_green_wing':(24,'Unidentified item (green wing)'),
 'unk_purple_scythe':(756,'Unidentified antique (purple scythe)'),
}
def vec(im):
    w,h=im.size; im=im.crop((int(w*.06),int(h*.06),int(w*.94),int(h*.94))).convert('RGB').resize((40,29),Image.LANCZOS)
    return norm(np.asarray(im,dtype=np.float32)).reshape(-1)
for k,(cid,_) in CUSTOM.items(): Image.open(f'{V}/crops/{cid}.png').save(f'{REF}/custom/{k}.png')
_pages={}
def pimg(p):
    if p not in _pages: _pages[p]=Image.open(f'{V}/pages/{p}.png').convert('RGB')
    return _pages[p]
CV={k:vec(Image.open(f'{V}/crops/{cid}.png')) for k,(cid,_) in CUSTOM.items()}
def resolve(m, crop):
    name,sc=m[0]
    if sc>=0.8: return ALIAS.get(name,name)
    v=vec(crop)
    ck,cs=max(((k,float(cv@v)) for k,cv in CV.items()),key=lambda x:x[1])
    if cs>=0.6 and cs>sc: return ck
    if sc>=0.55: return ALIAS.get(name,name)
    return None
used=set(); unk_misc={}
def icon_key(i):
    I=ICONS[i]
    OVR={1774:'timeless_relic',1199:'ballista',1662:'unk_armored_boot',2215:'unk_armored_boot'}
    if i in OVR: used.add(OVR[i]); return OVR[i]
    crop=Image.open(f'{V}/crops/{i}.png')
    if I['match'][0][1]<0.8:
        cm=match_refine(pimg(I['page']),I['box'],'custom',size=(40,29),top=1,inset=0.05,shift=4)[0]
        if cm[1]>=0.6 and cm[1]>I['match'][0][1]:
            used.add(cm[0]); return cm[0]
    k=resolve(I['match'],crop)
    if k is None:
        k=f'unk_{i}'; unk_misc[k]=i
    used.add(k); return k

# ---------- antique sheet ----------
im=Image.open(f'{V}/antique.png').convert('RGB')
def dmask(box, thr=45):
    a=np.asarray(im.crop(tuple(int(v) for v in box)).convert('RGB'),dtype=np.int16)
    return np.abs(a-np.array([8,17,33])).sum(axis=2)>thr
HX=[455+70*i for i in range(20)]
sheet_heroes=[match(im,(x-33,82,x+33,118),'heroes',size=(48,27),top=1)[0][0] for x in HX]
antiques=[]; ant_crops=[]
os.makedirs(f'{V}/sheetcrops',exist_ok=True)
for r in range(22):
    y=97+43.52*r; top,bot=y-19,y+18
    def keyfor(box, tag):
        m=match_refine(im,box,'items',size=(40,29),top=3,inset=0.06,shift=5)
        c=im.crop(tuple(int(v) for v in box)); p=f'{V}/sheetcrops/{tag}.png'; c.save(p)
        k=resolve(m,c)
        if k is None: k=f'unk_{tag}'; unk_misc[k]=p
        return k
    ak=keyfor((108,top,154,bot),f'a{r}')
    ak={3:'unk_armored_boot',4:'unk_pink_crescent',9:'unk_purple_scythe',14:'unk_horned_helm'}.get(r,ak)
    used.add(ak)
    from common import rec
    pre=rec(im,(196,top,232,bot))[0]
    two=pre.startswith('2')
    xs=[250,306,362] if two else [225,281,337]
    comps=[]
    for j,xc in enumerate(xs):
        b=(xc-23,top+1,xc+23,bot-1)
        g=np.asarray(im.crop(tuple(int(v) for v in b)).convert('L')).std()
        if dmask(b).mean()>0.1 and g>12:
            comps.append({'item':keyfor(b,f'a{r}c{j}'),'count':2 if (two and j==0) else 1})
    for c in comps: used.add(c['item'])
    hs=[h for h,x in zip(sheet_heroes,HX) if np.asarray(im.crop((x-30,int(y-14),x+30,int(y+14))),dtype=np.int16).std()>18]
    antiques.append({'key':ak,'components':comps,'heroes':hs})
    print(r,ak,[(c['count'],c['item']) for c in comps],len(hs))
ANT_KEYS={a['key'] for a in antiques}

# ---------- heroes ----------
AV={}
for a in antiques:
    k=a['key']
    AV[k]=CV[k] if k in CV else vec(Image.open(f'{REF}/items/{k}.png'))
def ant_key(i):
    v=vec(Image.open(f'{V}/crops/{i}.png'))
    k,sc=max(((k,float(av@v)) for k,av in AV.items()),key=lambda x:x[1])
    if sc<0.5: print('weak antique match',i,k,sc)
    used.add(k); return k
def pnum(s):
    m=re.search(r'[-+]?\d+(?:\.\d+)?',s or ''); return float(m.group(0)) if m else None
def clean_text(s):
    s=re.sub(r'\s+',' ',s or '').strip()
    return s
def gain(cell):
    if not cell: return None
    v=next((c for c in cell if re.match(r'^[-+]\d',c.replace(' ',''))),None)
    rd=next((c for c in cell if c is not v),'')
    return {'value':(v or '').replace(' ',''),'round':rd}
# vocabulary to fix OCR names: build from majority spellings
from collections import Counter
souv_names=Counter(); aug_names=Counter()
for h,d in RAW.items():
    for s in d['souvenirs']['souvenirs']: souv_names[clean_text(s['name'])]+=1
    for p in d['souvenirs']['pairs']:
        for n in p['souvenirs']: souv_names[clean_text(n)]+=1
import difflib
def canon(n, vocab):
    n=clean_text(n)
    if vocab[n]>=2: return n
    c=difflib.get_close_matches(n,[k for k,v in vocab.items() if v>=2],n=1,cutoff=0.8)
    return c[0] if c else n
def ability_name(hero, s):
    s=clean_text(s)
    names=[ABIL[a]['dname'] for a in ABIL if a.startswith(hero) and ABIL[a].get('dname')] if False else None
    return s
# per-hero ability dnames
HA=json.load(open(f'{REF}/hero_abilities.json',encoding='utf8'))
def hero_abil_names(h):
    return [ABIL[a]['dname'] for a in HA['npc_dota_hero_'+h]['abilities'] if a in ABIL and ABIL[a].get('dname')]
cues=json.load(open(f'{V}/cues.json'))
ALIASES={'gyrocopter':['gyrocopter','gyro'],'lina':['lina'],'legion_commander':['legion commander','legion'],'sniper':['sniper'],'kunkka':['kunkka','kunka'],
 'shredder':['timbersaw','timber saw'],'crystal_maiden':['crystal maiden','cm '],'dark_seer':['dark seer'],'hoodwink':['hoodwink'],'axe':['axe'],
 'muerta':['muerta'],'troll_warlord':['troll'],'venomancer':['venomancer','veno'],'kez':['kez','falcon lombardi'],'void_spirit':['void spirit'],
 'largo':['largo'],'snapfire':['snapfire'],'techies':['techies'],'marci':['marci','marcy'],'mirana':['mirana']}
# sentence split with times
sents=[]; buf=''; t0=None
for t,x in cues:
    if t0 is None: t0=t
    buf+=' '+x
    while True:
        m=re.search(r'[.!?](\s|$)',buf)
        if not m: break
        sents.append((t0,buf[:m.end()].strip())); buf=buf[m.end():]; t0=t
FIX={'Kunka':'Kunkka','TimberSaw':'Timbersaw','Timber Saw':'Timbersaw','Marcy':'Marci','Cogliostro':'Cagliostro'}
def fx(s):
    for a,b in FIX.items(): s=s.replace(a,b)
    return s
heroes=[]
for h,d in RAW.items():
    R=d['rounds']; S=d['souvenirs']; P=d['shop']
    rounds=[]
    for r in R['rounds']:
        stats={k:{'avg':r[k]['avg'],'iqr':r[k]['iqr']} for k in ('damage','physical','magical','kills','damageTaken','deaths','goldEarned')}
        sbd=r['successByDifficulty']
        rounds.append({'round':r['round'],'successAll':r['successAll'],'d0':sbd['d0'],'d1':sbd['d1'],'d2':sbd['d2'],'stats':stats})
    an=hero_abil_names(h)
    def abil(s):
        s=clean_text(s)
        if s in ('Any','',None): return s or ''
        c=difflib.get_close_matches(s,an,n=1,cutoff=0.7)
        return c[0] if c else s
    souvs=[]
    for s in S['souvenirs']:
        souvs.append({'rank':s['rank'],'name':canon(s['name'],souv_names),'runs':re.sub(r'[^\d.kM]','',s['runs'].split('run')[0]),
            'winRate':s['winRate'].replace(' ',''),'delta':s['delta'].replace(' ',''),'lowSample':s.get('lowSample',False),
            'coreItems':[icon_key(i) for i in s['coreItems']],'augment':abil(s['augmentToChase'])})
    pairs=[{'souvenirs':[canon(n,souv_names) for n in p['souvenirs']],'winRate':p['winRate'],'peakDamage':p['peakDamage'],'lowSample':p['lowSample']} for p in S['pairs']]
    augs=[]
    for a in S['augments']:
        ab=clean_text(a['ability'])
        abn=abil(ab) if ab!='Any' else 'Any'
        if abn==ab: abn=canon(ab,souv_names)
        augs.append({'augment':re.sub(r'(?<=[a-z])(rco|o|der|ew|on)$','',clean_text(a['augment'])) if False else clean_text(a['augment']),'ability':abn,'winRate':a['winRate'],'picked':a['picked'],'lowSample':a['lowSample']})
    ally=lambda L:[{'hero':x['hero'],'delta':x['delta']} for x in L]
    fs=[{'label':clean_text(sec['label']),'items':[dict({'item':icon_key(it['icon'])},**({'when':it['when']} if it.get('when') else {})) for it in sec['items']]} for sec in P['firstShop']]
    def build(b):
        if not b: return None
        lv=[]
        for k,sc in b['levels']:
            lv.append(f'{h}__{k}' if k and sc>=0.55 else None)
        return {'info':re.sub(r'^(Secondary build|Skill build)\s*','',b['info']),'levels':lv}
    iwr=[{'item':icon_key(x['icon']),'passed':x['passed'],'purchased':x['purchased'],'gainLow':gain(x['gainLow']),'gainHigh':gain(x['gainHigh']),
          'passVsBuy':x['passVsBuy'].replace(' ',''),'pinVsPass':x['pinVsPass'].replace(' ','')} for x in P['itemWinRates']]
    ants=[ant_key(i) for i in P['antiques']]
    npcs=[]
    for n in P['npcs']:
        opts=[]
        for o in n['options']:
            v=o['verdict'].replace(' ','')
            mm=re.match(r'(Take|Skip|Even)?([-+]\d+(?:\.\d+)?)',v)
            verdict=(mm.group(1) or '') if mm else v.replace('Fewruns','Few runs')
            if mm and not mm.group(1): verdict=''
            opts.append({'choice':clean_text(o['choice']),'verdict':verdict or ('Few runs' if 'ew' in v else ''),'value':float(mm.group(2)) if mm else None})
        npcs.append({'name':clean_text(n['name']),'options':opts})
    al=ALIASES[h]
    com=[]
    for t,s in sents:
        if t<368: continue
        if any(re.search(r'\b'+re.escape(a.strip())+r'\b',s,re.I) for a in al):
            com.append({'t':round(t),'text':fx(s)})
    hd=R['header']
    heroes.append({'key':h,'name':HNAME.get(h,h),'winRate':pnum(hd['winRate']),'games':hd['games'],'sinceLaunch':hd['sinceLaunch'],
        'rounds':rounds,'souvenirs':souvs,'pairs':pairs,'augments':augs,'bestAllies':ally(S['bestAllies']),'worstAllies':ally(S['worstAllies']),
        'shop':{'firstShop':fs,'skillBuild':build(P['skillBuild']),'secondaryBuild':build(P['secondaryBuild']),'itemWinRates':iwr,'antiques':ants,'npcs':npcs},
        'commentary':com})
# antique availability: antique sheet is ground truth; compare counts with each hero's shop page
for H in heroes:
    sheet_list=[a['key'] for a in antiques if H['key'] in a['heroes']]
    if len(sheet_list)!=len(H['shop']['antiques']): print('antique count mismatch',H['key'],len(sheet_list),len(H['shop']['antiques']))
    H['shop']['antiques']=sheet_list
# ---------- write assets ----------
os.makedirs(f'{APP}/data',exist_ok=True)
for d in ('items','heroes','abilities','unk'): os.makedirs(f'{APP}/icons/{d}',exist_ok=True)
items={}
def add_item(k):
    if k in items: return
    if k in CUSTOM:
        Image.open(f'{V}/crops/{CUSTOM[k][0]}.png').save(f'{APP}/icons/unk/{k}.png')
        items[k]={'name':CUSTOM[k][1],'icon':f'icons/unk/{k}.png','unidentified':True}
    elif k.startswith('unk_'):
        src=unk_misc[k]; src=f'{V}/crops/{src}.png' if isinstance(src,int) else src
        Image.open(src).save(f'{APP}/icons/unk/{k}.png')
        items[k]={'name':'Unidentified item','icon':f'icons/unk/{k}.png','unidentified':True}
    else:
        it=ITEMS.get(k,{})
        shutil.copy(f'{REF}/items/{k}.png',f'{APP}/icons/items/{k}.png')
        comps=[c for c in (it.get('components') or [])]
        items[k]={'name':it.get('dname',k),'icon':f'icons/items/{k}.png','cost':it.get('cost'),'components':comps or None}
        for c in comps:
            if os.path.exists(f'{REF}/items/{c}.png'): add_item(c)
for k in sorted(used): add_item(k)
for a in antiques:
    items[a['key']]['antique']=True
for h in HNAME:
    pass
hk=set(sheet_heroes)|{x['hero'] for H in heroes for x in H['bestAllies']+H['worstAllies']}|set(RAW)
for h in hk:
    shutil.copy(f'{REF}/heroes/{h}.png',f'{APP}/icons/heroes/{h}.png')
abilities={}
for H in heroes:
    for b in (H['shop']['skillBuild'],H['shop']['secondaryBuild']):
        for k in (b or {}).get('levels',[]):
            if k and k not in abilities:
                h,a=k.split('__',1)
                shutil.copy(f'{REF}/abilities/{k}.png',f'{APP}/icons/abilities/{k}.png')
                abilities[k]={'name':ABIL[a].get('dname',a),'icon':f'icons/abilities/{k}.png'}
# manual corrections verified against the video frames
for H in heroes:
    if H['key']=='crystal_maiden': H['worstAllies'][2]['hero']='troll_warlord'
    # Checked by eye against the frames: OCR read CM's finale "42%" as 8, and Hoodwink's difficulty-1 line
    # ends under the finale dot (extrapolated from its last visible segment).
    for R in H['rounds']:
        if R['round']=='Finale' and H['key']=='crystal_maiden': R['successAll']=42.0
        if R['round']=='Finale' and H['key']=='hoodwink' and R['d1'] is None: R['d1']=57.4
heroes.sort(key=lambda x:x['name'])
json.dump(heroes,open(f'{APP}/data/heroes.json','w'),indent=1)
json.dump(items,open(f'{APP}/data/items.json','w'),indent=1)
json.dump(abilities,open(f'{APP}/data/abilities.json','w'),indent=1)
json.dump(antiques,open(f'{APP}/data/antiques.json','w'),indent=1)
shutil.copy(f'{V}/guide.json',f'{APP}/data/guide.json')
from verify import sheet
ents=[]
for k,src in unk_misc.items():
    if k not in used: continue
    p=f'{V}/crops/{src}.png' if isinstance(src,int) else src
    m=ICONS[src]['match'] if isinstance(src,int) else [('?',0)]
    ents.append((k,Image.open(p),m))
sheet(ents,f'{V}/ver_misc.png')
mid=[i for i in ICONS if 0.55<=i['match'][0][1]<0.8]
import collections
print('mid-confidence', len(mid), collections.Counter(ALIAS.get(i['match'][0][0],i['match'][0][0]) for i in mid).most_common())
print('items',len(items),'unk misc',len(unk_misc),'abilities',len(abilities))
