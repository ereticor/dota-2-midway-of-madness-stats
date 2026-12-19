"""Turn raw2.json (extract2.py) into the site's public/data/heroes.json for the December 19 video.
Also adds missing items, unidentified icons and ability icons. Run from the folder holding work/."""
import difflib, json, os, re, shutil

V = 'work/vid'
REF = 'work/ref'
APP = 'D:/work/repos/midway-of-madness/public'
RAW = json.load(open(f'{V}/raw2.json'))
ITEMS = json.load(open(f'{APP}/data/items.json', encoding='utf8'))
ABIL_OUT = json.load(open(f'{APP}/data/abilities.json', encoding='utf8'))
GAME = json.load(open(f'{APP}/data/game.json', encoding='utf8'))
# the first video's sheets, as committed before this rebuild
OLD = {h['key']: h for h in json.load(open('old_heroes.json', encoding='utf8'))}
DC_ITEMS = json.load(open(f'{REF}/items.json', encoding='utf8'))
DC_ABIL = json.load(open(f'{REF}/abilities.json', encoding='utf8'))
INFO = json.load(open(f'{V}/v.info.json', encoding='utf8'))

def clean(s):
    return re.sub(r'\s+', ' ', s or '').strip()

def pct(s):
    s = (s or '').replace(' ', '')
    if s.startswith('%'): s = s[1:][::-1].translate(str.maketrans('69', '96'))
    m = re.search(r'\d+(?:\.\d+)?', s)
    return f'{m.group(0)}%' if m else None

def signed(s):
    s = (s or '').replace(' ', '').replace('—', '-').replace('–', '-')
    m = re.search(r'[-+]?\d+(?:\.\d+)?', s)
    if not m: return None
    v = m.group(0)
    return v if v[0] in '+-' or v in ('0', '0.0') else '+' + v

def nums(s):
    return re.findall(r'\d+(?:\.\d+)?[kM]?', (s or '').replace(',', '.').replace(' ', ''))

# ---------- items ----------
os.makedirs(f'{APP}/icons/items', exist_ok=True)
os.makedirs(f'{APP}/icons/unk', exist_ok=True)
added = []

def item(ic):
    if ic.get('crop'):
        k = 'v2_' + ic['crop']
        if k not in ITEMS:
            shutil.copy(f'{V}/unk/{ic["crop"]}.png', f'{APP}/icons/unk/{k}.png')
            ITEMS[k] = {'name': 'Unidentified item', 'icon': f'icons/unk/{k}.png', 'unidentified': True}
        return k
    k = ic['key']
    if k not in ITEMS:
        it = DC_ITEMS.get(k, {})
        shutil.copy(f'{REF}/items/{k}.png', f'{APP}/icons/items/{k}.png')
        ITEMS[k] = {'name': it.get('dname', k), 'icon': f'icons/items/{k}.png', 'cost': it.get('cost'), 'components': it.get('components') or None}
        added.append(k)
    return k

# ---------- souvenirs ----------
SNAMES = {clean(v['name']).lower(): k for k, v in GAME['souvenirs'].items()}

def souvenir_key(name):
    n = clean(name).lower().replace('’', "'")
    if n in SNAMES: return SNAMES[n]
    c = difflib.get_close_matches(n, list(SNAMES), n=1, cutoff=0.72)
    return SNAMES[c[0]] if c else None

def souvenir_name(name):
    k = souvenir_key(name)
    return GAME['souvenirs'][k]['name'] if k else clean(name)

# ---------- abilities ----------
def ability(hero, k, score):
    if not k or score < 0.12: return None
    key = f'{hero}__{k}'
    if key not in ABIL_OUT:
        shutil.copy(f'{REF}/abilities/{key}.png', f'{APP}/icons/abilities/{key}.png')
        name = DC_ABIL.get(k, {}).get('dname') or k.replace(hero + '_', '').replace('_', ' ').title()
        ABIL_OUT[key] = {'name': name, 'icon': f'icons/abilities/{key}.png'}
    return key

def ability_names(hero):
    return [v['name'] for k, v in ABIL_OUT.items() if k.startswith(hero + '__')] + \
           [v.get('dname') for k, v in DC_ABIL.items() if k.startswith(hero + '_') and v.get('dname')]

def build(hero, b):
    if not b: return None
    info = re.sub(r'^(Secondary build|Skill build)\s*', '', clean(b['info']))
    return {'info': info, 'levels': [ability(hero, k, sc) for k, sc in b['levels']]}

# ---------- NPCs ----------
def npc_opt(o):
    v = o['verdict'].replace(' ', '')
    m = re.match(r'(Take|Skip|Even)?([-+]?\d+(?:\.\d+)?)', v)
    if m:
        return {'choice': clean(o['choice']), 'verdict': m.group(1) or 'Even', 'value': float(m.group(2))}
    return {'choice': clean(o['choice']), 'verdict': 'Few runs' if 'ew' in v else '', 'value': None}

# ---------- heroes ----------
GNAME = {h['key']: h['name'] for h in GAME['heroes']}
STATS = ('damage', 'physical', 'magical', 'kills', 'damageTaken', 'deaths', 'goldEarned')
heroes = []
for h, d in RAW.items():
    R, S, P = d['rounds'], d['shop'], d['souvenirs']
    hd = R['header']
    rounds = []
    for r in R['rounds']:
        stats = {}
        for k in STATS:
            c = r[k]
            hq = []
            for part in c['hq']: hq += nums(part)
            stats[k] = {'avg': c['avg'], 'iqr': c['iqr'][:2], 'hq': hq[:2] if len(hq) >= 2 else None}
        bd = r['byDifficulty']
        rounds.append({'round': r['round'], 'successAll': r['successAll'], 'clown': bd.get('clown'), 'joker': bd.get('joker'),
                       'jester': bd.get('jester'), 'harlequin': bd.get('harlequin'), 'stats': stats})
    an = ability_names(h)

    def abil_name(s):
        s = clean(s)
        c = difflib.get_close_matches(s, an, n=1, cutoff=0.75)
        return c[0] if c else s

    souvs = []
    for s in P['souvenirs']:
        runs = re.sub(r'[^\d.kM,]', '', s['runs'].split('run')[0]).replace(',', '')
        souvs.append({'rank': s['rank'], 'name': souvenir_name(s['name']), 'key': souvenir_key(s['name']), 'runs': runs,
                      'winRate': pct(s['overall']), 'delta': signed(s['overallDelta']),
                      'harlequin': pct(s['harlequin']), 'harlequinDelta': signed(s['harlequinDelta']),
                      'lowSample': False, 'coreItems': [item(c) for c in s['coreItems']], 'augment': abil_name(s['augment'])})
    pairs = []
    for p in P['pairs']:
        names = [souvenir_name(n) for n in p['souvenirs']]
        pairs.append({'souvenirs': names, 'keys': [souvenir_key(n) for n in p['souvenirs']], 'winRate': pct(p['overall']),
                      'harlequin': pct(p['harlequin']), 'peakDamage': clean(p['peak']).replace(' ', ''), 'medianDamage': clean(p['median']).replace(' ', ''),
                      'lowSample': False})
    augs = []
    for a in P['augments']:
        ab = clean(a['ability'])
        abn = abil_name(ab)
        if abn == ab and souvenir_key(ab): abn = souvenir_name(ab)
        augs.append({'augment': clean(a['augment']), 'ability': abn, 'winRate': pct(a['overall']),
                     'harlequin': pct(a['harlequin']), 'picked': pct(a['picked']), 'lowSample': False})
    first = [{'label': clean(sec['label']), 'items': [dict({'item': item(it)}, **({'when': clean(it['when'])} if it.get('when') else {}))
                                                     for it in sec['items']]} for sec in S['firstShop']]
    value = [{'item': item({'key': x['item'], 'score': x['score']}), 'firstOffer': signed(x['firstOffer']), 'ownBy31': signed(x['ownBy31'])}
             for x in S['itemValue']]
    gh = next(g for g in GAME['heroes'] if g['key'] == h)
    old = OLD.get(h)
    heroes.append({
        'key': h, 'name': GNAME.get(h, h),
        'winRate': float(pct(hd['winRate'])[:-1]), 'games': hd['games'], 'sinceLaunch': hd['since'], 'runs': hd['runs'],
        'previous': {'winRate': old['winRate'], 'games': old['games']} if old else None,
        'rounds': rounds, 'souvenirs': souvs, 'pairs': pairs, 'augments': augs,
        'bestAllies': [{'hero': a['hero'], 'delta': signed(a['delta'])} for a in P['bestAllies']],
        'worstAllies': [{'hero': a['hero'], 'delta': signed(a['delta'])} for a in P['worstAllies']],
        'shop': {'firstShop': first, 'skillBuild': build(h, S['skillBuild']), 'secondaryBuild': build(h, S['secondaryBuild']),
                 'itemValue': value, 'antiques': gh.get('antiques') or [], 'npcs': [{'name': clean(n['name']), 'options': [npc_opt(o) for o in n['options'] if clean(o['choice'])]} for n in S['npcs']]},
        'commentary': old['commentary'] if old else [],
    })

heroes.sort(key=lambda x: x['name'])
json.dump(heroes, open(f'{APP}/data/heroes.json', 'w', encoding='utf8'), separators=(',', ':'), ensure_ascii=False)
json.dump(ITEMS, open(f'{APP}/data/items.json', 'w', encoding='utf8'), separators=(',', ':'), ensure_ascii=False)
json.dump(ABIL_OUT, open(f'{APP}/data/abilities.json', 'w', encoding='utf8'), separators=(',', ':'), ensure_ascii=False)
for g in GAME['heroes']: g['inVideo'] = any(x['key'] == g['key'] for x in heroes)
json.dump(GAME, open(f'{APP}/data/game.json', 'w', encoding='utf8'), separators=(',', ':'), ensure_ascii=False)
print('heroes', len(heroes), 'items added', added, 'unknown', sum(1 for k in ITEMS if k.startswith('v2_unk')))
unmapped = sorted({s['name'] for x in heroes for s in x['souvenirs'] if not s['key']} | {n for x in heroes for p in x['pairs'] for n, k in zip(p['souvenirs'], p['keys']) if not k})
print('souvenirs without a game key:', unmapped)
