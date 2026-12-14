// Local SQLite store for parsed replays (Node's built-in node:sqlite, Node 22.13+).
//
// The database lives in data/local/midway.db and is not committed: it only holds the parsed
// summaries of runs (never the replay files), so it grows by about 6 KB a run. The site gets
// public/data/replays.json, which scripts/replays/aggregate.mjs builds from it.
//
// Tables:
//   runs   one row per parsed run; rec is the gzipped JSON summary written by run.mjs
//   queue  runs picked for parsing and where they are: candidate, requested, failed, expired
//   kv     small JSON values: day match-id bounds, the event entity schema

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import zlib from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DB_FILE = process.env.MIDWAY_DB ?? path.join(here, '../../data/local/midway.db');

export function openDb() {
  mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const db = new DatabaseSync(DB_FILE);
  db.exec(`
    pragma journal_mode = wal;
    create table if not exists runs (
      id integer primary key, day text not null, start integer, duration integer, win integer,
      difficulty integer, max_round integer, parsed_at integer, rec blob not null
    );
    create index if not exists runs_day on runs(day);
    create table if not exists queue (
      id integer primary key, day text not null, duration integer,
      status text not null default 'candidate',  -- candidate | requested | failed | expired
      requests integer not null default 0, checks integer not null default 0,
      requested_at integer, checked_at integer, error text
    );
    create index if not exists queue_status on queue(status, day);
    create table if not exists kv (key text primary key, value text not null);
  `);
  return db;
}

export const kvGet = (db, key, dflt = null) => {
  const row = db.prepare('select value from kv where key = ?').get(key);
  return row ? JSON.parse(row.value) : dflt;
};
export const kvSet = (db, key, value) =>
  db.prepare('insert into kv(key, value) values(?, ?) on conflict(key) do update set value = excluded.value').run(key, JSON.stringify(value));

export const packRec = (rec) => zlib.gzipSync(JSON.stringify(rec));
export const unpackRec = (blob) => JSON.parse(zlib.gunzipSync(blob).toString('utf8'));

/** Difficulty and last round reached, read from the run's state timeline. */
export function runFacts(rec) {
  let difficulty = null;
  let maxRound = 0;
  for (const [, f, v] of rec.dump?.rules ?? []) {
    if (f === 'm_pGameRules.m_nCustomGameDifficulty') difficulty = v;
    else if (f === 'm_nCurrentRoundNumber') maxRound = Math.max(maxRound, v);
  }
  return { difficulty, maxRound };
}

export function saveRun(db, day, rec) {
  const { difficulty, maxRound } = runFacts(rec);
  db.prepare(
    `insert or replace into runs(id, day, start, duration, win, difficulty, max_round, parsed_at, rec)
     values(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(rec.id, day, rec.start, rec.duration, rec.win ? 1 : 0, difficulty, maxRound, Date.now(), packRec(rec));
  db.prepare('delete from queue where id = ?').run(rec.id);
}
