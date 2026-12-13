// Pulls real Midway of Madness runs from OpenDota and updates public/data/live.json.
//
// Midway runs show up in OpenDota as game_mode 19 (event) with the four heroes on Radiant.
// The script is incremental: live.json keeps the aggregates plus a cursor (the last match id
// read), so each run only reads the new matches. Run it with Node 22+:
//
//   node scripts/live/update.mjs                 # default budget
//   ITEM_SAMPLE=300 PARSE_REQUESTS=20 node scripts/live/update.mjs
//
// Environment:
//   OPENDOTA_API_KEY  optional; raises OpenDota's rate limit (sent as ?api_key=)
//   SINCE             ISO date to start from on the first run (default: the 7.42b release)
//   ITEM_SAMPLE       how many new runs to fetch match details for (final items), default 600
//   PARSE_REQUESTS    how many runs to ask OpenDota to parse (for purchase times, deaths), default 30
//   MAX_CHUNKS        cap on explorer queries per run, default 60
//
// Request budget: OpenDota's free tier allows 60 calls a minute and 50,000 a month. The defaults
// use about 700 calls a day.

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, '../../public/data/live.json');
const IDS = JSON.parse(await readFile(path.join(here, 'ids.json'), 'utf8'));

const API = 'https://api.opendota.com/api';
const KEY = process.env.OPENDOTA_API_KEY;
const SINCE = process.env.SINCE ?? '2026-12-10T00:00:00Z';
const ITEM_SAMPLE = +(process.env.ITEM_SAMPLE ?? 600);
const PARSE_REQUESTS = +(process.env.PARSE_REQUESTS ?? 30);
const MAX_CHUNKS = +(process.env.MAX_CHUNKS ?? 60);
const CHUNK = 500_000; // match ids per explorer query (~300k rows, ~25 MB)
const MIN_DURATION = 600; // runs shorter than 10 minutes are early quits, not real attempts
const LATE = 1800; // runs that reached 30 minutes; item win rates use only these
const GAP = KEY ? 250 : 1100; // ms between calls

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = 0;

async function get(url, tries = 5) {
  const u = KEY ? url + (url.includes('?') ? '&' : '?') + 'api_key=' + KEY : url;
  for (let i = 0; i < tries; i++) {
    calls++;
    await sleep(GAP);
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(120_000) });
      if (r.status === 429) {
        await sleep(65_000);
        continue;
      }
      const j = await r.json();
      if (j && (j.error || j.err)) {
        const e = String(j.error || j.err);
        if (/rate limit/i.test(e)) {
          await sleep(65_000);
          continue;
        }
        throw new Error(e);
      }
      return j;
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(5000 * (i + 1));
    }
  }
  throw new Error('gave up on ' + url);
}

async function post(url) {
  calls++;
  await sleep(GAP);
  const u = KEY ? url + '?api_key=' + KEY : url;
  const r = await fetch(u, { method: 'POST', signal: AbortSignal.timeout(60_000) }).catch(() => null);
  if (!r) return null;
  return r.ok ? r.json() : null;
}

// Progress is saved after every step, so an interrupted run loses little.
async function save() {
  live.meta.updated = new Date().toISOString();
  live.meta.runs = live.totals.n;
  await writeFile(OUT, JSON.stringify(live));
}

const sql = (q) => get(`${API}/explorer?sql=${encodeURIComponent(q)}`).then((j) => j.rows);

// ---------- state ----------

const empty = () => ({
  meta: { source: 'OpenDota (api.opendota.com)', since: SINCE, updated: null, cursor: null, runs: 0, minDuration: MIN_DURATION, late: LATE },
  totals: { n: 0, w: 0, quits: 0 },
  heroes: {}, // key -> {n, w, dur, late, lateW, quits}
  days: {}, // yyyy-mm-dd -> {n, w, heroes: {key: [n, w]}}
  durations: {}, // bucket(5 min) -> [n, w]
  pairs: {}, // "a|b" -> [n, w]
  trios: {}, // "a|b|c" -> [n, w]
  ranks: {}, // rank bracket (1..8) -> [n, w]
  items: { runs: 0, lateRuns: 0, heroes: {}, unknown: {} }, // heroes: key -> {runs, lateRuns, items: {item: [n, w]}}
  parsed: { pending: [], done: [], runs: 0, heroes: {}, killers: {}, antiqueTimes: {} },
});

let live;
try {
  live = JSON.parse(await readFile(OUT, 'utf8'));
} catch {
  live = empty();
}
const hk = (id) => IDS.heroes[id];
// Item ids newer than ids.json are learned from parsed replays (see learnIds).
live.items.votes ??= {};
live.items.learned ??= {};
const itemKey = (id) => IDS.items[id] ?? live.items.learned[id];
const add = (obj, k, w) => {
  const v = (obj[k] ??= [0, 0]);
  v[0]++;
  if (w) v[1]++;
};

// ---------- 1. hero / team win rates from the SQL explorer ----------

async function firstIdAfter(t) {
  // Binary search over match ids with /publicMatches (each page has start times).
  let hi = (await get(`${API}/publicMatches`))[0].match_id;
  let lo = hi - 40_000_000;
  while (hi - lo > 200_000) {
    const mid = Math.floor((lo + hi) / 2);
    const page = await get(`${API}/publicMatches?less_than_match_id=${mid}`);
    if (!page.length || page[0].start_time < t) lo = mid;
    else hi = mid;
  }
  return lo;
}

async function readRuns() {
  // Stop ~2.5 hours behind the newest match: runs that started later may still be in progress,
  // and public_matches only lists a run once it has ended.
  const latest = (await get(`${API}/publicMatches`))[0].match_id - 400_000;
  let from = live.meta.cursor ?? (await firstIdAfter(Date.parse(SINCE) / 1000));
  const sampleIds = [];
  const lateIds = [];
  let chunks = 0;
  while (from < latest && chunks < MAX_CHUNKS) {
    const to = Math.min(from + CHUNK, latest);
    const rows = await sql(
      `select match_id m, radiant_win w, duration d, start_time t, avg_rank_tier r, radiant_team h ` +
        `from public_matches where match_id > ${from} and match_id <= ${to} and game_mode = 19`,
    );
    chunks++;
    for (const row of rows) {
      if (!row.h || row.h.length !== 4 || row.t * 1000 < Date.parse(SINCE)) continue;
      const keys = row.h.map(hk);
      if (keys.some((k) => !k)) continue;
      if (row.d < MIN_DURATION) {
        live.totals.quits++;
        for (const k of keys) (live.heroes[k] ??= blankHero()).quits++;
        continue;
      }
      ingest(row, keys);
      if (sampleIds.length < 50_000) sampleIds.push(row.m);
      if (row.d >= LATE && lateIds.length < 50_000) lateIds.push(row.m);
    }
    live.meta.cursor = to;
    from = to;
    await save();
    console.log(`explorer ${chunks}: ${rows.length} rows, cursor ${live.meta.cursor}`);
  }
  return { sampleIds, lateIds };
}

function blankHero() {
  return { n: 0, w: 0, dur: 0, late: 0, lateW: 0, quits: 0 };
}

function ingest(row, keys) {
  const w = !!row.w;
  live.totals.n++;
  if (w) live.totals.w++;
  const day = new Date(row.t * 1000).toISOString().slice(0, 10);
  const d = (live.days[day] ??= { n: 0, w: 0, heroes: {} });
  d.n++;
  if (w) d.w++;
  for (const k of keys) {
    const h = (live.heroes[k] ??= blankHero());
    h.n++;
    if (w) h.w++;
    h.dur += row.d;
    if (row.d >= LATE) {
      h.late++;
      if (w) h.lateW++;
    }
    add(d.heroes, k, w);
  }
  add(live.durations, Math.floor(row.d / 300) * 5, w);
  if (row.r) add(live.ranks, Math.floor(row.r / 10), w);
  const s = [...keys].sort();
  for (let i = 0; i < 4; i++)
    for (let j = i + 1; j < 4; j++) {
      add(live.pairs, `${s[i]}|${s[j]}`, w);
      for (let k = j + 1; k < 4; k++) add(live.trios, `${s[i]}|${s[j]}|${s[k]}`, w);
    }
}

// ---------- 2. final items from match details ----------

const SLOTS = ['item_0', 'item_1', 'item_2', 'item_3', 'item_4', 'item_5', 'backpack_0', 'backpack_1', 'backpack_2', 'item_neutral', 'item_neutral2'];

function pick(ids, n) {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

function ingestItems(m) {
  if (!m?.players || m.game_mode !== 19 || m.duration < MIN_DURATION) return;
  const late = m.duration >= LATE;
  live.items.runs++;
  if (late) live.items.lateRuns++;
  for (const p of m.players) {
    const k = hk(p.hero_id);
    if (!k) continue;
    const h = (live.items.heroes[k] ??= { runs: 0, lateRuns: 0, items: {} });
    h.runs++;
    if (!late) continue;
    h.lateRuns++;
    const seen = new Set();
    for (const s of SLOTS) {
      const id = p[s];
      if (!id || id === 12422) continue; // 12422 is the souvenir activator every hero carries
      const it = itemKey(id);
      if (!it) {
        live.items.unknown[id] = (live.items.unknown[id] ?? 0) + 1;
        continue;
      }
      if (seen.has(it)) continue;
      seen.add(it);
      add(h.items, it, m.radiant_win);
    }
  }
}

// ---------- 3. parsed replays (purchase times, deaths) ----------

function ingestParsed(m) {
  const P = live.parsed;
  P.runs++;
  for (const p of m.players) {
    const k = hk(p.hero_id);
    if (!k) continue;
    learnIds(p);
    const h = (P.heroes[k] ??= { runs: 0, deaths: 0, killers: {} });
    h.runs++;
    for (const d of p.deaths_log ?? []) {
      const who = (d.key || 'unknown').replace(/^npc_dota_/, '');
      h.deaths++;
      h.killers[who] = (h.killers[who] ?? 0) + 1;
      P.killers[who] = (P.killers[who] ?? 0) + 1;
    }
    for (const [it, t] of Object.entries(p.first_purchase_time ?? {})) {
      if (!it.startsWith('dc_') && !/^(treads_of_ermacor|slippers_of_the_abyss|wand_of_the_brine|watchers_gaze|pelt_of_the_old_wolf)$/.test(it)) continue;
      const a = (P.antiqueTimes[it] ??= { n: 0, sum: 0, w: 0 });
      a.n++;
      a.sum += t;
      if (m.radiant_win) a.w++;
    }
  }
}

// A parsed player has both the final item ids and the purchase log by name. When exactly one final
// id is unknown and exactly one bought item is unaccounted for, that is a vote for id = name.
function learnIds(p) {
  const ids = SLOTS.map((s) => p[s]).filter((id) => id && id !== 12422);
  const unknown = ids.filter((id) => !itemKey(id));
  if (unknown.length !== 1) return;
  const have = new Set(ids.map(itemKey).filter(Boolean));
  const bought = Object.keys(p.purchase ?? {}).filter((n) => !n.startsWith('recipe_') && !have.has(n) && !Object.values(IDS.items).includes(n));
  if (bought.length !== 1) return;
  const v = (live.items.votes[unknown[0]] ??= {});
  v[bought[0]] = (v[bought[0]] ?? 0) + 1;
  const total = Object.values(v).reduce((a, b) => a + b, 0);
  if (v[bought[0]] >= 3 && v[bought[0]] / total >= 0.8) live.items.learned[unknown[0]] = bought[0];
}

// ---------- run ----------

const t0 = Date.now();
const { sampleIds, lateIds } = await readRuns();
console.log(`runs total ${live.totals.n}, new sample pool ${sampleIds.length}`);

const sample = pick(sampleIds, ITEM_SAMPLE);
let i = 0;
for (const id of sample) {
  try {
    const m = await get(`${API}/matches/${id}`);
    ingestItems(m);
  } catch (e) {
    console.warn('match', id, e.message);
  }
  if (++i % 100 === 0) {
    console.log(`items ${i}/${sample.length}`);
    await save();
  }
}

// Collect runs we asked OpenDota to parse last time, then queue new ones (late runs only).
const P = live.parsed;
const still = [];
for (const id of P.pending) {
  try {
    const m = await get(`${API}/matches/${id}`);
    if (m?.od_data?.has_parsed) {
      ingestParsed(m);
      P.done.push(id);
    } else if (Date.now() / 1000 - m.start_time < 3 * 86400) still.push(id);
  } catch (e) {
    console.warn('parsed', id, e.message);
  }
}
P.pending = still;
P.done = P.done.slice(-5000);
for (const id of pick(lateIds, PARSE_REQUESTS)) {
  const r = await post(`${API}/request/${id}`);
  if (r) P.pending.push(id);
}

await save();
console.log(`done: ${live.totals.n} runs, ${live.items.runs} with items, ${P.runs} parsed; ${calls} calls in ${Math.round((Date.now() - t0) / 1000)} s`);
