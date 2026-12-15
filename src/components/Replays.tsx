import { useMemo, useState } from 'react';
import { fmtTime, useData } from '../data';
import type { Replays, WL3 } from '../types';
import { ItemIcon, SouvenirName, useHeroName, useItemModal, useSouvenirModal } from './Icons';

// Data from public/data/replays.json, built by scripts/replays (replays parsed with clarity).

const pct = (w: number, n: number) => (n ? (100 * w) / n : 0);
const f1 = (x: number) => x.toFixed(1);
const title = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());
const label = (k: string) => title(k.replace(/^(npc_dota_|modifier_|item_)/, '').replace(/^(dark_carnival_|dc_)/, '').replace(/_/g, ' '));

/** "hoodwink_bushwack_AbilityCooldown_AbilityManaCost" -> "Bushwack Cooldown Mana Cost" (hero name dropped on its own page) */
export function augmentLabel(k: string, heroKey?: string) {
  const s = heroKey && k.startsWith(heroKey + '_') ? k.slice(heroKey.length + 1) : k;
  return title(s.replace(/Ability/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_+/g, ' ').trim());
}

function Delta({ v }: { v: number }) {
  return (
    <span className={v > 0 ? 'pos' : v < 0 ? 'neg' : ''}>
      {v > 0 ? '+' : ''}
      {f1(v)}
    </span>
  );
}

/** Every hero death, drawn where it happened. */
export function DeathMap({ data, heroKey }: { data: Replays; heroKey?: string }) {
  const [killer, setKiller] = useState(-1);
  const [round, setRound] = useState(-1);
  const pts = useMemo(
    () => data.deaths.filter((d) => (!heroKey || d[2] === heroKey) && (killer < 0 || d[3] === killer) && (round < 0 || d[6] === round)),
    [data, heroKey, killer, round],
  );
  const all = data.deaths;
  if (!all.length) return <p className="muted">No deaths recorded yet.</p>;
  // Fixed bounds from every death, so maps for different heroes and filters line up.
  const xs = all.map((d) => d[0]);
  const ys = all.map((d) => d[1]);
  const pad = 400;
  const x0 = Math.min(...xs) - pad;
  const x1 = Math.max(...xs) + pad;
  const y0 = Math.min(...ys) - pad;
  const y1 = Math.max(...ys) + pad;
  const counts = heroKey ? (data.heroKillers[heroKey] ?? {}) : data.killers;
  const top = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([k]) => data.killerNames.indexOf(k))
    .filter((i) => i >= 0);
  const rounds = [...new Set(all.map((d) => d[6]))].sort((a, b) => a - b);
  const r = (x1 - x0) / 170;
  return (
    <div>
      <div className="filters">
        <select value={round} onChange={(e) => setRound(+e.target.value)}>
          <option value={-1}>All rounds</option>
          {rounds.map((x) => (
            <option key={x} value={x}>
              Round {x}
            </option>
          ))}
        </select>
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
            <title>{`${d[2]} · ${label(data.killerNames[d[3]])} · round ${d[6]} · ${fmtTime(d[4])}`}</title>
          </circle>
        ))}
      </svg>
      <p className="muted small">
        {pts.length} deaths. Blue: the run was still won; red: the run was lost. Each arena of the event is a separate part of the map, so
        each cluster is one arena.
      </p>
    </div>
  );
}

function SouvenirTable({ rows, base, open }: { rows: [string, WL3][]; base: number; open: (k: string) => void }) {
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Souvenir</th>
          <th>Hero-runs</th>
          <th>Avg level</th>
          <th>Win rate</th>
          <th>vs average</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([k, [n, w, lv]]) => (
          <tr key={k}>
            <td>
              <SouvenirName k={k} videoName={label(k)} onOpen={open} compact />
            </td>
            <td className="muted">{n}</td>
            <td className="muted">{f1(lv / n)}</td>
            <td>{f1(pct(w, n))}%</td>
            <td>
              <Delta v={pct(w, n) - base} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AugmentTable({ rows, base, heroKey }: { rows: [string, WL3][]; base: number; heroKey?: string }) {
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Augment</th>
          <th>Hero-runs</th>
          <th>Avg tier</th>
          <th>Win rate</th>
          <th>vs average</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([k, [n, w, t]]) => (
          <tr key={k}>
            <td title={k}>{augmentLabel(k, heroKey)}</td>
            <td className="muted">{n}</td>
            <td className="muted">{f1(t / n)}</td>
            <td>{f1(pct(w, n))}%</td>
            <td>
              <Delta v={pct(w, n) - base} />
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
  const sv = Object.entries(replays.heroSouvenirs[heroKey] ?? {}).sort((a, b) => b[1][0] - a[1][0]);
  const aug = Object.entries(replays.heroAugments[heroKey] ?? {}).sort((a, b) => b[1][0] - a[1][0]);
  const base = pct(replays.meta.wins, replays.meta.runs);
  if (!sv.length && !aug.length && !replays.heroKillers[heroKey]) return null;
  return (
    <div className="grid2">
      <section className="card span2">
        <h3>From parsed replays</h3>
        <p className="muted small">
          {replays.meta.runs} replays parsed in total ({replays.meta.first} to {replays.meta.last}). With samples this small, single-run
          souvenirs and augments are just what one player picked; look at the most common ones. Win rates compare with the {f1(base)}% of all
          parsed runs.
        </p>
      </section>
      <section className="card">
        <h3>Souvenirs held at the end</h3>
        {sv.length ? <SouvenirTable rows={sv.slice(0, 15)} base={base} open={openSouvenir} /> : <p className="muted">None yet.</p>}
      </section>
      <section className="card">
        <h3>Augments at the end</h3>
        {aug.length ? <AugmentTable rows={aug.slice(0, 15)} base={base} heroKey={heroKey} /> : <p className="muted">None yet.</p>}
        {aug.length > 0 && <p className="muted small">Tier is the augment's level.</p>}
      </section>
      <section className="card span2">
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
        <p className="notice">No parsed replays yet. Run the local collector (see the README).</p>
      </div>
    );
  const m = replays.meta;
  const base = pct(m.wins, m.runs);
  const diffs = Object.keys(replays.difficulty).sort();
  const sv = Object.entries(replays.souvenirs)
    .filter(([, [n]]) => n >= 3)
    .sort((a, b) => b[1][0] - a[1][0]);
  const aug = Object.entries(replays.augments)
    .filter(([, [n]]) => n >= 3)
    .sort((a, b) => b[1][0] - a[1][0]);
  const antiques = Object.entries(replays.antiques)
    .filter(([, a]) => a.n >= 2)
    .map(([k, a]) => ({ k, n: a.n, t: a.sum / a.n, wr: pct(a.w, a.n) }))
    .sort((a, b) => a.t - b.t);
  const killers = Object.entries(replays.killers).sort((a, b) => b[1] - a[1]).slice(0, 15);
  const killTotal = Object.values(replays.killers).reduce((a, b) => a + b, 0);
  const rounds = Array.from({ length: m.maxRound + 1 }, (_, i) => i);
  const deadliest = (r: number) =>
    Object.entries(replays.roundKillers[r] ?? {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2);
  const deathsIn = (r: number) => Object.values(replays.roundKillers[r] ?? {}).reduce((a, b) => a + b, 0);
  const lives = Object.entries(replays.lives).sort((a, b) => +a[0] - +b[0]);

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
        Random public runs. The first {m.open} were sampled from every run of 10+ minutes; the rest ({m.late}) only from runs of 35+
        minutes, which nearly always reach the final boss, so more of the sample is spent on late-game data. Each replay is downloaded from Valve and read with{' '}
        <a href="https://github.com/skadistats/clarity" target="_blank" rel="noreferrer">
          clarity
        </a>
        . Samples are small, so treat win rates here as rough.
      </p>

      <div className="grid2">
        <section className="card">
          <h3>Win rate by difficulty</h3>
          <table className="tbl">
            <thead>
              <tr>
                <th>Difficulty</th>
                <th>Rounds</th>
                <th>Runs</th>
                <th>Win rate</th>
                <th>Reached final boss</th>
                <th>Beat it</th>
              </tr>
            </thead>
            <tbody>
              {diffs.map((d) => {
                const [n, w] = replays.difficulty[d];
                const [fn, fw] = replays.finalBoss?.[d] ?? [0, 0];
                return (
                  <tr key={d}>
                    <td>{d}</td>
                    <td className="muted">{replays.lastRound?.[d] ?? '?'}</td>
                    <td className="muted">{n}</td>
                    <td>{f1(pct(w, n))}%</td>
                    <td className="muted">{fn}</td>
                    <td>{fn ? `${f1(pct(fw, fn))}%` : '-'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted small">
            Win rates here lean high: most replays are sampled from runs of 35+ minutes. “Beat it” is the share of runs that reached the
            final boss and won. The difficulty number as the game stores it. Rounds is the last round of a run: every won run on difficulty 1-3 ends after
            round 14, on 4-5 after round 15.
          </p>
        </section>

        <section className="card">
          <h3>Lives bought</h3>
          <table className="tbl">
            <thead>
              <tr>
                <th>Lives bought (team)</th>
                <th>Runs</th>
                <th>Win rate</th>
              </tr>
            </thead>
            <tbody>
              {lives.map(([k, [n, w]]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td className="muted">{n}</td>
                  <td>{f1(pct(w, n))}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card span2">
          <h3>How far runs get</h3>
          <div className="scroll-x">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Round</th>
                  <th>Starts at</th>
                  <th>Reached (all)</th>
                  {diffs.map((d) => (
                    <th key={d}>Difficulty {d}</th>
                  ))}
                  <th>Deaths</th>
                  <th>Deadliest</th>
                </tr>
              </thead>
              <tbody>
                {rounds.map((r) => {
                  const all = replays.reached.all ?? [];
                  const st = replays.roundStart[r];
                  return (
                    <tr key={r}>
                      <td>{r === 0 ? 'Start' : r}</td>
                      <td className="muted">{st ? fmtTime(st[1] / st[0]) : '0:00'}</td>
                      <td>{f1(pct(all[r] ?? 0, all[0] ?? 0))}%</td>
                      {diffs.map((d) => {
                        const a = replays.reached[d] ?? [];
                        const last = replays.lastRound?.[d];
                        if (last !== undefined && r > last) return <td key={d} className="muted">-</td>;
                        return <td key={d}>{f1(pct(a[r] ?? 0, a[0] ?? 0))}%</td>;
                      })}
                      <td className="muted">{deathsIn(r)}</td>
                      <td className="small">
                        {deadliest(r)
                          .map(([k, n]) => `${label(k)} (${n})`)
                          .join(', ')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Only the {m.open} runs sampled from all runs of 10+ minutes count here, since the rest were picked for being long. Round numbers
            are the game's own counter (0 is the starting room). Difficulties 1-3 have no round 15, so the “all” column
            drops there. The share of runs that got to each round, overall and per
            difficulty, like the video's “chance of success” charts.
          </p>
        </section>
      </div>

      <section className="card">
        <h3>Where heroes die</h3>
        <DeathMap data={replays} />
      </section>

      <div className="grid2">
        <section className="card">
          <h3>Souvenirs</h3>
          <SouvenirTable rows={sv.slice(0, 40)} base={base} open={openSouvenir} />
          <p className="muted small">Held at the end of the run, seen in at least 3 hero-runs, most common first.</p>
        </section>
        <section className="card">
          <h3>Augments</h3>
          <AugmentTable rows={aug.slice(0, 40)} base={base} />
          <p className="muted small">Held at the end of the run, seen in at least 3 hero-runs, most common first. Tier is the augment's level.</p>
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

        {antiques.length > 0 && (
          <section className="card">
            <h3>When antiques are bought</h3>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Antique</th>
                  <th>Purchases</th>
                  <th>Avg time</th>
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
              <b>Raw event data</b> <span className="muted small">(game events and state fields found in the replays, for further analysis)</span>
            </summary>
            <div className="grid2">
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
                <h4>State fields</h4>
                <table className="tbl small">
                  <tbody>
                    {Object.entries(replays.discovery.rulesFields).map(([k, f]) => (
                      <tr key={k}>
                        <td>{k}</td>
                        <td className="muted">{f.changes} changes</td>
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
      <p className="muted small">Heroes in the sample: {[...new Set([...Object.keys(replays.heroKillers), ...Object.keys(replays.heroSouvenirs)])].map(name).sort().join(', ')}.</p>
      {modal}
      {souvenirModal}
    </div>
  );
}
