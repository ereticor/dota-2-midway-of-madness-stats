import { useData } from '../data';
import { HeroIcon, ItemIcon, SouvenirName, useHeroName } from './Icons';
import { teammates } from './Live';
import { augmentLabel } from './Replays';

// Overview for heroes the video does not cover, built from our own data: parsed replays
// (souvenirs, augments, items held at the end) and OpenDota live stats (items, teammates).

const pct = (w: number, n: number) => (n ? (100 * w) / n : 0);
const f1 = (x: number) => x.toFixed(1);
/** Win rate pulled toward the base by k imaginary average runs, so one lucky run does not top the list. */
const shrunk = (w: number, n: number, base: number, k = 5) => (w + (k * base) / 100) / (n + k) * 100;

function Delta({ v }: { v: number }) {
  return (
    <span className={v > 0 ? 'pos' : v < 0 ? 'neg' : ''}>
      {v > 0 ? '+' : ''}
      {f1(v)}
    </span>
  );
}

type P = { heroKey: string; open: (k: string) => void; openSouvenir: (k: string) => void };

export function HeroDataOverview({ heroKey, open, openSouvenir }: P) {
  const { live, replays, items } = useData();
  const name = useHeroName();

  // Souvenirs from parsed replays, with the items most often held with each in won runs.
  const rBase = replays?.meta.runs ? pct(replays.meta.wins, replays.meta.runs) : 50;
  const sv = Object.entries(replays?.heroSouvenirs[heroKey] ?? {})
    .map(([k, [n, w]]) => ({ k, n, w, score: shrunk(w, n, rBase) }))
    .sort((a, b) => b.score - a.score || b.n - a.n)
    .slice(0, 5);
  const core = replays?.heroCore?.[heroKey] ?? {};
  const aug = Object.entries(replays?.heroAugments[heroKey] ?? {})
    .sort((a, b) => b[1][0] - a[1][0])
    .slice(0, 6);

  // Items from the OpenDota sample: win rate when held after the late mark, against the hero's own.
  const lh = live?.heroes[heroKey];
  const ih = live?.items.heroes[heroKey];
  const heroLate = lh && lh.late ? pct(lh.lateW, lh.late) : 50;
  const minItem = ih ? Math.max(8, Math.round(ih.lateRuns * 0.04)) : 0;
  const itemRows = ih
    ? Object.entries(ih.items)
        .filter(([k, [n]]) => n >= minItem && ((items[k]?.cost ?? 0) >= 1800 || k.startsWith('dc_')))
        .map(([k, [n, w]]) => ({ k, n, wr: pct(w, n), d: shrunk(w, n, heroLate, 10) - heroLate }))
    : [];
  const bestItems = [...itemRows].sort((a, b) => b.d - a.d).slice(0, 6);
  const popular = [...itemRows].sort((a, b) => b.n - a.n).slice(0, 6);

  const heroWr = lh && lh.n ? pct(lh.w, lh.n) : 0;
  const mates = live ? teammates(live, heroKey).filter((m) => m.n >= 300) : [];
  const best = [...mates].sort((a, b) => b.wr - a.wr).slice(0, 3);
  const worst = [...mates].sort((a, b) => a.wr - b.wr).slice(0, 3);

  return (
    <div className="grid2">
      <section className="card span2">
        <p className="muted small">
          The video does not cover this hero, so this page is built from our own data: {replays?.meta.runs ?? 0} parsed replays (souvenirs,
          augments, core items) and {ih?.runs ?? 0} public runs sampled from OpenDota (items, allies). Rankings pull small samples toward the
          average, so a hero seen in only a few replays will show common picks rather than proven ones. The numbers fill in as more replays are
          parsed.
        </p>
      </section>
      <section className="card">
        <h3>Best souvenirs</h3>
        {sv.length ? (
          sv.map((s, i) => (
            <div key={s.k} className="line">
              <span className="rank">{i + 1}</span>
              <span className="grow">
                <SouvenirName k={s.k} onOpen={openSouvenir} compact /> <span className="muted small">{s.n} runs</span>
              </span>
              <span className="row">
                {(core[s.k] ?? []).map((c) => (
                  <ItemIcon key={c} k={c} size={34} onClick={open} />
                ))}
              </span>
              <span className="wr">{Math.round(pct(s.w, s.n))}%</span>
            </div>
          ))
        ) : (
          <p className="muted">No parsed replays with this hero yet.</p>
        )}
        {sv.length > 0 && (
          <p className="muted small">
            Souvenirs held at the end of parsed runs. Icons: items most often held with the souvenir in won runs.
          </p>
        )}
      </section>
      <section className="card">
        <h3>Best items</h3>
        {bestItems.length ? (
          bestItems.map((r) => (
            <div key={r.k} className="line">
              <ItemIcon k={r.k} size={34} onClick={open} />
              <span className="grow">
                {items[r.k]?.name ?? r.k} <span className="muted small">{r.n} runs</span>
              </span>
              <span className="wr">{Math.round(r.wr)}%</span>
              <span className="small">
                <Delta v={r.d} />
              </span>
            </div>
          ))
        ) : (
          <p className="muted">Not enough sampled runs with this hero yet.</p>
        )}
        {bestItems.length > 0 && (
          <p className="muted small">
            Finished items held in runs that lasted past the late mark, against this hero's {Math.round(heroLate)}% win rate there.
          </p>
        )}
      </section>
      <section className="card">
        <h3>Most bought</h3>
        {popular.length ? (
          <div className="row wrap">
            {popular.map((r) => (
              <span key={r.k} title={`${items[r.k]?.name ?? r.k}: ${r.n} runs, ${Math.round(r.wr)}% win rate`}>
                <ItemIcon k={r.k} size={40} onClick={open} />
              </span>
            ))}
          </div>
        ) : (
          <p className="muted">No sample yet.</p>
        )}
      </section>
      <section className="card">
        <h3>Allies</h3>
        {mates.length ? (
          <div className="allies">
            <div>
              <div className="label pos">Best allies</div>
              <div className="row">
                {best.map((m) => (
                  <a key={m.hero} href={`#/hero/${m.hero}`} className="ally" title={`${name(m.hero)}: ${m.n.toLocaleString()} runs`}>
                    <HeroIcon k={m.hero} size={72} />
                    <Delta v={m.wr - heroWr} />
                  </a>
                ))}
              </div>
            </div>
            <div>
              <div className="label neg">Worst allies</div>
              <div className="row">
                {worst.map((m) => (
                  <a key={m.hero} href={`#/hero/${m.hero}`} className="ally" title={`${name(m.hero)}: ${m.n.toLocaleString()} runs`}>
                    <HeroIcon k={m.hero} size={72} />
                    <Delta v={m.wr - heroWr} />
                  </a>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <p className="muted">Not enough public runs yet.</p>
        )}
      </section>
      <section className="card span2">
        <h3>Common augments</h3>
        {aug.length ? (
          <table className="tbl">
            <thead>
              <tr>
                <th>Augment</th>
                <th>Hero-runs</th>
                <th>Win rate</th>
              </tr>
            </thead>
            <tbody>
              {aug.map(([k, [n, w]]) => (
                <tr key={k}>
                  <td title={k}>{augmentLabel(k, heroKey)}</td>
                  <td className="muted">{n}</td>
                  <td>{f1(pct(w, n))}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">No parsed replays with this hero yet.</p>
        )}
      </section>
    </div>
  );
}
