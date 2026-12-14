// Small OpenDota client shared by scripts/live and scripts/replays.
//
// Free tier (no key): 3,000 calls a day and 60 a minute per IP. Most endpoints cost 1 call, but
// the SQL explorer and parse requests (POST /request) cost 10 each. Calls are paced by cost so the
// minute limit is never hit, and the client reads X-Rate-Limit-Remaining-Day from every response:
// once fewer than OPENDOTA_RESERVE calls (default 30) are left for the day it throws OutOfBudget,
// which the jobs catch to save their progress and stop cleanly.

export const API = 'https://api.opendota.com/api';
const KEY = process.env.OPENDOTA_API_KEY;
const RESERVE = +(process.env.OPENDOTA_RESERVE ?? 30);
const PER_CALL = KEY ? 220 : 1050; // ms per call of cost 1 (60 a minute without a key)

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** calls: cost spent by this process; left: calls left today as last reported by OpenDota. */
export const stats = { calls: 0, left: null };

export class OutOfBudget extends Error {
  constructor() {
    super(`OpenDota daily budget used up (${stats.left} calls left, reserve ${RESERVE})`);
    this.name = 'OutOfBudget';
  }
}

const withKey = (url) => (KEY ? url + (url.includes('?') ? '&' : '?') + 'api_key=' + KEY : url);
const costOf = (url, method) => (method === 'POST' || url.includes('/explorer') ? 10 : 1);

/** True when there is room for a call of this cost today. */
export const canSpend = (cost = 1) => stats.left === null || stats.left - cost >= RESERVE;

let last = 0;
async function call(url, method = 'GET') {
  const cost = costOf(url, method);
  if (!canSpend(cost)) throw new OutOfBudget();
  const wait = last + cost * PER_CALL - Date.now();
  if (wait > 0) await sleep(wait);
  last = Date.now();
  stats.calls += cost;
  const r = await fetch(withKey(url), { method, signal: AbortSignal.timeout(method === 'POST' ? 60_000 : 120_000) });
  const left = r.headers.get('x-rate-limit-remaining-day');
  if (left !== null) stats.left = +left;
  return r;
}

export async function get(url, tries = 5) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await call(url);
      if (r.status === 429) {
        if (stats.left !== null && stats.left < RESERVE) throw new OutOfBudget();
        await sleep(65_000);
        continue;
      }
      if (r.status === 404) return null;
      const j = await r.json();
      if (j && (j.error || j.err)) {
        const e = String(j.error || j.err);
        if (/daily|day/i.test(e) && /limit/i.test(e)) throw new OutOfBudget();
        if (/rate limit/i.test(e)) {
          await sleep(65_000);
          continue;
        }
        throw new Error(e);
      }
      return j;
    } catch (e) {
      if (e instanceof OutOfBudget || i === tries - 1) throw e;
      await sleep(5000 * (i + 1));
    }
  }
  throw new Error('gave up on ' + url);
}

export async function post(url) {
  const r = await call(url, 'POST').catch((e) => {
    if (e instanceof OutOfBudget) throw e;
    return null;
  });
  if (!r) return null;
  if (r.status === 429) {
    if (!canSpend(10)) throw new OutOfBudget();
    await sleep(65_000); // minute limit: let it pass, the caller retries later
    return null;
  }
  return r.ok ? r.json() : null;
}

export const sql = (q) => get(`${API}/explorer?sql=${encodeURIComponent(q)}`).then((j) => j.rows);

/** Newest match id OpenDota knows about. */
export const latestId = async () => (await get(`${API}/publicMatches`))[0].match_id;

/** First match id that started at or after unix time t (binary search over /publicMatches pages). */
export async function firstIdAfter(t) {
  let hi = await latestId();
  let lo = hi - 60_000_000;
  while (hi - lo > 200_000) {
    const mid = Math.floor((lo + hi) / 2);
    const page = await get(`${API}/publicMatches?less_than_match_id=${mid}`);
    if (!page.length || page[0].start_time < t) lo = mid;
    else hi = mid;
  }
  return lo;
}
