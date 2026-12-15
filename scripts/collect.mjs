// Local data collector: one command that keeps the site's statistics growing.
//
// Each round it
//   1. updates the live stats (scripts/live/update.mjs, public/data/live.json),
//   2. parses replays with the rest of the day's OpenDota budget (scripts/replays/run.mjs, into the
//      local database data/local/midway.db),
//   3. rebuilds public/data/replays.json from the database (scripts/replays/aggregate.mjs),
//   4. with PUSH=1, commits public/data and pushes, so GitHub Pages rebuilds the site.
// Then it waits until OpenDota's daily budget refills and goes again. ONCE=1 does a single round.
//
//   node scripts/collect.mjs            # keeps going, day after day
//   ONCE=1 node scripts/collect.mjs
//   PUSH=1 node scripts/collect.mjs
//
// The replay step needs the parser jar (mvn -q -f scripts/replays/parser/pom.xml package) or
// PARSER_CLASSPATH, and a Java 21 runtime (JAVA). Other settings pass through to the scripts.

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { API, get, stats, sleep, canSpend } from './lib/opendota.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..');
const ONCE = process.env.ONCE === '1';
const PUSH = process.env.PUSH === '1';
const log = (...a) => console.log(new Date().toISOString().slice(0, 19).replace('T', ' '), ...a);

const run = (cmd, args, env = {}) =>
  new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } });
    p.on('close', (code) => resolve(code));
    p.on('error', () => resolve(-1));
  });

const node = (script, env) => run(process.execPath, [path.join(here, script)], env);

async function publish() {
  await run('git', ['add', 'public/data/live.json', 'public/data/replays.json']);
  // git diff --cached --quiet exits 1 when something is staged
  if ((await run('git', ['diff', '--cached', '--quiet'])) === 0) return log('nothing new to publish');
  await run('git', ['commit', '-m', 'Update stats']);
  await run('git', ['pull', '--rebase']);
  if ((await run('git', ['push'])) !== 0) log('push failed; the commit is local');
}

// Calls left today, as OpenDota reports it (the check itself costs 1 call).
async function budgetLeft() {
  // Forget the last count, or a spent day would block the check itself forever.
  stats.left = null;
  try {
    await get(`${API}/health`);
  } catch {
    // out of budget or offline: stats.left stays as reported
  }
  return stats.left;
}

for (;;) {
  log(`round starts, ${await budgetLeft()} OpenDota calls left today`);
  if ((await node('live/update.mjs')) !== 0) log('live update failed');
  if ((await node('replays/run.mjs')) !== 0) log('replay job failed');
  if ((await node('replays/aggregate.mjs')) !== 0) log('aggregate failed');
  if (PUSH) await publish();
  if (ONCE) break;
  // Wait for the budget to refill (checked every 30 minutes).
  do {
    await sleep(30 * 60_000);
    await budgetLeft();
  } while (!canSpend(500));
}
