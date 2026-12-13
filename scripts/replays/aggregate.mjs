// Builds public/data/replays.json from the parsed replay summaries in data/replays/runs.
//
//   node scripts/replays/aggregate.mjs
//
// Souvenirs are items named item_dark_carnival_relic_<key>, so they are read from the items each
// hero owns at the end of the run. Progress through a run is approximated by which bosses and
// other event units were killed and when.

import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import zlib from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '../..');
const RUNS = path.join(ROOT, 'data/replays/runs');
const OUT = path.join(ROOT, 'public/data/replays.json');
const STATE = path.join(ROOT, 'data/replays/state.json');

const hero = (n) => (n ?? '').replace(/^npc_dota_hero_/, '');
const unit = (n) => (n ?? 'unknown').replace(/^npc_dota_/, '');
const item = (n) => (n ?? '').replace(/^item_/, '');
const RELIC = 'item_dark_carnival_relic_';
const add = (obj, k, w) => {
  const v = (obj[k] ??= [0, 0]);
  v[0]++;
  if (w) v[1]++;
};

const runs = [];
let dirs = [];
try {
  dirs = await readdir(RUNS);
} catch {
  // no runs yet
}
for (const d of dirs.sort()) {
  for (const f of await readdir(path.join(RUNS, d))) {
    if (!f.endsWith('.json.gz')) continue;
    runs.push(JSON.parse(zlib.gunzipSync(await readFile(path.join(RUNS, d, f))).toString('utf8')));
  }
}

const out = {
  meta: { updated: new Date().toISOString(), runs: runs.length, wins: 0, days: dirs.length, first: dirs[0] ?? null, last: dirs.at(-1) ?? null },
  deaths: [], // [x, y, hero, killer index, game time, won]
  killerNames: [],
  killers: {}, // killer -> deaths
  heroKillers: {}, // hero -> killer -> deaths
  souvenirs: {}, // key -> [runs, wins]
  heroSouvenirs: {}, // hero -> key -> [runs, wins]
  souvenirCount: {}, // souvenirs held at the end -> [runs, wins]
  antiques: {}, // item -> {n, w, sum}  (first purchase time)
  progress: {}, // event unit -> {runs, wins, sum}  (first kill time)
  modifiers: {}, // modifier -> [hero-runs, wins]  (event modifiers only)
  abilities: {}, // ability -> [hero-runs, wins]  (event abilities only)
  discovery: { gameEvents: {}, rulesFields: {}, eventClasses: [] },
};

const killerIdx = new Map();
const kIdx = (k) => {
  if (!killerIdx.has(k)) {
    killerIdx.set(k, out.killerNames.length);
    out.killerNames.push(k);
  }
  return killerIdx.get(k);
};

const EVENT = /dark_carnival|carnival|relic|souvenir|augment|_dc$|_dc_/;

for (const r of runs) {
  const w = r.win;
  const D = r.dump ?? {};
  if (w) out.meta.wins++;

  for (const x of D.deaths ?? []) {
    const k = unit(x.by);
    out.killers[k] = (out.killers[k] ?? 0) + 1;
    const hk = (out.heroKillers[hero(x.hero)] ??= {});
    hk[k] = (hk[k] ?? 0) + 1;
    if (out.deaths.length < 40_000) out.deaths.push([x.x, x.y, hero(x.hero), kIdx(k), Math.round(x.t), w ? 1 : 0]);
  }

  for (const h of D.heroes ?? []) {
    const hk = hero(h.hero);
    const relics = new Set((h.items ?? []).map((i) => i.name).filter((n) => n?.startsWith(RELIC)).map((n) => n.slice(RELIC.length)));
    for (const s of relics) {
      add(out.souvenirs, s, w);
      add((out.heroSouvenirs[hk] ??= {}), s, w);
    }
    add(out.souvenirCount, relics.size, w);
    const abil = new Set((h.abilities ?? []).map((a) => a.name).filter((n) => n && EVENT.test(n)));
    for (const a of abil) add(out.abilities, a, w);
  }

  const firstBuy = new Map();
  for (const [t, who, it] of D.purchases ?? []) {
    const k = `${who}|${it}`;
    if (!firstBuy.has(k)) firstBuy.set(k, t);
  }
  for (const [k, t] of firstBuy) {
    const it = item(k.split('|')[1]);
    if (!it.startsWith('dc_')) continue;
    const a = (out.antiques[it] ??= { n: 0, w: 0, sum: 0 });
    a.n++;
    a.sum += t;
    if (w) a.w++;
  }

  for (const [u, [, first]] of Object.entries(D.npcDeaths ?? {})) {
    if (!/boss|dark_carnival|cogliacci|automaton/.test(u)) continue;
    const p = (out.progress[unit(u)] ??= { runs: 0, wins: 0, sum: 0 });
    p.runs++;
    p.sum += first;
    if (w) p.wins++;
  }

  for (const mods of Object.values(D.modifiers ?? {}))
    for (const m of Object.keys(mods)) if (EVENT.test(m)) add(out.modifiers, m, w);

  for (const [g, v] of Object.entries(D.gameEvents ?? {})) {
    const e = (out.discovery.gameEvents[g] ??= { n: 0, runs: 0, sample: v.samples?.[0] ?? null });
    e.n += v.n;
    e.runs++;
  }
  for (const [, f, v] of D.rules ?? []) {
    const e = (out.discovery.rulesFields[f] ??= { changes: 0, sample: v });
    e.changes++;
  }
}

try {
  out.discovery.eventClasses = Object.keys(JSON.parse(await readFile(STATE, 'utf8')).schema ?? {});
} catch {
  // no state yet
}

// Keep the file small: only modifiers and abilities seen in at least 3 hero-runs.
for (const k of ['modifiers', 'abilities']) out[k] = Object.fromEntries(Object.entries(out[k]).filter(([, [n]]) => n >= 3));

await writeFile(OUT, JSON.stringify(out));
console.log(`replays.json: ${runs.length} runs, ${out.deaths.length} deaths, ${Object.keys(out.souvenirs).length} souvenirs`);
