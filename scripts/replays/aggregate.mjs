// Builds public/data/replays.json from the parsed runs in the local database (data/local/midway.db).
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

import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { openDb, kvGet, unpackRec } from '../lib/db.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, '../../public/data/replays.json');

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

const db = openDb();
const runs = db.prepare('select rec from runs order by day, id').all().map((r) => unpackRec(r.rec));
const dirs = db.prepare('select distinct day from runs order by day').all().map((r) => r.day);

const out = {
  // open: runs sampled from every run of 10+ minutes; late: runs sampled from 35+ minute runs (see run.mjs)
  meta: { updated: new Date().toISOString(), runs: runs.filter((r) => !r.sample?.focus).length, focus: 0, wins: 0, open: 0, late: 0, days: dirs.length, first: dirs[0] ?? null, last: dirs.at(-1) ?? null, maxRound: 0 },
  difficulty: {}, // difficulty -> [runs, wins]
  reached: {}, // difficulty ("all" too) -> [runs that reached round 0, 1, 2, ...]; unfiltered sample only
  finalBoss: {}, // difficulty -> [runs that reached the last round, wins]; all runs
  lastRound: {}, // difficulty -> the run's last round (highest round any won run ended on)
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
  heroItems: {}, // hero -> item held at the end -> [hero-runs, wins, 0]
  heroCore: {}, // hero -> souvenir -> the 4 items most held with it in won runs
  antiques: {}, // item -> {n, w, sum}  (first purchase time)
  progress: {}, // event unit -> {runs, wins, sum}  (first kill time)
  discovery: { gameEvents: {}, rulesFields: {}, eventClasses: [] },
};

const coreCount = {}; // hero -> souvenir -> item -> won runs
const killerIdx = new Map();
const kIdx = (k) => {
  if (!killerIdx.has(k)) {
    killerIdx.set(k, out.killerNames.length);
    out.killerNames.push(k);
  }
  return killerIdx.get(k);
};

// Per-hero stats: souvenirs, augments and items each hero held at the end.
function heroStats(D, w) {
for (const h of D.heroes ?? []) {
  const hk = hero(h.hero);
  const relics = new Map();
  const affixes = new Map();
  const held = new Set();
  for (const it of h.items ?? []) {
    if (it.name?.startsWith('item_') && !it.name.startsWith('item_dark_carnival_')) held.add(it.name.slice(5));
    const lvl = it.fields?.m_iLevel ?? 1;
    if (it.name?.startsWith(RELIC)) relics.set(it.name.slice(RELIC.length), Math.max(lvl, relics.get(it.name.slice(RELIC.length)) ?? 0));
    if (it.name?.startsWith(AFFIX)) affixes.set(it.name.slice(AFFIX.length), Math.max(lvl, affixes.get(it.name.slice(AFFIX.length)) ?? 0));
  }
  for (const [s, lvl] of relics) {
    add(out.souvenirs, s, w, lvl);
    add((out.heroSouvenirs[hk] ??= {}), s, w, lvl);
  }
  add(out.souvenirCount, relics.size, w);
  for (const it of held) add((out.heroItems[hk] ??= {}), it, w);
  if (w)
    for (const s of relics.keys()) {
      const c = ((coreCount[hk] ??= {})[s] ??= {});
      for (const it of held) c[it] = (c[it] ?? 0) + 1;
    }
  for (const [a, tier] of affixes) {
    add(out.augments, a, w, tier);
    add((out.heroAugments[hk] ??= {}), a, w, tier);
  }
}
}

for (const r of runs) {
  const w = r.win;
  const D = r.dump ?? {};
  // Runs picked for hero coverage are not a random sample: they feed per-hero stats only.
  if (r.sample?.focus) {
    out.meta.focus++;
    heroStats(D, w);
    for (const x of D.deaths ?? []) {
      const hk = (out.heroKillers[hero(x.hero)] ??= {});
      hk[unit(x.by)] = (hk[unit(x.by)] ?? 0) + 1;
    }
    continue;
  }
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
  // "How far runs get" needs runs sampled without a length filter.
  const open = (r.sample?.minDuration ?? 600) <= 600;
  if (open) out.meta.open++;
  else out.meta.late++;
  // Difficulties 1-3 end after round 14, 4-5 after round 15; won runs show where the end is.
  if (w) out.lastRound[dk] = Math.max(out.lastRound[dk] ?? 0, maxRound);
  if (open)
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

  heroStats(D, w);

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

// Final boss: the last round is 14 on difficulty 1-3 and 15 on 4-5 (fixed, as won runs show).
const LAST = { 1: 14, 2: 14, 3: 14, 4: 15, 5: 15 };
for (const r of runs) {
  if (r.sample?.focus) continue;
  let diff = null;
  let maxRound = 0;
  for (const [, f, v] of r.dump?.rules ?? []) {
    if (f === 'm_pGameRules.m_nCustomGameDifficulty') diff = v;
    else if (f === 'm_nCurrentRoundNumber') maxRound = Math.max(maxRound, v);
  }
  const last = LAST[diff] ?? out.lastRound[diff];
  if (last === undefined || maxRound < last) continue;
  const fb = (out.finalBoss[diff] ??= [0, 0]);
  fb[0]++;
  if (r.win) fb[1]++;
}

for (const [hk, bySouvenir] of Object.entries(coreCount))
  for (const [sv, items] of Object.entries(bySouvenir))
    (out.heroCore[hk] ??= {})[sv] = Object.entries(items)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([k]) => k);

out.discovery.eventClasses = Object.keys(kvGet(db, 'schema', {}));

await writeFile(OUT, JSON.stringify(out));
console.log(
  `replays.json: ${runs.length} runs, ${out.deaths.length} deaths, ${Object.keys(out.souvenirs).length} souvenirs, ${Object.keys(out.augments).length} augments`,
);
