import { useState } from 'react';
import { asset, fmtTime, num, tone, useData } from '../data';
import type { Hero } from '../types';
import { AbilityIcon, HeroIcon, ItemIcon, SouvenirName, useItemModal, useSouvenirModal } from './Icons';
import { HeroAntiques, PoolView } from './GamePool';
import { RoundChart } from './RoundChart';
import { HeroLive } from './Live';

const STAT_LABELS: [string, string][] = [
  ['damage', 'Damage'],
  ['physical', '· Physical'],
  ['magical', '· Magical'],
  ['kills', 'Kills'],
  ['damageTaken', 'Damage taken'],
  ['deaths', 'Deaths'],
  ['goldEarned', 'Gold earned'],
];
const TABS = ['Overview', 'Live stats', 'Souvenirs & augments', 'Shop & items', 'Antiques', 'NPCs', 'Rounds', 'Commentary', 'Current pool'] as const;
type Tab = (typeof TABS)[number];

export function HeroPage({ hero }: { hero: Hero }) {
  const [tab, setTab] = useState<Tab>('Overview');
  const { open, modal } = useItemModal();
  const { openSouvenir, souvenirModal } = useSouvenirModal();
  const { game } = useData();
  const gh = game.heroes.find((h) => h.key === hero.key);
  return (
    <div className="hero-page">
      <header className="hero-head">
        <img src={asset(`icons/heroes/${hero.key}.png`)} alt="" className="portrait" />
        <div className="grow">
          <h1>{hero.name}</h1>
          <div className="muted">
            Midway of Madness cheat sheet · TheWonderCow, 19 December{hero.runs ? ` · ${hero.runs.toLocaleString()} runs after the December 9 patch` : ''}
          </div>
        </div>
        <div className="kpi">
          <b>{hero.winRate}%</b>
          <span>win rate</span>
        </div>
        <div className="kpi">
          <b>{hero.games}</b>
          <span>games</span>
        </div>
        <div className="kpi">
          <b className={tone(hero.sinceLaunch)}>{hero.sinceLaunch}</b>
          <span>since Dec 10</span>
        </div>
        {hero.previous && (
          <div className="kpi" title={`First video (7 December): ${hero.previous.winRate}% over ${hero.previous.games} games`}>
            <b className="muted">{hero.previous.winRate}%</b>
            <span>first video</span>
          </div>
        )}
      </header>
      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t} className={t === tab ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'Current pool' ? `Current pool (${game.meta.patch})` : t}
          </button>
        ))}
      </nav>
      {tab === 'Overview' && <Overview hero={hero} open={open} openSouvenir={openSouvenir} />}
      {tab === 'Live stats' && <HeroLive heroKey={hero.key} videoWr={hero.winRate} />}
      {tab === 'Souvenirs & augments' && <Souvenirs hero={hero} open={open} openSouvenir={openSouvenir} />}
      {tab === 'Shop & items' && <Shop hero={hero} open={open} />}
      {tab === 'Antiques' && <HeroAntiques heroKey={hero.key} open={open} />}
      {tab === 'Current pool' && gh && <PoolView gh={gh} />}
      {tab === 'NPCs' && <Npcs hero={hero} />}
      {tab === 'Rounds' && <Rounds hero={hero} />}
      {tab === 'Commentary' && <Commentary hero={hero} />}
      {modal}
      {souvenirModal}
    </div>
  );
}

type P = { hero: Hero; open: (k: string) => void; openSouvenir?: (k: string) => void };

function Overview({ hero, open, openSouvenir }: P) {
  const { items } = useData();
  const top = hero.souvenirs.slice(0, 3);
  const best = hero.shop.itemValue
    .filter((r) => num(r.ownBy31) !== null)
    .sort((a, b) => num(b.ownBy31)! - num(a.ownBy31)!)
    .slice(0, 5);
  return (
    <div className="grid2">
      <section className="card span2">
        <h3>Chance of success by round</h3>
        <RoundChart rounds={hero.rounds} />
      </section>
      <section className="card">
        <h3>Best starting souvenirs</h3>
        {top.map((s) => (
          <div key={s.rank} className="line">
            <span className="rank">{s.rank}</span>
            <span className="grow">
              <SouvenirName k={s.key} videoName={s.name} onOpen={openSouvenir} compact /> <span className="muted small">{s.runs} runs</span>
            </span>
            <span className="row">
              {s.coreItems.map((c, i) => (
                <ItemIcon key={i} k={c} size={34} onClick={open} />
              ))}
            </span>
            <span className="wr">{s.winRate}</span>
          </div>
        ))}
      </section>
      <section className="card">
        <h3>Best items to own by 3-1</h3>
        {best.map((r, i) => (
          <div key={i} className="line">
            <ItemIcon k={r.item} size={34} onClick={open} />
            <span className="grow">{items[r.item]?.name ?? r.item}</span>
            <span className={tone(r.ownBy31)}>{r.ownBy31}</span>
            <span className="muted small" title="buying it the first time the shop offers it">
              first offer <span className={tone(r.firstOffer)}>{r.firstOffer ?? '–'}</span>
            </span>
          </div>
        ))}
        <p className="muted small">Points of win rate against similar players in similar games.</p>
      </section>
      <section className="card">
        <h3>Skill build</h3>
        <BuildRow b={hero.shop.skillBuild} />
      </section>
      <section className="card">
        <h3>Allies</h3>
        <Allies hero={hero} />
      </section>
    </div>
  );
}

function Allies({ hero }: { hero: Hero }) {
  return (
    <div className="allies">
      <div>
        <div className="label pos">Best allies</div>
        <div className="row">
          {hero.bestAllies.map((a, i) => (
            <a key={i} href={`#/hero/${a.hero}`} className="ally">
              <HeroIcon k={a.hero} size={72} />
              <span className="pos">{a.delta}</span>
            </a>
          ))}
        </div>
      </div>
      <div>
        <div className="label neg">Worst allies</div>
        <div className="row">
          {hero.worstAllies.map((a, i) => (
            <a key={i} href={`#/hero/${a.hero}`} className="ally">
              <HeroIcon k={a.hero} size={72} />
              <span className="neg">{a.delta}</span>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

function BuildRow({ b }: { b: Hero['shop']['skillBuild'] }) {
  if (!b) return <div className="muted">No data</div>;
  return (
    <div>
      <div className="muted small">{b.info}</div>
      <div className="build">
        {b.levels.map((k, i) => (
          <div key={i} className="lvl">
            <span className="small muted">{i + 1}</span>
            <AbilityIcon k={k} size={28} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Souvenirs({ hero, open, openSouvenir }: P) {
  return (
    <div className="grid2">
      <section className="card span2">
        <h3>Starting souvenirs</h3>
        <table className="tbl">
          <thead>
            <tr>
              <th>#</th>
              <th>Souvenir</th>
              <th>Runs</th>
              <th>Win rate</th>
              <th>vs hero avg</th>
              <th>Harlequin+</th>
              <th>Core items</th>
              <th>Augment to chase</th>
            </tr>
          </thead>
          <tbody>
            {hero.souvenirs.map((s) => (
              <tr key={s.rank}>
                <td className="rank">{s.rank}</td>
                <td>
                  <SouvenirName k={s.key} videoName={s.name} onOpen={openSouvenir} />
                </td>
                <td className="muted">{s.runs}</td>
                <td className={num(s.winRate)! >= hero.winRate ? 'wr' : 'neg'}>
                  {s.winRate}
                  {s.lowSample && <sup title="fewer than 30 runs">*</sup>}
                </td>
                <td className={tone(s.delta)}>{s.delta}</td>
                <td>
                  {s.harlequin ?? '–'} <span className={`small ${tone(s.harlequinDelta ?? '')}`}>{s.harlequinDelta}</span>
                </td>
                <td>
                  <span className="row">
                    {s.coreItems.map((c, i) => (
                      <ItemIcon key={i} k={c} size={38} onClick={open} />
                    ))}
                  </span>
                </td>
                <td>{s.augment}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">
          Win-rate gaps are in points against all of this hero's runs. Harlequin+ = Harlequin and every harder difficulty. Click a souvenir
          for its effect.
        </p>
      </section>
      <section className="card">
        <h3>Top souvenir pairs</h3>
        <table className="tbl">
          <thead>
            <tr>
              <th>Pair</th>
              <th>Win rate</th>
              <th>Harlequin+</th>
              <th>Peak damage</th>
              <th>Median damage</th>
            </tr>
          </thead>
          <tbody>
            {hero.pairs.map((p, i) => (
              <tr key={i}>
                <td>
                  <SouvenirName k={p.keys[0]} videoName={p.souvenirs[0]} onOpen={openSouvenir} /> +{' '}
                  <SouvenirName k={p.keys[1]} videoName={p.souvenirs[1]} onOpen={openSouvenir} />
                </td>
                <td className={num(p.winRate)! >= hero.winRate ? 'wr' : 'neg'}>
                  {p.winRate}
                  {p.lowSample && <sup>*</sup>}
                </td>
                <td>{p.harlequin ?? '–'}</td>
                <td>{p.peakDamage}</td>
                <td className="muted">{p.medianDamage}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">
          Two souvenirs held in the same run. Peak damage = most damage in one won run with that pair; median damage = over all its runs.
        </p>
      </section>
      <section className="card">
        <h3>Top augments</h3>
        <table className="tbl">
          <thead>
            <tr>
              <th>Augment</th>
              <th>On</th>
              <th>Win rate</th>
              <th>Harlequin+</th>
              <th>Picked</th>
            </tr>
          </thead>
          <tbody>
            {hero.augments.map((a, i) => (
              <tr key={i}>
                <td>
                  <b>{a.augment}</b>
                </td>
                <td className="muted">{a.ability}</td>
                <td className="wr">
                  {a.winRate}
                  {a.lowSample && <sup>*</sup>}
                </td>
                <td>{a.harlequin ?? '–'}</td>
                <td>{a.picked}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card span2">
        <Allies hero={hero} />
      </section>
    </div>
  );
}

function Shop({ hero, open }: P) {
  const { items } = useData();
  return (
    <div className="grid2">
      <section className="card">
        <h3>First round in the shop</h3>
        <p className="muted small">When each item can first appear in this hero's shop.</p>
        {hero.shop.firstShop.map((sec) => (
          <div key={sec.label} className="shop-sec">
            <div className="label">{sec.label}</div>
            <div className="row wrap">
              {sec.items.map((it, i) => (
                <span key={i} className="shop-item">
                  {it.when && <span className="when">{it.when}</span>}
                  <ItemIcon k={it.item} size={40} onClick={open} />
                </span>
              ))}
            </div>
          </div>
        ))}
      </section>
      <section className="card">
        <h3>Skill build</h3>
        <BuildRow b={hero.shop.skillBuild} />
        <h3>Secondary build</h3>
        <BuildRow b={hero.shop.secondaryBuild} />
      </section>
      <section className="card span2">
        <h3>Item value</h3>
        <table className="tbl">
          <thead>
            <tr>
              <th>Item</th>
              <th title="Buying it the first time the shop offers it">Buy at first offer</th>
              <th title="Owning it before round 3-1 starts">Own by 3-1</th>
            </tr>
          </thead>
          <tbody>
            {hero.shop.itemValue.map((r, i) => (
              <tr key={i}>
                <td>
                  <span className="row">
                    <ItemIcon k={r.item} size={36} onClick={open} />
                    <span>{items[r.item]?.name ?? r.item}</span>
                  </span>
                </td>
                <td className={tone(r.firstOffer)}>{r.firstOffer ?? '–'}</td>
                <td className={tone(r.ownBy31)}>{r.ownBy31 ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">
          Points of win rate, compared with players in the same situation (gold, round and how the run was going). A negative first-offer
          number means don't rush it; a negative own-by-3-1 number means don't buy it at all. Pinning is left out: the video found it is almost
          always bad.
        </p>
      </section>
    </div>
  );
}

function Npcs({ hero }: { hero: Hero }) {
  return (
    <section className="card">
      <h3>NPC strategy</h3>
      <p className="muted small">Choices ranked by comparing players who took different choices in the same round.</p>
      <div className="npc-grid">
        {hero.shop.npcs.map((n) => (
          <div key={n.name} className="npc">
            <b>{n.name}</b>
            {n.options.map((o, i) => (
              <div key={i} className="line small">
                <span className="grow">{o.choice}</span>
                <span className={`verdict ${o.verdict.toLowerCase().replace(' ', '-')}`}>{o.verdict}</span>
                {o.value !== null && <span className={tone(String(o.value))}>{o.value > 0 ? '+' : ''}{o.value}</span>}
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

function Rounds({ hero }: { hero: Hero }) {
  return (
    <section className="card">
      <h3>Per-round stats</h3>
      <RoundChart rounds={hero.rounds} />
      <div className="scroll-x">
        <table className="tbl rounds">
          <thead>
            <tr>
              <th />
              {hero.rounds.map((r) => (
                <th key={r.round} className={/Boss|Finale|Encore|Aghanim/.test(r.round) ? 'boss' : ''}>
                  {r.round}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {STAT_LABELS.map(([k, label]) => (
              <tr key={k}>
                <th>{label}</th>
                {hero.rounds.map((r) => (
                  <td key={r.round}>
                    <div>{r.stats[k]?.avg}</div>
                    <div className="muted small">{r.stats[k]?.iqr.join('–')}</div>
                    {r.stats[k]?.hq && <div className="small hq">{r.stats[k]!.hq!.join(' · ')}</div>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Big number is the average per run; grey numbers are the middle half of runs (25th to 75th percentile); red numbers are the median and
        average in Harlequin and harder runs. Encore is the second phase of the final fight; Aghanim sometimes replaces the Puppet King at high
        Insanity.
      </p>
    </section>
  );
}

function Commentary({ hero }: { hero: Hero }) {
  const { guide } = useData();
  if (!hero.commentary.length) return <section className="card muted">The video's narration does not mention {hero.name} directly.</section>;
  return (
    <section className="card">
      <h3>What the first video says about {hero.name}</h3>
      {hero.commentary.map((c, i) => (
        <blockquote key={i}>
          <a href={`https://www.youtube.com/watch?v=${guide.video.id}&t=${c.t}s`} target="_blank" rel="noreferrer" className="ts">
            {fmtTime(c.t)}
          </a>{' '}
          {c.text}
        </blockquote>
      ))}
    </section>
  );
}
