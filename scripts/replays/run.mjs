// Downloads and parses Midway of Madness replays for a date range, then stops.
//
// For each day in [FROM, UNTIL) it samples public runs (10+ minutes long) from OpenDota, asks
// OpenDota to fetch each run's replay key (a parse request), downloads the replay from Valve,
// runs the Java parser (scripts/replays/parser) on it and stores a compressed summary in
// data/replays/runs/<day>/<match>.json.gz. The replay file itself is deleted right away.
// Days that already have PER_DAY runs are skipped, so re-running only fills the gaps.
// Valve keeps replays for a limited time (about two weeks), so old days cannot be filled later.
//
//   cd scripts/replays/parser && mvn -q package && cd ../../..
//   FROM=2026-12-10 UNTIL=2026-12-14 PER_DAY=40 node scripts/replays/run.mjs
//   node scripts/replays/aggregate.mjs
//
// Environment:
//   FROM, UNTIL    ISO dates (UTC days). Defaults: the 7.42b release, and 3 hours ago
//   PER_DAY        runs to parse per day, default 40
//   MAX_REPLAYS    cap for this job, default 150
//   MAX_MINUTES    stop starting new work after this long, default 300 (GitHub's limit is 360)
//   BATCH          parse requests in flight at once, default 8
//   PARSER         path to replay-dump.jar (default: scripts/replays/parser/target/replay-dump.jar)
//   JAVA           java executable (default: java)
//   PARSER_CLASSPATH  run the parser from compiled classes instead of the jar (for development)
//   OPENDOTA_API_KEY  optional

import { mkdir, readFile, writeFile, rm, readdir, access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { API, get, post, sql, stats, sleep, firstIdAfter } from '../lib/opendota.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '../..');
const DATA = path.join(ROOT, 'data/replays');
const STATE = path.join(DATA, 'state.json');
const IDS = JSON.parse(await readFile(path.join(ROOT, 'scripts/live/ids.json'), 'utf8'));

const day = (d) => new Date(d).toISOString().slice(0, 10);
const FROM = day(process.env.FROM ?? '2026-12-10');
const UNTIL = process.env.UNTIL ? day(process.env.UNTIL) : day(Date.now() - 3 * 3600_000);
const PER_DAY = +(process.env.PER_DAY ?? 40);
const MAX_REPLAYS = +(process.env.MAX_REPLAYS ?? 150);
const MAX_MINUTES = +(process.env.MAX_MINUTES ?? 300);
const BATCH = +(process.env.BATCH ?? 8);
const PARSER = process.env.PARSER ?? path.join(here, 'parser/target/replay-dump.jar');
const JAVA = process.env.JAVA ?? 'java';
const PARSER_CP = process.env.PARSER_CLASSPATH;
const MIN_DURATION = 600;
const t0 = Date.now();
const timeUp = () => Date.now() - t0 > MAX_MINUTES * 60_000;

try {
  if (!PARSER_CP) await access(PARSER);
} catch {
  console.error(`Parser not found at ${PARSER}. Build it first: mvn -q -f scripts/replays/parser/pom.xml package`);
  process.exit(1);
}
await mkdir(DATA, { recursive: true });
let state;
try {
  state = JSON.parse(await readFile(STATE, 'utf8'));
} catch {
  state = { bounds: {}, failed: {}, schema: {} };
}
const saveState = () => writeFile(STATE, JSON.stringify(state, null, 1));

async function doneIds(d) {
  try {
    return new Set((await readdir(path.join(DATA, 'runs', d))).map((f) => +f.split('.')[0]));
  } catch {
    return new Set();
  }
}

// Match-id bounds of a UTC day, found once and cached.
async function bounds(d) {
  if (state.bounds[d]) return state.bounds[d];
  const start = Date.parse(d + 'T00:00:00Z') / 1000;
  const b = [await firstIdAfter(start), await firstIdAfter(start + 86400)];
  // Only cache days that are over; a later run of today must see the newer matches.
  if ((start + 86400) * 1000 < Date.now() - 3 * 3600_000) {
    state.bounds[d] = b;
    await saveState();
  }
  return b;
}

// A random window of runs from the day, shuffled.
async function candidates(d, want, skip) {
  const [a, b] = await bounds(d);
  const width = 60_000;
  const s = a + Math.floor(Math.random() * Math.max(1, b - a - width));
  const rows = await sql(
    `select match_id m, duration d, radiant_win w, radiant_team h, start_time t from public_matches ` +
      `where match_id >= ${s} and match_id < ${Math.min(b, s + width)} and game_mode = 19 and duration >= ${MIN_DURATION}`,
  );
  const ok = rows.filter((r) => r.h?.length === 4 && !skip.has(r.m) && day(r.t * 1000) === d);
  for (let i = ok.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ok[i], ok[j]] = [ok[j], ok[i]];
  }
  return ok.slice(0, want);
}

// Ask OpenDota for the replay key, then wait until the match has a replay URL.
async function replayUrl(id) {
  await post(`${API}/request/${id}`);
  // OpenDota's parse queue can take a while; check every 30 s for up to 25 minutes.
  for (let i = 0; i < 50; i++) {
    await sleep(30_000);
    const m = await get(`${API}/matches/${id}`).catch(() => null);
    if (m?.replay_url) return m;
  }
  return null;
}

function decompress(buf) {
  const magic = buf.subarray(0, 4).toString('hex');
  if (buf.subarray(0, 7).toString() === 'PBDEMS2') return buf;
  if (magic === '28b52ffd') return zlib.zstdDecompressSync(buf); // Node 22.15+ / 23.8+
  if (buf.subarray(0, 3).toString() === 'BZh') throw new Error('bzip2 replays need the bzip2 tool; not handled');
  throw new Error('unknown replay format ' + magic);
}

async function download(m) {
  const urls = [m.replay_url, m.replay_url.replace(/replay(\d+)\.[^/]+/, 'replay$1.valve.net')];
  for (const u of [...new Set(urls)]) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(300_000) });
      if (r.ok) return decompress(Buffer.from(await r.arrayBuffer()));
    } catch {
      // try the next host
    }
  }
  throw new Error('replay download failed');
}

function parse(file) {
  return new Promise((resolve, reject) => {
    const args = PARSER_CP ? ['-cp', PARSER_CP, 'midway.ReplayDump'] : ['-jar', PARSER];
    const p = spawn(JAVA, ['-Xmx1500m', ...args, file]);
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

// Event schema is the same in every replay: keep it once in state.json, not in every run file.
function stripSchema(dump) {
  for (const [cls, fields] of Object.entries(dump.schema ?? {})) state.schema[cls] ??= fields;
  delete dump.schema;
  delete dump.classes; // entity class counts: only useful while exploring
  return dump;
}

async function processRun(d, row) {
  const m = await replayUrl(row.m);
  if (!m) throw new Error('no replay url');
  const dem = await download(m);
  const file = path.join(tmpdir(), `${row.m}.dem`);
  await writeFile(file, dem);
  try {
    const dump = stripSchema(await parse(file));
    const rec = {
      id: row.m,
      start: m.start_time,
      duration: m.duration,
      win: !!m.radiant_win,
      players: m.players.map((p) => ({ hero: IDS.heroes[p.hero_id] ?? String(p.hero_id), level: p.level, deaths: p.deaths, nw: p.net_worth })),
      dump,
    };
    const dir = path.join(DATA, 'runs', d);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `${row.m}.json.gz`), zlib.gzipSync(JSON.stringify(rec)));
  } finally {
    await rm(file, { force: true });
  }
}

// ---------- main ----------

const days = [];
for (let t = Date.parse(FROM + 'T00:00:00Z'); day(t) < UNTIL; t += 86400_000) days.push(day(t));
console.log(`days ${days[0]} .. ${days.at(-1)}, ${PER_DAY} per day, cap ${MAX_REPLAYS}`);

let parsed = 0;
for (const d of days) {
  if (timeUp() || parsed >= MAX_REPLAYS) break;
  const have = await doneIds(d);
  const failed = new Set(state.failed[d] ?? []);
  let need = PER_DAY - have.size;
  let rounds = 0;
  while (need > 0 && parsed < MAX_REPLAYS && !timeUp() && rounds++ < 10) {
    const batch = await candidates(d, Math.min(need, BATCH), new Set([...have, ...failed]));
    if (!batch.length) break;
    const results = await Promise.allSettled(batch.map((row) => processRun(d, row)));
    results.forEach((r, i) => {
      const id = batch[i].m;
      if (r.status === 'fulfilled') {
        have.add(id);
        parsed++;
        need--;
      } else {
        failed.add(id);
        console.warn(`  ${id}: ${r.reason?.message ?? r.reason}`);
      }
    });
    state.failed[d] = [...failed].slice(-500);
    await saveState();
    console.log(`${d}: ${have.size}/${PER_DAY} (${parsed} this job, ${stats.calls} API calls, ${Math.round((Date.now() - t0) / 60000)} min)`);
  }
}
await saveState();
console.log(`done: ${parsed} replays parsed in ${Math.round((Date.now() - t0) / 60000)} min`);
