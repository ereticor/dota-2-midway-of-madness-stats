"""Merge current game data (patch 7.42b datamines) into the app data built from the video.

Inputs
  video_data/*.json                       app data built from the video by build.py (unchanged copy)
  gh/midway-helper/data/items.json        htmyname/midway-helper: items, recipes, tooltips, per-hero item pools
  gh/midway-helper/data/icons/*.png
  gh/midway-of-madness-wiki/data.json     stasjan11/midway-of-madness-wiki: heroes, antique pools, souvenirs, augments
  gh/midway-of-madness-wiki/assets/items/*.png

Output: public/data/{heroes,items,antiques,abilities,guide,game}.json in the app, with every item re-keyed to its
game id without the 'item_' prefix (e.g. dc_apex, treads_of_ermacor).
"""
import json, os, re, shutil, sys, html, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = sys.argv[1] if len(sys.argv) > 1 else 'D:/work/repos/midway-of-madness/public'
VD = f'{ROOT}/video_data'
MH = f'{ROOT}/gh/midway-helper/data'
SW = f'{ROOT}/gh/midway-of-madness-wiki'

load = lambda p: json.load(open(p, encoding='utf8'))
VH, VI, VA = load(f'{VD}/heroes.json'), load(f'{VD}/items.json'), load(f'{VD}/antiques.json')
M = load(f'{MH}/items.json')
S = load(f'{SW}/data.json')
MI = M['items']

# ---- video key -> game key -------------------------------------------------------------
# Keys that name a different item in the game (mode items, renamed ids, and the 5 icons the video
# could not identify, which the game data resolves).
REKEY = {
    'spell_prism': 'dc_spell_prism', 'paladin_sword': 'dc_paladin_sword', 'timeless_relic': 'dc_timeless_relic',
    'giants_ring': 'dc_giants_ring', 'elven_tunic': 'dc_elven_tunic', 'force_boots': 'dc_force_boots',
    'ballista': 'dc_ballista', 'spy_gadget': 'dc_telescope', 'trickster_cloak': 'dc_trickster_cloak',
    'havoc_hammer': 'dc_havoc_hammer', 'minotaur_horn': 'dc_minotaur_horn', 'penta_edged_sword': 'dc_penta_edged_sword',
    'princes_knife': 'dc_princes_knife', 'trident': 'dc_trident', 'angels_demise': 'dc_khanda', 'vambrace': 'dc_vambrace',
    'enchanted_quiver': 'dc_enchanted_quiver', 'quickening_charm': 'dc_quickening_charm', 'keen_optic': 'dc_keen_optic',
    'mysterious_hat': 'dc_fairy_trinket',          # Fairy's Trinket's internal name in Dota
    'demonicon': 'necronomicon_4',                  # Book of the Dead
    'necronomicon': 'necronomicon_3',
    'wraith_pact': 'ristuls_devotion',              # same icon; Wraith Pact is not in the mode
    'unk_armored_boot': 'treads_of_ermacor', 'unk_pink_crescent': 'slippers_of_the_abyss',
    'unk_purple_scythe': 'wand_of_the_brine', 'unk_horned_helm': 'watchers_gaze', 'unk_green_wing': 'pelt_of_the_old_wolf',
}
# On the antique sheets the Dagon icon stands for Devil's Will.
REKEY_ANTIQUE = {**REKEY, 'dagon': 'dc_devils_will'}
def gk(k, antique=False):
    return (REKEY_ANTIQUE if antique else REKEY).get(k, k)

# ---- icons ------------------------------------------------------------------------------
os.makedirs(f'{APP}/icons/game', exist_ok=True)
def game_icon(key):
    """Icon path for a game item: keep the app's existing icon for standard Dota items, else copy one."""
    if os.path.exists(f'{APP}/icons/items/{key}.png') and not key.startswith('dc_'):
        return f'icons/items/{key}.png'
    for src in (f'{MH}/icons/item_{key}.png', f'{SW}/assets/items/{key}_png.png', f'{SW}/assets/items/base_{key}.png'):
        if os.path.exists(src):
            shutil.copy(src, f'{APP}/icons/game/{key}.png')
            return f'icons/game/{key}.png'
    return None

def tip_text(parts):
    return ''.join(t for t, _ in parts)
def tooltip(t):
    if not t: return None
    return {'stats': [f"{s['value']} {s['label']}" for s in t.get('stats', [])],
            'abilities': [{'title': a['title'], 'text': tip_text(a['text']), 'cooldown': a.get('cooldown') or None,
                           'mana': a.get('mana') or None} for a in t.get('abilities', [])],
            'notes': [tip_text(note) for note in t.get('notes', [])],
            'lore': t.get('lore') or None}

hero_ids = [h['id'] for h in S['heroes']]
pool = {h: set(k[5:] for k in M['heroes'][f'npc_dota_hero_{h}']['items']) for h in hero_ids}
owners = {}
for h, items in pool.items():
    for k in items:
        owners.setdefault(k, []).append(h)

# ---- items ------------------------------------------------------------------------------
video_names = {}
for vk, v in VI.items():
    for ctx in (False, True):
        k = gk(vk, ctx)
        if k != vk or v.get('unidentified'):
            video_names.setdefault(k, set()).add(v['name'])
items = {}
for gid, m in MI.items():
    k = gid[5:]
    recipes = [{'parts': [c[5:] for c in r['components']], 'scroll': r.get('scroll_cost') or 0} for r in m.get('recipes', [])]
    own = sorted(owners.get(k, []))
    items[k] = {
        'name': m['name_en'], 'icon': game_icon(k), 'cost': m.get('cost') or None,
        'components': recipes[0]['parts'] if recipes else None, 'recipes': recipes,
        'usedIn': [u[5:] for u in m.get('used_in', [])],
        'antique': bool(m.get('antique')), 'event': bool(m.get('event_item')), 'unreleased': bool(m.get('unreleased')),
        'inMode': bool(m.get('in_mode')),
        # Hero-specific event items: offered to a few heroes only
        'owners': own if m.get('event_item') and not m.get('antique') and 0 < len(own) < len(hero_ids) else None,
        'tip': tooltip(m.get('tip_en')),
    }
# Items the video shows that the game data does not list (e.g. Aghanim's Shard) keep their video entry.
for vk, v in VI.items():
    for k in {gk(vk), gk(vk, True)}:
        if k not in items:
            items[k] = {**v, 'components': [gk(c) for c in v.get('components') or []] or None}
for k, names in video_names.items():
    if k in items:
        other = sorted(n for n in names if n != items[k]['name'])
        if other: items[k]['videoName'] = other[0]
for it in items.values():
    it.pop('unidentified', None); it.pop('guess', None)
seen_in_video = {gk(k) for k in VI} | {gk(k, True) for k in VI}

# ---- antiques ---------------------------------------------------------------------------
va = {gk(a['key'], True): a for a in VA}
antiques = []
for a in S['antiques']:
    k = a['id'][5:]
    alts = [[c['id'][5:] for c in alt] for alt in a['alternatives']]
    def counted(parts):
        out = []
        for p in parts:
            if out and out[-1]['item'] == p: out[-1]['count'] += 1
            else: out.append({'item': p, 'count': 1})
        return out
    v = va.get(k)
    if k not in items:
        items[k] = {'name': a['name'], 'icon': game_icon(k), 'cost': a.get('totalCost'), 'components': alts[0] if alts else None,
                    'recipes': [{'parts': p, 'scroll': (a.get('recipe') or {}).get('cost') or 0} for p in alts], 'usedIn': a.get('buildsInto') or [],
                    'antique': True, 'event': True, 'unreleased': False, 'inMode': True, 'owners': None, 'tip': None}
    items[k]['antique'] = True
    antiques.append({
        'key': k, 'components': counted(alts[0]) if alts else [], 'alternatives': [counted(p) for p in alts[1:]],
        # midway-helper sums the recipe tree; the wiki's totalCost is off for a few antiques (e.g. Paladin Sword)
        'scroll': (a.get('recipe') or {}).get('cost') or 0, 'cost': items[k].get('cost') or a.get('totalCost'),
        'heroes': sorted(a['heroes']), 'videoHeroes': sorted(v['heroes']) if v else None,
        'achievement': bool(a.get('achievement')), 'kind': a.get('category'),
        'newSinceVideo': k not in seen_in_video,
    })

# ---- souvenirs --------------------------------------------------------------------------
norm = lambda s: re.sub(r'[^a-z0-9]', '', s.lower())
def clean(h):
    h = re.sub(r'<br\s*/?>', '\n', h or ''); h = re.sub(r'<h1>(.*?)</h1>', r'\1\n', h)
    return html.unescape(re.sub(r'<[^>]+>', '', h)).strip()
os.makedirs(f'{APP}/icons/souvenirs', exist_ok=True)
souvenirs = {}
for s in S['souvenirs']:
    k = s['id'].replace('item_dark_carnival_relic_', '')
    icon = None
    if s.get('icon') and os.path.exists(f"{SW}/{s['icon']}"):
        shutil.copy(f"{SW}/{s['icon']}", f'{APP}/icons/souvenirs/{k}.png'); icon = f'icons/souvenirs/{k}.png'
    souvenirs[k] = {'name': s['name'], 'icon': icon, 'desc': clean(s.get('desc')), 'main': s.get('main') or [], 'flex': s.get('flex') or [],
                    'exclusive': bool(s.get('exclusive')), 'unused': s.get('tier') == 'unused',
                    'upgrades': [{'name': x.get('name'), 'stats': x.get('stats')} for x in s.get('augments') or []]}
by_name = {norm(v['name']): k for k, v in souvenirs.items()}
by_id = {norm(k): k for k in souvenirs}
def souvenir_key(name):
    n = norm(name)
    return by_name.get(n) or by_id.get(n)

# ---- heroes -----------------------------------------------------------------------------
heroes = []
for h in VH:
    for s in h['souvenirs']:
        s['key'] = souvenir_key(s['name'])
        s['coreItems'] = [gk(c) for c in s['coreItems']]
    for p in h['pairs']:
        p['keys'] = [souvenir_key(n) for n in p['souvenirs']]
    for sec in h['shop']['firstShop']:
        for it in sec['items']: it['item'] = gk(it['item'])
    for r in h['shop']['itemWinRates']: r['item'] = gk(r['item'])
    h['shop']['antiques'] = [gk(a, True) for a in h['shop']['antiques']]
    heroes.append(h)
missing = sorted({s['name'] for h in heroes for s in h['souvenirs'] if not s['key']})
assert not missing, missing

VK = {h['key'] for h in VH}
os.makedirs(f'{APP}/icons/heroes', exist_ok=True)
game_heroes = []
for h in S['heroes']:
    k = h['id']
    if not os.path.exists(f'{APP}/icons/heroes/{k}.png'):
        url = f'https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/{k}.png'
        with urllib.request.urlopen(url, timeout=30) as r, open(f'{APP}/icons/heroes/{k}.png', 'wb') as f:
            f.write(r.read())
    aug = {}
    for x in h.get('augments') or []:
        name = x['abilityName'].replace('(ближний бой)', '(melee)').replace('(дальний бой)', '(ranged)')
        aug.setdefault(name, []).append([f"{s['label']}: {s['value']}" for s in x['stats']])
    game_heroes.append({
        'key': k, 'name': h['name'], 'attr': h.get('attrEn'), 'roles': h.get('roles') or [], 'melee': h.get('melee'),
        'starter': bool(h.get('start')), 'unlockCost': h.get('unlockCost'), 'inVideo': k in VK,
        'antiques': sorted(x[5:] for x in h.get('antiqueIds') or []),
        'itemPool': sorted(i for i in pool[k] if i in items and not items[i]['antique']),
        'heroItems': sorted(i for i in pool[k] if items.get(i, {}).get('owners')),
        'souvenirsMain': [x.replace('item_dark_carnival_relic_', '') for x in h.get('main') or []],
        'souvenirsFlex': [x.replace('item_dark_carnival_relic_', '') for x in h.get('flex') or []],
        # a few names are only localized in Russian in that dump; drop them
        'abilities': [a['name'] for a in sorted(h.get('abilities') or [], key=lambda a: a['slot']) if not re.search('[\u0400-\u04ff]', a['name'])],
        'augments': [{'ability': a, 'options': o} for a, o in aug.items()],
    })

# ---- what changed since the video ---------------------------------------------------------
changes = {
    'newHeroes': [h['key'] for h in game_heroes if not h['inVideo']],
    'newAntiques': [a['key'] for a in antiques if a['newSinceVideo'] and a['kind'] == 'final'],
    'resolved': [{'item': k, 'videoName': items[k].get('videoName')} for k in
                 ('treads_of_ermacor', 'slippers_of_the_abyss', 'wand_of_the_brine', 'watchers_gaze', 'pelt_of_the_old_wolf')],
    'poolChanges': [{'antique': a['key'], 'added': sorted(set(a['heroes']) & VK - set(a['videoHeroes'])),
                     'removed': sorted(set(a['videoHeroes']) - set(a['heroes']))}
                    for a in antiques if a['videoHeroes'] is not None and (set(a['heroes']) & VK) != set(a['videoHeroes'])],
    'heroItems': sorted(k for k, v in items.items() if v.get('owners') and not v.get('unreleased')),
    'unreleased': sorted(k for k, v in items.items() if v.get('unreleased')),
    'renamedSouvenirs': sorted({(s['name'], souvenirs[s['key']]['name']) for h in heroes for s in h['souvenirs']
                                if norm(s['name']) != norm(souvenirs[s['key']]['name'])}),
}
meta = {
    'patch': S['meta'].get('patch'), 'build': S['meta'].get('build'), 'generated': S['meta'].get('generated'),
    'sources': [
        {'name': 'stasjan11/midway-of-madness-wiki', 'url': 'https://github.com/stasjan11/midway-of-madness-wiki',
         'used': 'heroes, antique hero pools, souvenirs, augments'},
        {'name': 'htmyname/midway-helper', 'url': 'https://github.com/htmyname/midway-helper',
         'used': 'item recipes, costs, tooltips, per-hero item pools'},
    ],
}

out = f'{APP}/data'
dump = lambda name, obj: json.dump(obj, open(f'{out}/{name}', 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
dump('heroes.json', heroes)
dump('items.json', items)
dump('antiques.json', antiques)
dump('game.json', {'meta': meta, 'heroes': game_heroes, 'souvenirs': souvenirs, 'changes': changes})
shutil.copy(f'{VD}/abilities.json', f'{out}/abilities.json')
shutil.copy(f'{VD}/guide.json', f'{out}/guide.json')

# sanity: every referenced key resolves
refs = {i for h in heroes for sec in h['shop']['firstShop'] for i in [x['item'] for x in sec['items']]}
refs |= {r['item'] for h in heroes for r in h['shop']['itemWinRates']} | {c for h in heroes for s in h['souvenirs'] for c in s['coreItems']}
refs |= {a for h in heroes for a in h['shop']['antiques']} | {c['item'] for a in antiques for c in a['components']}
refs |= {c['item'] for a in antiques for alt in a['alternatives'] for c in alt} | {i for h in game_heroes for i in h['itemPool'] + h['antiques']}
print('unresolved refs:', sorted(r for r in refs if r not in items))
print('items without icon:', sorted(k for k, v in items.items() if not v.get('icon')))
print('items', len(items), 'antiques', len(antiques), 'souvenirs', len(souvenirs), 'game heroes', len(game_heroes))
print(json.dumps(changes, indent=1)[:3000])
