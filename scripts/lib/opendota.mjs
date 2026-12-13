// Small OpenDota client shared by scripts/live and scripts/replays.
// Free tier: 60 calls a minute, 50,000 a month. Set OPENDOTA_API_KEY to raise the limits.

export const API = 'https://api.opendota.com/api';
const KEY = process.env.OPENDOTA_API_KEY;
const GAP = KEY ? 250 : 1100; // ms between calls

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const stats = { calls: 0 };

const withKey = (url) => (KEY ? url + (url.includes('?') ? '&' : '?') + 'api_key=' + KEY : url);

export async function get(url, tries = 5) {
  for (let i = 0; i < tries; i++) {
    stats.calls++;
    await sleep(GAP);
    try {
      const r = await fetch(withKey(url), { signal: AbortSignal.timeout(120_000) });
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

export async function post(url) {
  stats.calls++;
  await sleep(GAP);
  const r = await fetch(withKey(url), { method: 'POST', signal: AbortSignal.timeout(60_000) }).catch(() => null);
  if (!r) return null;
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
