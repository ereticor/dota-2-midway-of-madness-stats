// Downloads and parses Midway of Madness replays into the local database (data/local/midway.db).
//
// Runs locally. Each pass of the loop:
//   1. checks the runs it asked OpenDota about: once a run has a replay URL, it downloads the
//      replay from Valve into memory, streams it into the Java parser (scripts/replays/parser) and
//      stores the parsed summary in the database. Replays are never written to disk, and a run
//      that is already in the database is never downloaded again.
//   2. keeps IN_FLIGHT parse requests open, oldest days first (Valve deletes old replays first).
//      Each day gets up to PER_DAY parsed runs; candidates are sampled from OpenDota's SQL explorer.
//
// Only runs of MIN_DURATION seconds or more are sampled, 35 minutes by default: those are the runs
// that reached the final boss (round 14 on difficulty 1-3, round 15 on 4-5). In the first 40
// replays every run that got there lasted 35+ minutes, and 21 of the 25 runs that lasted that long
// got there. Each run records the filter it was sampled with, so aggregate.mjs can tell samples apart.
//
// Replay keys (cluster + salt, needed for the download URL) come from one of two places:
//   gc        (default on Windows) Valve's Game Coordinator, asked through the Steam client that is
//             running on this machine (scripts/replays/gc_keys.py). Costs no OpenDota calls, answers
//             in a second and says when a replay has expired. Valve limits it per account (about
//             100 a day by OpenDota's notes; GC_DAILY caps it here), so when it stops answering the
//             job pauses it for 3 hours and uses OpenDota meanwhile.
//   opendota  a parse request makes OpenDota fetch the key. Costs 10 calls and often the key never
//             arrives; such runs are asked for again once after RETRY_AFTER, then given up on.
// A replay Valve has deleted marks the run "expired"; after 3 of those the day is skipped. (The
// Game Coordinator's own replay state says "expired" after about a week, but such replays were
// still downloadable, so only a failed download counts.)
//
// OpenDota's free tier allows 3,000 calls a day; a parse request costs 10, an explorer query 10,
// a match lookup 1. The job stops when the day's budget is spent (or waits for the next day with
// WAIT=1) and when every day in the range has PER_DAY runs. Run it again any time: it picks up
// where it stopped. Then build the site data with `node scripts/replays/aggregate.mjs`.
//
//   mvn -q -f scripts/replays/parser/pom.xml package
//   node scripts/replays/run.mjs
//
// Environment:
//   FROM, UNTIL    ISO dates (UTC days). Defaults: the event start, and 3 hours ago
//   PER_DAY        parsed runs wanted per day, default 150
//   KEYS           where replay keys come from: gc or opendota (see above)
//   GC_BATCH       match ids per Game Coordinator session, default 25
//   GC_DAILY       Game Coordinator lookups per day at most, default 300
//   PYTHON         Python 3 launcher for gc_keys.py (default: py on Windows, else python3)
//   IN_FLIGHT      OpenDota parse requests open at once, default 12
//   MIN_DURATION   shortest run to sample, in seconds, default 2100 (600 samples every real attempt)
//   MAX_MINUTES    stop after this long (0 = no limit), default 0
//   WAIT           1 = when the daily budget is spent, wait for it to refill instead of stopping
//   PARSER         path to replay-dump.jar (default: scripts/replays/parser/target/replay-dump.jar)
//   JAVA           java executable (default: java)
//   PARSER_CLASSPATH  run the parser from compiled classes instead of the jar (for development)
//   OPENDOTA_RESERVE  daily calls to leave unused, default 30

import { access } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import zlib from 'node:zlib';
import { API, get, post, sql, stats, sleep, firstIdAfter, OutOfBudget, canSpend } from '../lib/opendota.mjs';
import { openDb, kvGet, kvSet, saveRun } from '../lib/db.mjs';
import { EVENT_START } from '../lib/event.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const IDS = JSON.parse(readFileSync(path.join(here, '../live/ids.json'), 'utf8'));

const day = (d) => new Date(d).toISOString().slice(0, 10);
const FROM = day(process.env.FROM ?? EVENT_START);
const UNTIL = process.env.UNTIL ? day(process.env.UNTIL) : day(Date.now() - 3 * 3600_000);
const PER_DAY = +(process.env.PER_DAY ?? 150);
const IN_FLIGHT = +(process.env.IN_FLIGHT ?? 12);
const MAX_MINUTES = +(process.env.MAX_MINUTES ?? 0);
const WAIT = process.env.WAIT === '1';
const PARSER = process.env.PARSER ?? path.join(here, 'parser/target/replay-dump.jar');
const JAVA = process.env.JAVA ?? 'java';
const PARSER_CP = process.env.PARSER_CLASSPATH;
const KEYS = process.env.KEYS ?? (process.platform === 'win32' ? 'gc' : 'opendota');
const GC_BATCH = +(process.env.GC_BATCH ?? 25);
const GC_DAILY = +(process.env.GC_DAILY ?? 300);
const PYTHON = process.env.PYTHON ?? (process.platform === 'win32' ? 'py' : 'python3');

const MIN_DURATION = +(process.env.MIN_DURATION ?? 2100);
const CHECK_EVERY = 10 * 60_000; // look at a requested run this often
const MAX_CHECKS = 4; // then treat that request as lost
const RETRY_AFTER = 3 * 3600_000; // ask again once, this much later
const MAX_REQUESTS = 2;
const EXPIRED_DAY = 3; // expired replays before a day is skipped
const POOL = 300; // candidates kept per day
// Besides the random sample, each day gets up to FOCUS_PER_DAY runs picked for the heroes with the
// fewest parsed runs, so every hero builds up its own stats. Those runs feed only per-hero stats.
const FOCUS_PER_DAY = +(process.env.FOCUS_PER_DAY ?? 60);
const FOCUS_TARGETS = 8; // rarest heroes asked for in one explorer query

const t0 = Date.now();
const timeUp = () => MAX_MINUTES > 0 && Date.now() - t0 > MAX_MINUTES * 60_000;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

try {
  if (!PARSER_CP) await access(PARSER);
} catch {
  console.error(`Parser not found at ${PARSER}. Build it first: mvn -q -f scripts/replays/parser/pom.xml package`);
  process.exit(1);
}

const db = openDb();
const q = (s) => db.prepare(s);
const count = (s, ...a) => Object.values(q(s).get(...a))[0];

const days = [];
for (let t = Date.parse(FROM + 'T00:00:00Z'); day(t) < UNTIL; t += 86400_000) days.push(day(t));
log(`days ${days[0]} .. ${days.at(-1)}, ${PER_DAY} per day, ${IN_FLIGHT} requests in flight`);

// ---------- candidates ----------

// Match-id bounds of a UTC day, found once and cached (only once the day is over).
async function bounds(d) {
  const all = kvGet(db, 'bounds', {});
  if (all[d]) return all[d];
  const start = Date.parse(d + 'T00:00:00Z') / 1000;
  const b = [await firstIdAfter(start), await firstIdAfter(start + 86400)];
  if ((start + 86400) * 1000 < Date.now() - 3 * 3600_000) kvSet(db, 'bounds', { ...kvGet(db, 'bounds', {}), [d]: b });
  return b;
}

// Adds a random sample of the day's runs to the queue. One explorer query. With focus, the sample is
// limited to runs with at least one of the heroes that have the fewest parsed runs.
async function addCandidates(d, focus = false) {
  const [a, b] = await bounds(d);
  const width = focus ? 1_000_000 : 60_000;
  const s = a + Math.floor(Math.random() * Math.max(1, b - a - width));
  const targets = focus
    ? Object.entries(heroRuns())
        .sort((x, y) => x[1] - y[1])
        .slice(0, FOCUS_TARGETS)
        .map(([k]) => heroId[k])
    : [];
  const where = `match_id >= ${s} and match_id < ${Math.min(b, s + width)} and game_mode = 19 and duration >= ${MIN_DURATION}`;
  const cols = 'select match_id m, duration d, radiant_team h, start_time t from public_matches';
  let rows;
  if (focus)
    try {
      rows = await sql(`${cols} where ${where} and radiant_team && ARRAY[${targets.join(',')}]::int[] limit 2000`);
      if (!Array.isArray(rows)) throw new Error('explorer refused the hero filter');
    } catch (e) {
      if (e instanceof OutOfBudget) throw e;
      // the explorer refused the hero filter: take a plain window and filter here
      rows = await sql(`${cols} where match_id >= ${s} and match_id < ${Math.min(b, s + 60_000)} and game_mode = 19 and duration >= ${MIN_DURATION}`);
    }
  else rows = await sql(`${cols} where ${where}`);
  rows ??= [];
  const want = new Set(targets);
  const ok = rows.filter(
    (r) => r.h?.length === 4 && r.d >= MIN_DURATION && day(r.t * 1000) === d && (!focus || r.h.some((h) => want.has(h))),
  );
  for (let i = ok.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ok[i], ok[j]] = [ok[j], ok[i]];
  }
  const ins = q('insert or ignore into queue(id, day, duration, focus, heroes) select ?, ?, ?, ?, ? where not exists (select 1 from runs where id = ?)');
  // Candidates sampled with another filter are dropped, unless already requested.
  q(`delete from queue where status = 'candidate' and requests = 0 and coalesce(duration, 0) < ?`).run(MIN_DURATION);
  let n = 0;
  for (const r of ok.slice(0, POOL)) n += ins.run(r.m, d, r.d, focus ? 1 : 0, r.h.join(','), r.m).changes;
  log(`${d}: ${n} new ${focus ? 'hero-coverage ' : ''}candidates`);
  return n;
}

// ---------- replays ----------

function decompress(buf) {
  if (buf.subarray(0, 7).toString() === 'PBDEMS2') return buf;
  const magic = buf.subarray(0, 4).toString('hex');
  if (magic === '28b52ffd') return zlib.zstdDecompressSync(buf); // Node 22.15+ / 23.8+
  if (buf.subarray(0, 3).toString() === 'BZh') throw new Error('bzip2 replays need the bzip2 tool; not handled');
  throw new Error('unknown replay format ' + magic);
}

class Expired extends Error {}

async function download(m) {
  const urls = [...new Set([m.replay_url, m.replay_url.replace(/replay(\d+)\.[^/]+/, 'replay$1.valve.net')])];
  let gone = 0;
  for (const u of urls) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(300_000) });
      if (r.ok) return decompress(Buffer.from(await r.arrayBuffer()));
      if (r.status === 404 || r.status === 403) gone++;
    } catch {
      // try the next host
    }
  }
  if (gone === urls.length) throw new Expired('replay no longer on Valve servers');
  throw new Error('replay download failed');
}

// Streams the replay into the parser on stdin; resolves with the parser's JSON.
function parse(dem) {
  return new Promise((resolve, reject) => {
    const args = PARSER_CP ? ['-cp', PARSER_CP, 'midway.ReplayDump'] : ['-jar', PARSER];
    const p = spawn(JAVA, ['-Xmx1500m', ...args, '-']);
    p.stdin.on('error', () => {}); // the parser exiting early is reported by its exit code
    p.stdin.end(dem);
    const out = [];
    let err = '';
    p.stdout.on('data', (c) => out.push(c));
    p.stderr.on('data', (c) => (err += c));
    p.on('error', reject);
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(`parser exit ${code}: ${err.slice(0, 500)}`));
      try {
        resolve(JSON.parse(Buffer.concat(out).toString('utf8')));
      } catch (e) {
        reject(e);
      }
    });
  });
}

// The event schema is the same in every replay: keep it once in the database.
function stripSchema(dump) {
  const schema = kvGet(db, 'schema', {});
  let changed = false;
  for (const [cls, fields] of Object.entries(dump.schema ?? {}))
    if (!schema[cls]) {
      schema[cls] = fields;
      changed = true;
    }
  if (changed) kvSet(db, 'schema', schema);
  delete dump.schema;
  delete dump.classes; // entity class counts: only useful while exploring
  delete dump.modifiers; // buff timings: not used by the analysis, a fifth of the size
  return dump;
}

const SLOTS = ['item_0', 'item_1', 'item_2', 'item_3', 'item_4', 'item_5', 'backpack_0', 'backpack_1', 'backpack_2', 'item_neutral', 'item_neutral2'];

async function processRun(m) {
  if (q('select 1 from runs where id = ?').get(m.match_id)) return; // parsed before: no second download
  const dem = await download(m);
  {
    const dump = stripSchema(await parse(dem));
    const rec = {
      id: m.match_id,
      start: m.start_time,
      duration: m.duration,
      win: !!m.radiant_win,
      sample: { minDuration: MIN_DURATION, ...(m.focus ? { focus: true } : {}) },
      players: m.players.map((p) => ({
        hero: IDS.heroes[p.hero_id] ?? String(p.hero_id),
        level: p.level,
        deaths: p.deaths,
        nw: p.net_worth,
        items: p.items ?? SLOTS.map((s) => p[s]).filter(Boolean), // final item ids, to map ids to item names
      })),
      dump,
    };
    saveRun(db, day(m.start_time * 1000), rec);
  }
}

// ---------- replay keys from the Game Coordinator ----------

const today = () => day(Date.now());
const gcUsedToday = () => kvGet(db, 'gc:' + today(), 0);
const gcReady = () => KEYS === 'gc' && kvGet(db, 'gcPausedUntil', 0) < Date.now() && gcUsedToday() < GC_DAILY;

function gcKeys(ids) {
  return new Promise((resolve) => {
    const p = spawn(PYTHON, ['-I', path.join(here, 'gc_keys.py')]);
    let out = '';
    p.stdout.on('data', (c) => (out += c));
    p.stderr.on('data', () => {});
    p.on('error', () => resolve({ rows: [], stopped: `cannot start ${PYTHON}` }));
    p.on('close', () => {
      // steam_api64.dll prints its own lines too; ours are the JSON ones.
      const lines = out.split(/\r?\n/).filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
      const done = lines.find((l) => l.done);
      resolve({ rows: lines.filter((l) => !l.done), stopped: done ? done.stopped : 'gc_keys.py failed' });
    });
    p.stdin.end(ids.join('\n'));
  });
}

// Candidates from the oldest open days first, refilling a day's pool once per pass. Half the batch
// goes to hero coverage: candidates with the heroes that have the fewest parsed runs.
async function pickCandidates(limit) {
  const picked = [];
  const refilled = new Set();
  const runsOf = heroRuns();
  const rarity = (heroes) =>
    (heroes ?? '')
      .split(',')
      .map((id) => runsOf[IDS.heroes[id]])
      .filter((n) => n !== undefined)
      .reduce((s, n) => s + 1 / (1 + n), 0);
  const pick = (d, n, focus) => {
    const rows = q(
      `select id, day, focus, heroes from queue where status = 'candidate' and focus = ? and day = ? and coalesce(duration, 0) >= ? order by requests, random()`,
    ).all(focus, d, MIN_DURATION);
    if (focus) rows.sort((a, b) => rarity(b.heroes) - rarity(a.heroes));
    return rows.slice(0, n);
  };
  const take = async (list, focus, cap, lim) => {
    for (const d of list) {
      if (picked.length >= lim) break;
      const have = count('select count(*) from runs where day = ? and focus = ?', d, focus);
      const want = cap - have - count(`select count(*) from queue where status = 'requested' and day = ? and focus = ?`, d, focus);
      if (want <= 0) continue;
      const n = Math.min(want, lim - picked.length);
      let rows = pick(d, n, focus);
      const key = d + focus;
      if (!rows.length && !refilled.has(key)) {
        refilled.add(key);
        try {
          if (await addCandidates(d, !!focus)) rows = pick(d, n, focus);
        } catch (e) {
          // No OpenDota budget for new coverage candidates: carry on with the random sample.
          if (!(e instanceof OutOfBudget) || !focus) throw e;
        }
      }
      picked.push(...rows);
    }
  };
  await take(focusDays(), 1, FOCUS_PER_DAY, Math.ceil(limit / 2));
  await take(openDays(), 0, PER_DAY, limit);
  if (picked.length < limit) await take(focusDays(), 1, FOCUS_PER_DAY, limit);
  return picked;
}

async function gcPass() {
  const batch = await pickCandidates(Math.min(GC_BATCH, GC_DAILY - gcUsedToday()));
  if (!batch.length) return false;
  const { rows, stopped } = await gcKeys(batch.map((r) => r.id));
  kvSet(db, 'gc:' + today(), gcUsedToday() + rows.length);
  const dayOf = new Map(batch.map((r) => [r.id, r.day]));
  const focusOf = new Set(batch.filter((r) => r.focus).map((r) => r.id));
  const mark = (id, status, error) => q('update queue set status = ?, error = ?, checked_at = ? where id = ?').run(status, error, Date.now(), id);
  for (const g of rows) {
    const d = dayOf.get(g.id);
    if (g.result !== 1) mark(g.id, 'failed', `Game Coordinator: result ${g.result}`);
    else if (g.state === 1 || !g.salt || !g.cluster) mark(g.id, 'failed', 'no replay recorded');
    else {
      const m = {
        match_id: g.id,
        replay_url: `http://replay${g.cluster}.valve.net/570/${g.id}_${g.salt}.dem.bz2`,
        start_time: g.start,
        duration: g.duration,
        radiant_win: g.outcome === 2,
        players: g.players,
        focus: focusOf.has(g.id),
      };
      try {
        await processRun(m);
        parsedNow++;
        log(`${d}: parsed ${g.id} (${count('select count(*) from runs where day = ?', d)} that day, key from the Game Coordinator)`);
      } catch (e) {
        mark(g.id, e instanceof Expired ? 'expired' : 'failed', String(e.message).slice(0, 300));
        log(`${d}: ${g.id} ${e.message.slice(0, 120)}`);
      }
    }
  }
  if (stopped) {
    const wait = /Dota 2 is running/.test(stopped) ? 30 * 60_000 : 3 * 3600_000;
    kvSet(db, 'gcPausedUntil', Date.now() + wait);
    log(`Game Coordinator: ${stopped}; using OpenDota for the next ${wait / 60_000} minutes`);
  }
  return true;
}

// ---------- the loop ----------

const expiredDays = () => new Set(q(`select day from queue where status = 'expired' group by day having count(*) >= ${EXPIRED_DAY}`).all().map((r) => r.day));
let parsedNow = 0;

async function checkRequested() {
  const due = q(`select * from queue where status = 'requested' and coalesce(checked_at, requested_at) <= ? order by requested_at`).all(Date.now() - CHECK_EVERY);
  for (const row of due) {
    const m = await get(`${API}/matches/${row.id}`).catch((e) => {
      if (e instanceof OutOfBudget) throw e;
      return null;
    });
    if (m?.replay_url) {
      try {
        await processRun(m);
        parsedNow++;
        log(`${row.day}: parsed ${row.id} (${count('select count(*) from runs where day = ?', row.day)} that day)`);
      } catch (e) {
        const status = e instanceof Expired ? 'expired' : 'failed';
        q('update queue set status = ?, error = ?, checked_at = ? where id = ?').run(status, String(e.message).slice(0, 300), Date.now(), row.id);
        log(`${row.day}: ${row.id} ${status}: ${e.message.slice(0, 120)}`);
      }
      continue;
    }
    const checks = row.checks + 1;
    if (checks < MAX_CHECKS) q('update queue set checks = ?, checked_at = ? where id = ?').run(checks, Date.now(), row.id);
    else if (row.requests < MAX_REQUESTS) q(`update queue set status = 'candidate', checks = ?, checked_at = ? where id = ?`).run(checks, Date.now(), row.id);
    else q(`update queue set status = 'failed', error = 'no replay key from OpenDota', checked_at = ? where id = ?`).run(Date.now(), row.id);
  }
}

// Days that still need runs, oldest first.
function openDays() {
  const skip = expiredDays();
  return days.filter((d) => !skip.has(d) && count('select count(*) from runs where day = ? and focus = 0', d) < PER_DAY);
}

// Days that still take hero-coverage runs, oldest first.
function focusDays() {
  if (!FOCUS_PER_DAY) return [];
  const skip = expiredDays();
  return days.filter((d) => !skip.has(d) && count('select count(*) from runs where day = ? and focus = 1', d) < FOCUS_PER_DAY);
}

// Parsed runs per hero (every run counts), and the heroes with the fewest first.
function heroRuns() {
  const n = Object.fromEntries(Object.values(IDS.heroes).map((k) => [k, 0]));
  for (const { heroes } of q('select heroes from runs').all()) for (const h of (heroes ?? '').split(',')) if (h in n) n[h]++;
  return n;
}
const heroId = Object.fromEntries(Object.entries(IDS.heroes).map(([id, k]) => [k, +id]));

// OpenDota refusing parse requests in a row means it will not take them for now (each one still
// costs 10 calls): stop asking for a few hours instead of spending the day's budget on refusals.
const MAX_REFUSED = 3;
const REFUSED_PAUSE = 3 * 3600_000;
const odPaused = () => kvGet(db, 'odPausedUntil', 0) > Date.now();

async function fillRequests() {
  if (odPaused()) return;
  let refused = 0;
  const tried = new Set(); // days whose candidate pool was refilled in this pass
  for (const d of openDays()) {
    for (;;) {
      if (count(`select count(*) from queue where status = 'requested'`) >= IN_FLIGHT) return;
      const have = count('select count(*) from runs where day = ? and focus = 0', d);
      const active = count(`select count(*) from queue where status = 'requested' and day = ?`, d);
      if (have + active >= PER_DAY) break;
      // Fresh candidates first, then lost requests whose retry time has come.
      const row = q(
        `select id from queue where status = 'candidate' and focus = 0 and day = ? and coalesce(duration, 0) >= ? and (requests = 0 or requested_at <= ?) order by requests, random() limit 1`,
      ).get(d, MIN_DURATION, Date.now() - RETRY_AFTER);
      if (!row) {
        // Only refill the pool when the day has no candidates at all (not even retries waiting).
        if (tried.has(d) || count(`select count(*) from queue where status = 'candidate' and focus = 0 and day = ? and coalesce(duration, 0) >= ?`, d, MIN_DURATION) > 0) break;
        tried.add(d);
        if (!(await addCandidates(d))) break;
        continue;
      }
      if (!canSpend(10)) throw new OutOfBudget();
      const r = await post(`${API}/request/${row.id}`);
      refused = r ? 0 : refused + 1;
      if (refused >= MAX_REFUSED) {
        kvSet(db, 'odPausedUntil', Date.now() + REFUSED_PAUSE);
        log(`OpenDota refused ${refused} parse requests in a row; no more requests for ${REFUSED_PAUSE / 3600_000} hours`);
      }
      if (r) q(`update queue set status = 'requested', requests = requests + 1, checks = 0, requested_at = ?, checked_at = null where id = ?`).run(Date.now(), row.id);
      // Refused (OpenDota does not know the match yet, or a network error): try again later, twice at most.
      else
        q(
          `update queue set requests = requests + 1, requested_at = ?, status = case when requests + 1 >= ${MAX_REQUESTS} then 'failed' else 'candidate' end, error = 'parse request refused' where id = ?`,
        ).run(Date.now(), row.id);
      if (refused >= MAX_REFUSED) return;
    }
  }
}

// When the daily budget is spent: check every 30 minutes until it refills.
async function waitForBudget() {
  for (;;) {
    await sleep(30 * 60_000);
    try {
      await get(`${API}/health`);
    } catch {
      // still out
    }
    if (canSpend(100)) return;
    log(`waiting for budget (${stats.left} left)`);
  }
}

for (;;) {
  if (timeUp()) break;
  // OpenDota running out only stops the OpenDota parts; Game Coordinator keys need no budget.
  let out = false;
  const od = async (fn) => {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof OutOfBudget)) throw e;
      out = true;
    }
  };
  await od(checkRequested);
  if (gcReady() && (await od(gcPass))) continue; // keys from the Game Coordinator: no waiting
  if (!out && !gcReady()) await od(fillRequests);
  if (out) {
    log('OpenDota daily budget used up');
    if (!WAIT) break;
    await waitForBudget();
    continue;
  }
  const inFlight = count(`select count(*) from queue where status = 'requested'`);
  const open = [...new Set([...openDays(), ...(gcReady() ? focusDays() : [])])];
  const ph = open.map(() => '?').join(',');
  const waiting = open.length
    ? count(`select count(*) from queue where status = 'candidate' and coalesce(duration, 0) >= ? and day in (${ph})`, MIN_DURATION, ...open)
    : 0;
  if (!inFlight && !waiting) break; // every day done, or no candidates left to try
  await sleep(60_000);
}

const total = count('select count(*) from runs');
log(`done: ${parsedNow} parsed now, ${total} in the database; ${stats.calls} OpenDota calls used, ${stats.left ?? '?'} left today`);
