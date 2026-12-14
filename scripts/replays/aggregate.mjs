// Builds public/data/replays.json from the parsed replay summaries in data/replays/runs.
//
//   node scripts/replays/aggregate.mjs
//
// What the replays hold (found by exploring real Midway of Madness replays):
// - difficulty: game rules field m_pGameRules.m_nCustomGameDifficulty
// - rounds: m_nCurrentRoundNumber on the CDOTA_DarkCarnival_GameMode entity (0 = starting room)
// - lives bought: m_vecPlayerData.N.m_nLivesPuchased on the same entity
// - souvenirs: items named item_dark_carnival_relic_<key>, upgrade level in m_iLevel
// - augments: items named item_dark_carnival_affix_<hero>_<ability>_<stat>, tier in m_iLevel
// - hero deaths with position and killer, purchases, kills of event units (combat log)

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
const RELIC = 'item_dark_carnival_relic_';
const AFFIX = 'item_dark_carnival_affix_';
const add = (obj, k, w, extra = 0) => {
  const v = (obj[k] ??= [0, 0, 0]);
  v[0]++;
  if (w) v[1]++;
  v[2] += extra;
};

const runs = [];
let dirs = [];
try {
  dirs = (await readdir(RUNS)).sort();
} catch {
  // no runs yet
}
for (const d of dirs) {
  for (const f of await readdir(path.join(RUNS, d))) {
    if (!f.endsWith('.json.gz')) continue;
    runs.push(JSON.parse(zlib.gunzipSync(await readFile(path.join(RUNS, d, f))).toString('utf8')));
  }
}

const out = {
  meta: { updated: new Date().toISOString(), runs: runs.length, wins: 0, days: dirs.length, first: dirs[0] ?? null, last: dirs.at(-1) ?? null, maxRound: 0 },
  difficulty: {}, // difficulty -> [runs, wins]
  reached: {}, // difficulty ("all" too) -> [runs that reached round 0, 1, 2, ...]
  roundStart: {}, // round -> [count, sum of start times]
  lives: {}, // lives bought in the run -> [runs, wins]
  deaths: [], // [x, y, hero, killer index, game time, won, round, difficulty]
  killerNames: [],
  killers: {}, // killer -> deaths
  heroKillers: {}, // hero -> killer -> deaths
  roundKillers: {}, // round -> killer -> deaths
  souvenirs: {}, // key -> [hero-runs, wins, sum of levels]
  heroSouvenirs: {}, // hero -> key -> [hero-runs, wins, sum of levels]
  souvenirCount: {}, // souvenirs held -> [hero-runs, wins]
  augments: {}, // affix -> [hero-runs, wins, sum of tiers]
  heroAugments: {}, // hero -> affix -> [hero-runs, wins, sum of tiers]
  antiques: {}, // item -> {n, w, sum}  (first purchase time)
  progress: {}, // event unit -> {runs, wins, sum}  (first kill time)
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

for (const r of runs) {
  const w = r.win;
  const D = r.dump ?? {};
  if (w) out.meta.wins++;

  // Difficulty, round start times and lives from the state timeline.
  let diff = null;
  const starts = [0];
  const lives = {};
  for (const [t, f, v] of D.rules ?? []) {
    if (f === 'm_pGameRules.m_nCustomGameDifficulty') diff = v;
    else if (f === 'm_nCurrentRoundNumber' && v > 0 && starts[v] === undefined) starts[v] = t;
    else if (f.endsWith('.m_nLivesPuchased')) lives[f] = Math.max(lives[f] ?? 0, v);
  }
  const maxRound = starts.length - 1;
  out.meta.maxRound = Math.max(out.meta.maxRound, maxRound);
  const dk = diff === null ? '?' : String(diff);
  add(out.difficulty, dk, w);
  for (const key of ['all', dk]) {
    const arr = (out.reached[key] ??= []);
    for (let i = 0; i <= maxRound; i++) arr[i] = (arr[i] ?? 0) + 1;
  }
  starts.forEach((t, i) => {
    if (i === 0 || t === undefined) return;
    const s = (out.roundStart[i] ??= [0, 0]);
    s[0]++;
    s[1] += t;
  });
  add(out.lives, Object.values(lives).reduce((a, b) => a + b, 0), w);
  const roundAt = (t) => {
    let i = 0;
    while (i + 1 < starts.length && starts[i + 1] !== undefined && starts[i + 1] <= t) i++;
    return i;
  };

  for (const x of D.deaths ?? []) {
    const k = unit(x.by);
    const rd = roundAt(x.t);
    out.killers[k] = (out.killers[k] ?? 0) + 1;
    const hk = (out.heroKillers[hero(x.hero)] ??= {});
    hk[k] = (hk[k] ?? 0) + 1;
    const rk = (out.roundKillers[rd] ??= {});
    rk[k] = (rk[k] ?? 0) + 1;
    if (out.deaths.length < 40_000) out.deaths.push([x.x, x.y, hero(x.hero), kIdx(k), Math.round(x.t), w ? 1 : 0, rd, diff]);
  }

  for (const h of D.heroes ?? []) {
    const hk = hero(h.hero);
    const relics = new Map();
    const affixes = new Map();
    for (const it of h.items ?? []) {
      const lvl = it.fields?.m_iLevel ?? 1;
      if (it.name?.startsWith(RELIC)) relics.set(it.name.slice(RELIC.length), Math.max(lvl, relics.get(it.name.slice(RELIC.length)) ?? 0));
      if (it.name?.startsWith(AFFIX)) affixes.set(it.name.slice(AFFIX.length), Math.max(lvl, affixes.get(it.name.slice(AFFIX.length)) ?? 0));
    }
    for (const [s, lvl] of relics) {
      add(out.souvenirs, s, w, lvl);
      add((out.heroSouvenirs[hk] ??= {}), s, w, lvl);
    }
    add(out.souvenirCount, relics.size, w);
    for (const [a, tier] of affixes) {
      add(out.augments, a, w, tier);
      add((out.heroAugments[hk] ??= {}), a, w, tier);
    }
  }

  const firstBuy = new Map();
  for (const [t, who, it] of D.purchases ?? []) {
    const k = `${who}|${it}`;
    if (!firstBuy.has(k)) firstBuy.set(k, t);
  }
  for (const [k, t] of firstBuy) {
    const it = k.split('|')[1].replace(/^item_/, '');
    if (!it.startsWith('dc_')) continue;
    const a = (out.antiques[it] ??= { n: 0, w: 0, sum: 0 });
    a.n++;
    a.sum += t;
    if (w) a.w++;
  }

  for (const [u, [, first]] of Object.entries(D.npcDeaths ?? {})) {
    if (!/boss|dark_carnival|cogliacci|automaton|primal_beast/.test(u)) continue;
    const p = (out.progress[unit(u)] ??= { runs: 0, wins: 0, sum: 0 });
    p.runs++;
    p.sum += first;
    if (w) p.wins++;
  }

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

await writeFile(OUT, JSON.stringify(out));
console.log(
  `replays.json: ${runs.length} runs, ${out.deaths.length} deaths, ${Object.keys(out.souvenirs).length} souvenirs, ${Object.keys(out.augments).length} augments`,
);
