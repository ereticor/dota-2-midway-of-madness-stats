import { useState } from 'react';
import { fmtTime, useData } from '../data';
import type { Live, WL } from '../types';
import { HeroIcon, ItemIcon, useHeroName, useItemModal } from './Icons';
import { HeroReplays } from './Replays';

// Live stats come from public/data/live.json, built by scripts/live/update.mjs from OpenDota.

const pct = (w: number, n: number) => (n ? (100 * w) / n : 0);
const f1 = (x: number) => x.toFixed(1);
const fmtN = (n: number) => (n >= 1e6 ? `${f1(n / 1e6)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n.toLocaleString());
const unit = (k: string) =>
  k
    .replace(/^(dark_carnival_|dc_)/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

function Delta({ v, digits = 1 }: { v: number; digits?: number }) {
  return (
    <span className={v > 0 ? 'pos' : v < 0 ? 'neg' : ''}>
      {v > 0 ? '+' : ''}
      {v.toFixed(digits)}
    </span>
  );
}

function Bar({ value, max, cls = '' }: { value: number; max: number; cls?: string }) {
  return (
    <span className="bar">
      <span className={`bar-fill ${cls}`} style={{ width: `${Math.max(0, Math.min(100, (100 * value) / max))}%` }} />
    </span>
  );
}

export function LiveSource({ live }: { live: Live }) {
  return (
    <p className="muted small">
      {fmtN(live.totals.n)} public runs since {live.meta.since.slice(0, 10)} from{' '}
      <a href="https://www.opendota.com" target="_blank" rel="noreferrer">
        OpenDota
      </a>
      , updated {live.meta.updated.slice(0, 16).replace('T', ' ')} UTC. Runs shorter than {live.meta.minDuration / 60} minutes are left out as
      early quits. The data has no difficulty level, so all difficulties are mixed together. <a href="#/live">How this works</a>
    </p>
  );
}

function teammates(live: Live, key: string) {
  const out: { hero: string; n: number; wr: number }[] = [];
  for (const [pair, [n, w]] of Object.entries(live.pairs)) {
    const [a, b] = pair.split('|');
    if (a !== key && b !== key) continue;
    out.push({ hero: a === key ? b : a, n, wr: pct(w, n) });
  }
  return out;
}

function trios(live: Live, key: string | null, min: number) {
  const out: { heroes: string[]; n: number; wr: number }[] = [];
  for (const [t, [n, w]] of Object.entries(live.trios)) {
    if (n < min) continue;
    const hs = t.split('|');
    if (key && !hs.includes(key)) continue;
    out.push({ heroes: key ? hs.filter((h) => h !== key) : hs, n, wr: pct(w, n) });
  }
  return out.sort((a, b) => b.wr - a.wr);
}

/** The "Live stats" tab of a hero page. */
export function HeroLive({ heroKey, videoWr }: { heroKey: string; videoWr?: number }) {
  const { live } = useData();
  const { open, modal } = useItemModal();
  const name = useHeroName();
  if (!live) return <p className="notice">Live stats are not available in this build.</p>;
  const h = live.heroes[heroKey];
  if (!h || !h.n) return <p className="notice">No public runs with this hero yet.</p>;
  const wr = pct(h.w, h.n);
  const avg = pct(live.totals.w, live.totals.n);
  const lateWr = pct(h.lateW, h.late);
  const mates = teammates(live, heroKey).filter((m) => m.n >= 300);
  const best = [...mates].sort((a, b) => b.wr - a.wr).slice(0, 6);
  const worst = [...mates].sort((a, b) => a.wr - b.wr).slice(0, 6);
  const tri = trios(live, heroKey, 150);
  const days = Object.entries(live.days)
    .map(([d, v]) => ({ d, wl: v.heroes[heroKey] ?? ([0, 0] as WL) }))
    .filter((x) => x.wl[0] > 0)
    .sort((a, b) => a.d.localeCompare(b.d));
  const ih = live.items.heroes[heroKey];
  const minItem = ih ? Math.max(10, Math.round(ih.lateRuns * 0.04)) : 0;
  const items = ih
    ? Object.entries(ih.items)
        .filter(([, [n]]) => n >= minItem)
        .map(([k, [n, w]]) => ({ k, n, wr: pct(w, n), share: pct(n, ih.lateRuns) }))
        .sort((a, b) => b.share - a.share)
        .slice(0, 30)
    : [];
  const ph = live.parsed.heroes[heroKey];
  const killers = ph ? Object.entries(ph.killers).sort((a, b) => b[1] - a[1]).slice(0, 8) : [];

  return (
    <div className="grid2">
      <section className="card span2">
        <div className="row wrap live-kpis">
          <div className="kpi">
            <b className={wr >= avg ? 'wr' : 'neg'}>{f1(wr)}%</b>
            <span>win rate</span>
          </div>
          {videoWr !== undefined && (
            <div className="kpi">
              <b>
                <Delta v={wr - videoWr} />
              </b>
              <span>vs video ({videoWr}%)</span>
            </div>
          )}
          <div className="kpi">
            <b>{fmtN(h.n)}</b>
            <span>runs</span>
          </div>
          <div className="kpi">
            <b>{fmtTime(h.dur / h.n)}</b>
            <span>avg run length</span>
          </div>
          <div className="kpi">
            <b>{f1(pct(h.late, h.n))}%</b>
            <span>reach {live.meta.late / 60} min</span>
          </div>
          <div className="kpi">
            <b>{f1(lateWr)}%</b>
            <span>win rate after {live.meta.late / 60} min</span>
          </div>
        </div>
        <LiveSource live={live} />
      </section>

      <section className="card">
        <h3>Best teammates</h3>
        <MateTable rows={best} base={wr} name={name} />
      </section>
      <section className="card">
        <h3>Worst teammates</h3>
        <MateTable rows={worst} base={wr} name={name} />
      </section>

      <section className="card">
        <h3>Best trios with {name(heroKey)}</h3>
        <table className="tbl">
          <thead>
            <tr>
              <th>With</th>
              <th>Runs</th>
              <th>Win rate</th>
            </tr>
          </thead>
          <tbody>
            {tri.slice(0, 8).map((t) => (
              <tr key={t.heroes.join()}>
                <td>
                  <span className="row">
                    {t.heroes.map((x) => (
                      <a key={x} href={`#/hero/${x}`} title={name(x)}>
                        <HeroIcon k={x} size={40} />
                      </a>
                    ))}
                  </span>
                </td>
                <td className="muted">{fmtN(t.n)}</td>
                <td className="wr">{f1(t.wr)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">Trios with at least 150 runs. The fourth slot is anyone.</p>
      </section>

      <section className="card">
        <h3>By day</h3>
        <table className="tbl">
          <thead>
            <tr>
              <th>Day (UTC)</th>
              <th>Runs</th>
              <th>Win rate</th>
            </tr>
          </thead>
          <tbody>
            {days.map(({ d, wl }) => (
              <tr key={d}>
                <td>{d}</td>
                <td className="muted">{fmtN(wl[0])}</td>
                <td>
                  <span className="row">
                    <Bar value={pct(wl[1], wl[0])} max={70} />
                    {f1(pct(wl[1], wl[0]))}%
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card span2">
        <h3>Final items in runs that reached {live.meta.late / 60} minutes</h3>
        {ih && ih.lateRuns ? (
          <>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>In builds</th>
                  <th>Win rate</th>
                  <th>vs hero</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.k}>
                    <td>
                      <ItemIcon k={it.k} size={36} onClick={open} />
                    </td>
                    <td>
                      <span className="row">
                        <Bar value={it.share} max={100} cls="muted-fill" />
                        {f1(it.share)}% <span className="muted small">({it.n})</span>
                      </span>
                    </td>
                    <td>{f1(it.wr)}%</td>
                    <td>
                      <Delta v={it.wr - lateWr} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small">
              From {ih.lateRuns} sampled runs with this hero that lasted {live.meta.late / 60}+ minutes (inventory, backpack and neutral slots at the
              end of the run). Items with fewer than {minItem} appearances are hidden. Win rates compare with this hero's {f1(lateWr)}% after{' '}
              {live.meta.late / 60} minutes. Shorter runs are left out so that items that simply come late do not look better.
            </p>
          </>
        ) : (
          <p className="muted">No sampled runs yet.</p>
        )}
      </section>

      {killers.length > 0 && ph && (
        <section className="card span2">
          <h3>What kills {name(heroKey)}</h3>
          <table className="tbl">
            <tbody>
              {killers.map(([k, n]) => (
                <tr key={k}>
                  <td>{unit(k)}</td>
                  <td>
                    <span className="row">
                      <Bar value={n} max={killers[0][1]} cls="neg-fill" />
                      {f1(pct(n, ph.deaths))}%
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">
            {ph.deaths} deaths in {ph.runs} replays parsed by OpenDota.
          </p>
        </section>
      )}
      <div className="span2">
        <HeroReplays heroKey={heroKey} />
      </div>
      {modal}
    </div>
  );
}

function MateTable({ rows, base, name }: { rows: { hero: string; n: number; wr: number }[]; base: number; name: (k: string) => string }) {
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Hero</th>
          <th>Runs</th>
          <th>Win rate</th>
          <th>vs hero</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((m) => (
          <tr key={m.hero}>
            <td>
              <a href={`#/hero/${m.hero}`} className="row">
                <HeroIcon k={m.hero} size={40} /> {name(m.hero)}
              </a>
            </td>
            <td className="muted">{fmtN(m.n)}</td>
            <td>{f1(m.wr)}%</td>
            <td>
              <Delta v={m.wr - base} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type SortKey = 'wr' | 'n' | 'late' | 'video' | 'diff' | 'name';

/** #/live: all heroes, teams, run lengths and method. */
export function LivePage() {
  const { live, heroes, game } = useData();
  const name = useHeroName();
  const [sort, setSort] = useState<SortKey>('wr');
  const { open, modal } = useItemModal();
  if (!live) return <p className="notice">Live stats are not available in this build.</p>;
  const video = Object.fromEntries(heroes.map((h) => [h.key, h.winRate]));
  const avg = pct(live.totals.w, live.totals.n);
  const rows = game.heroes
    .map((g) => {
      const h = live.heroes[g.key] ?? { n: 0, w: 0, dur: 0, late: 0, lateW: 0, quits: 0 };
      const wr = pct(h.w, h.n);
      return { key: g.key, n: h.n, wr, late: pct(h.lateW, h.late), video: video[g.key], diff: video[g.key] !== undefined ? wr - video[g.key] : -999 };
    })
    .sort((a, b) =>
      sort === 'name' ? name(a.key).localeCompare(name(b.key)) : sort === 'video' ? (b.video ?? -1) - (a.video ?? -1) : (b[sort] as number) - (a[sort] as number),
    );
  const th = (k: SortKey, l: string) => (
    <th className="clickable" onClick={() => setSort(k)}>
      {l}
      {sort === k ? ' ▾' : ''}
    </th>
  );
  const dur = Object.entries(live.durations)
    .map(([b, [n, w]]) => ({ b: +b, n, w }))
    .filter((d) => d.b < 90)
    .sort((a, b) => a.b - b.b);
  const maxDur = Math.max(...dur.map((d) => d.n));
  const topTrios = trios(live, null, 1000);
  const killers = Object.entries(live.parsed.killers).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const killTotal = Object.values(live.parsed.killers).reduce((a, b) => a + b, 0);
  const antiques = Object.entries(live.parsed.antiqueTimes)
    .filter(([, a]) => a.n >= 5)
    .map(([k, a]) => ({ k, n: a.n, t: a.sum / a.n, wr: pct(a.w, a.n) }))
    .sort((a, b) => b.n - a.n);

  return (
    <div>
      <h1>Live stats</h1>
      <div className="row wrap live-kpis">
        <div className="kpi">
          <b>{fmtN(live.totals.n)}</b>
          <span>runs</span>
        </div>
        <div className="kpi">
          <b>{f1(avg)}%</b>
          <span>win rate</span>
        </div>
        <div className="kpi">
          <b>{f1(pct(live.totals.quits, live.totals.n + live.totals.quits))}%</b>
          <span>quit before {live.meta.minDuration / 60} min</span>
        </div>
        <div className="kpi">
          <b>{fmtN(live.items.runs)}</b>
          <span>runs sampled for items</span>
        </div>
        <div className="kpi">
          <b>{live.parsed.runs}</b>
          <span>replays parsed</span>
        </div>
      </div>
      <LiveSource live={live} />

      <section className="card">
        <h3>Heroes</h3>
        <table className="tbl">
          <thead>
            <tr>
              {th('name', 'Hero')}
              {th('wr', 'Win rate')}
              {th('n', 'Runs')}
              {th('late', `Win rate after ${live.meta.late / 60} min`)}
              {th('video', 'Video win rate')}
              {th('diff', 'Change')}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="clickable" onClick={() => (location.hash = `#/hero/${r.key}`)}>
                <td>
                  <span className="row">
                    <HeroIcon k={r.key} size={44} />
                    <b>{name(r.key)}</b>
                  </span>
                </td>
                <td>
                  <span className="row">
                    <Bar value={r.wr} max={70} />
                    <span className={r.wr >= avg ? 'wr' : 'neg'}>{f1(r.wr)}%</span>
                  </span>
                </td>
                <td className="muted">{fmtN(r.n)}</td>
                <td>{f1(r.late)}%</td>
                <td className="muted">{r.video !== undefined ? `${r.video}%` : 'new'}</td>
                <td>{r.video !== undefined ? <Delta v={r.diff} /> : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="grid2">
        <section className="card">
          <h3>Best trios</h3>
          <TrioTable rows={topTrios.slice(0, 12)} name={name} />
        </section>
        <section className="card">
          <h3>Worst trios</h3>
          <TrioTable rows={[...topTrios].reverse().slice(0, 12)} name={name} />
        </section>

        <section className="card">
          <h3>Run length</h3>
          <table className="tbl">
            <thead>
              <tr>
                <th>Minutes</th>
                <th>Runs</th>
                <th>Won</th>
              </tr>
            </thead>
            <tbody>
              {dur.map((d) => (
                <tr key={d.b}>
                  <td>
                    {d.b}–{d.b + 5}
                  </td>
                  <td>
                    <span className="row">
                      <Bar value={d.n} max={maxDur} cls="muted-fill" />
                      <span className="muted small">{fmtN(d.n)}</span>
                    </span>
                  </td>
                  <td>{d.w ? `${f1(pct(d.w, d.n))}%` : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">Runs that end before about 30 minutes are losses: the finale is not reached any earlier.</p>
        </section>

        <section className="card">
          <h3>What kills players</h3>
          {killers.length ? (
            <table className="tbl">
              <tbody>
                {killers.map(([k, n]) => (
                  <tr key={k}>
                    <td>{unit(k)}</td>
                    <td>
                      <span className="row">
                        <Bar value={n} max={killers[0][1]} cls="neg-fill" />
                        {f1(pct(n, killTotal))}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">No parsed replays yet.</p>
          )}
          <p className="muted small">From {live.parsed.runs} replays parsed by OpenDota.</p>
        </section>

        {antiques.length > 0 && (
          <section className="card span2">
            <h3>When antiques are completed</h3>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Antique</th>
                  <th>Runs</th>
                  <th>Average time</th>
                  <th>Win rate</th>
                </tr>
              </thead>
              <tbody>
                {antiques.map((a) => (
                  <tr key={a.k}>
                    <td>
                      <ItemIcon k={a.k} size={36} onClick={open} />
                    </td>
                    <td className="muted">{a.n}</td>
                    <td>{fmtTime(a.t)}</td>
                    <td>{f1(a.wr)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small">First purchase time of each antique in replays parsed by OpenDota (antiques with at least 5 purchases).</p>
          </section>
        )}

        <section className="card span2">
          <h3>How this works</h3>
          <ul className="small">
            <li>
              Midway of Madness runs appear in OpenDota's public match list as game mode 19 (event), with the four heroes on Radiant. Each entry has
              the heroes, the result, the length and the start time. A daily job reads every run since the patch {game.meta.patch} release and adds
              them up.
            </li>
            <li>
              Final items come from match details (one request per run), so they use a random sample. Antiques are decoded from the game files' item
              ids.
            </li>
            <li>
              Purchase times and what killed each hero come from replays that OpenDota parses on request. The job requests a few per day.
            </li>
            <li>
              Not in any public data: the difficulty, souvenirs, augments, shop rolls, NPC choices and which round a run ended in. TheWonderCow's
              video numbers come from his own replay parsing, so they are split by difficulty and these are not. A different mix of difficulties,
              as well as the patch, can explain why live win rates differ from the video's.
            </li>
          </ul>
        </section>
      </div>
      {modal}
    </div>
  );
}

function TrioTable({ rows, name }: { rows: { heroes: string[]; n: number; wr: number }[]; name: (k: string) => string }) {
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Trio</th>
          <th>Runs</th>
          <th>Win rate</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => (
          <tr key={t.heroes.join()}>
            <td>
              <span className="row">
                {t.heroes.map((x) => (
                  <a key={x} href={`#/hero/${x}`} title={name(x)}>
                    <HeroIcon k={x} size={40} />
                  </a>
                ))}
              </span>
            </td>
            <td className="muted">{fmtN(t.n)}</td>
            <td className={t.wr >= 40 ? 'wr' : 'neg'}>{f1(t.wr)}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
