// Pulls real Midway of Madness runs from OpenDota and updates public/data/live.json.
//
// Midway runs show up in OpenDota as game_mode 19 (event) with the four heroes on Radiant.
// The script is incremental: live.json keeps the aggregates plus a cursor (the last match id
// read), so each run only reads the new matches. All counts are sums, so when SINCE is moved
// earlier than the date live.json starts at, the missing days are read and added (a backfill,
// with its own cursor) before new matches. Run it with Node 22+:
//
//   node scripts/live/update.mjs
//   ITEM_SAMPLE=100 node scripts/live/update.mjs
//
// Environment:
//   SINCE             ISO date the stats start at (default: the event start)
//   ITEM_SAMPLE       how many new runs to fetch match details for (final items), default 300
//   PARSE_REQUESTS    how many runs to ask OpenDota to parse (purchase times, deaths), default 0;
//                     each costs 10 calls, and scripts/replays gets this data more reliably
//   MAX_CHUNKS        cap on explorer queries per run, default 60
//   OPENDOTA_RESERVE  daily calls to leave unused, default 30
//
// Request budget: OpenDota's free tier allows 3,000 calls a day; an explorer query costs 10, a
// match lookup 1. A day of new runs is about 6 explorer queries, so a daily run with the defaults
// uses about 400 calls. When the budget runs out the script saves and stops; run it again later.

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { API, get, post, sql, stats, firstIdAfter, OutOfBudget } from '../lib/opendota.mjs';
import { EVENT_START } from '../lib/event.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, '../../public/data/live.json');
const IDS = JSON.parse(await readFile(path.join(here, 'ids.json'), 'utf8'));

const SINCE = process.env.SINCE ?? EVENT_START;
const ITEM_SAMPLE = +(process.env.ITEM_SAMPLE ?? 300);
const PARSE_REQUESTS = +(process.env.PARSE_REQUESTS ?? 0);
const MAX_CHUNKS = +(process.env.MAX_CHUNKS ?? 60);
const CHUNK = 500_000; // match ids per explorer query (~300k rows, ~25 MB)
const MIN_DURATION = 600; // runs shorter than 10 minutes are early quits, not real attempts
const LATE = 1800; // runs that reached 30 minutes; item win rates use only these

// Progress is saved after every step, so an interrupted run loses little.
async function save() {
  live.meta.updated = new Date().toISOString();
  live.meta.runs = live.totals.n;
  await writeFile(OUT, JSON.stringify(live));
}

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

const sampleIds = [];
const lateIds = [];
let chunks = 0;

// Reads runs with ids in (from, end] that started in [tFrom, tTo), one explorer query per CHUNK
// ids. setCursor saves the progress after every chunk.
async function readRange(from, end, tFrom, tTo, setCursor) {
  while (from < end && chunks < MAX_CHUNKS) {
    const to = Math.min(from + CHUNK, end);
    const rows = await sql(
      `select match_id m, radiant_win w, duration d, start_time t, avg_rank_tier r, radiant_team h ` +
        `from public_matches where match_id > ${from} and match_id <= ${to} and game_mode = 19`,
    );
    chunks++;
    for (const row of rows) {
      if (!row.h || row.h.length !== 4 || row.t * 1000 < tFrom || row.t * 1000 >= tTo) continue;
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
    setCursor(to);
    from = to;
    await save();
    console.log(`explorer ${chunks}: ${rows.length} rows, cursor ${to}`);
  }
  return from >= end;
}

async function readRuns() {
  // Backfill: SINCE is earlier than the data starts. Read [SINCE, old start) first.
  if (live.meta.since && Date.parse(SINCE) < Date.parse(live.meta.since)) {
    const b = (live.meta.backfill ??= {
      since: SINCE,
      until: live.meta.since,
      cursor: await firstIdAfter(Date.parse(SINCE) / 1000),
      // Runs are filtered by start time, so reading a little past the old start is safe.
      end: (await firstIdAfter(Date.parse(live.meta.since) / 1000)) + 400_000,
    });
    const done = await readRange(b.cursor, b.end, Date.parse(b.since), Date.parse(b.until), (c) => (b.cursor = c));
    if (!done) return;
    live.meta.since = b.since;
    delete live.meta.backfill;
    await save();
    console.log(`backfill done: stats now start at ${live.meta.since}`);
  }
  // Stop ~2.5 hours behind the newest match: runs that started later may still be in progress,
  // and public_matches only lists a run once it has ended.
  const latest = (await get(`${API}/publicMatches`))[0].match_id - 400_000;
  const from = live.meta.cursor ?? (await firstIdAfter(Date.parse(SINCE) / 1000));
  await readRange(from, latest, Date.parse(live.meta.since ?? SINCE), Infinity, (c) => (live.meta.cursor = c));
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
try {
  await main();
} catch (e) {
  if (!(e instanceof OutOfBudget)) throw e;
  console.log(e.message + '; saved, run again later');
}
await save();
console.log(`done: ${live.totals.n} runs, ${live.items.runs} with items, ${live.parsed.runs} parsed; ${stats.calls} calls in ${Math.round((Date.now() - t0) / 1000)} s, ${stats.left ?? '?'} left today`);

async function main() {
  await readRuns();
  console.log(`runs total ${live.totals.n}, new sample pool ${sampleIds.length}`);

  const sample = pick(sampleIds, ITEM_SAMPLE);
  let i = 0;
  for (const id of sample) {
    try {
      const m = await get(`${API}/matches/${id}`);
      ingestItems(m);
    } catch (e) {
      if (e instanceof OutOfBudget) throw e;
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
      if (!m) continue;
      if (m.od_data?.has_parsed) {
        ingestParsed(m);
        P.done.push(id);
      } else if (Date.now() / 1000 - m.start_time < 3 * 86400) still.push(id);
    } catch (e) {
      if (e instanceof OutOfBudget) throw e;
      console.warn('parsed', id, e.message);
    }
  }
  P.pending = still;
  P.done = P.done.slice(-5000);
  for (const id of pick(lateIds, PARSE_REQUESTS)) {
    const r = await post(`${API}/request/${id}`);
    if (r) P.pending.push(id);
  }
}
