import { useMemo, useState } from 'react';
import { fmtTime, useData } from '../data';
import type { Replays, WL } from '../types';
import { ItemIcon, SouvenirName, useHeroName, useItemModal, useSouvenirModal } from './Icons';

// Data from public/data/replays.json, built by scripts/replays (replays parsed with clarity).

const pct = (w: number, n: number) => (n ? (100 * w) / n : 0);
const f1 = (x: number) => x.toFixed(1);
const label = (k: string) =>
  k
    .replace(/^(npc_dota_|modifier_|item_)/, '')
    .replace(/^(dark_carnival_|dc_)/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

/** Every hero death, drawn where it happened. */
export function DeathMap({ data, heroKey }: { data: Replays; heroKey?: string }) {
  const [killer, setKiller] = useState(-1);
  const pts = useMemo(() => data.deaths.filter((d) => (!heroKey || d[2] === heroKey) && (killer < 0 || d[3] === killer)), [data, heroKey, killer]);
  const all = data.deaths;
  if (!all.length) return <p className="muted">No deaths recorded yet.</p>;
  // Fixed bounds from every death, so maps for different heroes line up.
  const xs = all.map((d) => d[0]);
  const ys = all.map((d) => d[1]);
  const pad = 300;
  const x0 = Math.min(...xs) - pad;
  const x1 = Math.max(...xs) + pad;
  const y0 = Math.min(...ys) - pad;
  const y1 = Math.max(...ys) + pad;
  const top = Object.entries(heroKey ? (data.heroKillers[heroKey] ?? {}) : data.killers)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([k]) => data.killerNames.indexOf(k))
    .filter((i) => i >= 0);
  const r = (x1 - x0) / 160;
  return (
    <div>
      <div className="filters">
        <button className={`chip${killer < 0 ? ' active' : ''}`} onClick={() => setKiller(-1)}>
          All killers
        </button>
        {top.map((i) => (
          <button key={i} className={`chip${killer === i ? ' active' : ''}`} onClick={() => setKiller(i)}>
            {label(data.killerNames[i])}
          </button>
        ))}
      </div>
      <svg className="death-map" viewBox={`${x0} ${-y1} ${x1 - x0} ${y1 - y0}`} preserveAspectRatio="xMidYMid meet">
        <rect x={x0} y={-y1} width={x1 - x0} height={y1 - y0} className="death-map-bg" />
        {pts.map((d, i) => (
          <circle key={i} cx={d[0]} cy={-d[1]} r={r} className={d[5] ? 'death won' : 'death lost'}>
            <title>{`${d[2]} · ${label(data.killerNames[d[3]])} · ${fmtTime(d[4])}`}</title>
          </circle>
        ))}
      </svg>
      <p className="muted small">
        {pts.length} deaths. Blue: the run was won anyway; red: the run was lost. Positions are game-world coordinates; the event's arenas
        are spread over the map, so each cluster is one arena.
      </p>
    </div>
  );
}

function SouvenirTable({ rows, base, open }: { rows: [string, WL][]; base: number; open: (k: string) => void }) {
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Souvenir</th>
          <th>Runs</th>
          <th>Win rate</th>
          <th>vs average</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([k, [n, w]]) => (
          <tr key={k}>
            <td>
              <SouvenirName k={k} videoName={label(k)} onOpen={open} compact />
            </td>
            <td className="muted">{n}</td>
            <td>{f1(pct(w, n))}%</td>
            <td className={pct(w, n) >= base ? 'pos' : 'neg'}>
              {pct(w, n) >= base ? '+' : ''}
              {f1(pct(w, n) - base)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Replay section on a hero page. */
export function HeroReplays({ heroKey }: { heroKey: string }) {
  const { replays } = useData();
  const { openSouvenir, souvenirModal } = useSouvenirModal();
  if (!replays || !replays.meta.runs) return null;
  const sv = Object.entries(replays.heroSouvenirs[heroKey] ?? {})
    .filter(([, [n]]) => n >= 3)
    .sort((a, b) => b[1][0] - a[1][0]);
  const heroRuns = Object.values(replays.heroKillers[heroKey] ?? {}).reduce((a, b) => a + b, 0);
  const base = pct(replays.meta.wins, replays.meta.runs);
  if (!sv.length && !heroRuns) return null;
  return (
    <div className="grid2">
      <section className="card">
        <h3>Souvenirs held at the end of a run</h3>
        {sv.length ? <SouvenirTable rows={sv.slice(0, 20)} base={base} open={openSouvenir} /> : <p className="muted">Not enough parsed runs yet.</p>}
        <p className="muted small">From parsed replays. Souvenirs seen in fewer than 3 runs are hidden.</p>
      </section>
      <section className="card">
        <h3>Where this hero dies</h3>
        <DeathMap data={replays} heroKey={heroKey} />
      </section>
      {souvenirModal}
    </div>
  );
}

/** #/replays */
export function ReplaysPage() {
  const { replays } = useData();
  const { open, modal } = useItemModal();
  const { openSouvenir, souvenirModal } = useSouvenirModal();
  const name = useHeroName();
  if (!replays || !replays.meta.runs)
    return (
      <div>
        <h1>Replays</h1>
        <p className="notice">No parsed replays yet. Run the “Parse replays” workflow (see the README).</p>
      </div>
    );
  const m = replays.meta;
  const base = pct(m.wins, m.runs);
  const sv = Object.entries(replays.souvenirs)
    .filter(([, [n]]) => n >= 5)
    .sort((a, b) => pct(b[1][1], b[1][0]) - pct(a[1][1], a[1][0]));
  const progress = Object.entries(replays.progress)
    .filter(([, p]) => p.runs >= Math.max(3, m.runs * 0.05))
    .map(([k, p]) => ({ k, share: pct(p.runs, m.runs), wr: pct(p.wins, p.runs), t: p.sum / p.runs }))
    .sort((a, b) => a.t - b.t);
  const antiques = Object.entries(replays.antiques)
    .filter(([, a]) => a.n >= 3)
    .map(([k, a]) => ({ k, n: a.n, t: a.sum / a.n, wr: pct(a.w, a.n) }))
    .sort((a, b) => a.t - b.t);
  const killers = Object.entries(replays.killers).sort((a, b) => b[1] - a[1]).slice(0, 15);
  const killTotal = Object.values(replays.killers).reduce((a, b) => a + b, 0);
  const counts = Object.entries(replays.souvenirCount).sort((a, b) => +a[0] - +b[0]);
  const top = (o: Record<string, WL>) => Object.entries(o).sort((a, b) => b[1][0] - a[1][0]).slice(0, 40);

  return (
    <div>
      <h1>Replays</h1>
      <div className="row wrap live-kpis">
        <div className="kpi">
          <b>{m.runs}</b>
          <span>replays parsed</span>
        </div>
        <div className="kpi">
          <b>{f1(base)}%</b>
          <span>of them won</span>
        </div>
        <div className="kpi">
          <b>{replays.deaths.length}</b>
          <span>hero deaths</span>
        </div>
        <div className="kpi">
          <b>
            {m.first} – {m.last}
          </b>
          <span>days</span>
        </div>
      </div>
      <p className="muted small">
        A random sample of public runs that lasted 10+ minutes. Each replay is downloaded from Valve and parsed with{' '}
        <a href="https://github.com/skadistats/clarity" target="_blank" rel="noreferrer">
          clarity
        </a>
        . Samples are small, so treat win rates here as rough.
      </p>

      <section className="card">
        <h3>Where heroes die</h3>
        <DeathMap data={replays} />
      </section>

      <div className="grid2">
        <section className="card">
          <h3>Souvenirs by win rate</h3>
          <SouvenirTable rows={sv.slice(0, 40)} base={base} open={openSouvenir} />
          <p className="muted small">Souvenirs held at the end of the run, seen in at least 5 hero-runs. Compared with the {f1(base)}% average.</p>
        </section>
        <section className="card">
          <h3>What kills heroes</h3>
          <table className="tbl">
            <tbody>
              {killers.map(([k, n]) => (
                <tr key={k}>
                  <td>{label(k)}</td>
                  <td className="muted">{n}</td>
                  <td>{f1(pct(n, killTotal))}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h3>How far runs get</h3>
          <table className="tbl">
            <thead>
              <tr>
                <th>Event unit killed</th>
                <th>Avg time</th>
                <th>Runs</th>
                <th>Win rate</th>
              </tr>
            </thead>
            <tbody>
              {progress.map((p) => (
                <tr key={p.k}>
                  <td>{label(p.k)}</td>
                  <td>{fmtTime(p.t)}</td>
                  <td className="muted">{f1(p.share)}%</td>
                  <td>{f1(p.wr)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">First time each boss or event unit died in a run, and the share of runs that got that far.</p>
        </section>

        <section className="card">
          <h3>Souvenirs held at the end</h3>
          <table className="tbl">
            <thead>
              <tr>
                <th>Souvenirs</th>
                <th>Hero-runs</th>
                <th>Win rate</th>
              </tr>
            </thead>
            <tbody>
              {counts.map(([c, [n, w]]) => (
                <tr key={c}>
                  <td>{c}</td>
                  <td className="muted">{n}</td>
                  <td>{f1(pct(w, n))}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {antiques.length > 0 && (
          <section className="card span2">
            <h3>When antiques are bought</h3>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Antique</th>
                  <th>Purchases</th>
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
          </section>
        )}

        <section className="card span2">
          <details>
            <summary>
              <b>Raw event data</b> <span className="muted small">(modifiers, abilities, game events and game-state fields found in the replays)</span>
            </summary>
            <div className="grid2">
              <div>
                <h4>Event modifiers</h4>
                <RawTable rows={top(replays.modifiers)} />
              </div>
              <div>
                <h4>Event abilities</h4>
                <RawTable rows={top(replays.abilities)} />
              </div>
              <div>
                <h4>Game events</h4>
                <table className="tbl small">
                  <tbody>
                    {Object.entries(replays.discovery.gameEvents)
                      .sort((a, b) => b[1].runs - a[1].runs)
                      .map(([k, g]) => (
                        <tr key={k} title={g.sample ?? ''}>
                          <td>{k}</td>
                          <td className="muted">{g.n}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <div>
                <h4>Game-state fields</h4>
                <table className="tbl small">
                  <tbody>
                    {Object.entries(replays.discovery.rulesFields).map(([k, f]) => (
                      <tr key={k}>
                        <td>{k}</td>
                        <td className="muted">{String(f.sample)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <h4>Event entity classes</h4>
                <p className="small muted">{replays.discovery.eventClasses.join(', ') || 'none'}</p>
              </div>
            </div>
          </details>
        </section>
      </div>
      <p className="muted small">Heroes in the sample: {Object.keys(replays.heroKillers).map(name).join(', ')}.</p>
      {modal}
      {souvenirModal}
    </div>
  );
}

function RawTable({ rows }: { rows: [string, WL][] }) {
  return (
    <table className="tbl small">
      <tbody>
        {rows.map(([k, [n, w]]) => (
          <tr key={k}>
            <td>{k}</td>
            <td className="muted">{n}</td>
            <td>{f1(pct(w, n))}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

