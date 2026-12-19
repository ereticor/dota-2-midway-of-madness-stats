import { useState } from 'react';
import { asset, useData } from '../data';

// The blessing (upgrade point) build from TheWonderCow's 19 December video, 23:31 to 26:55.
const TRACKS = ['Power', 'Resources', 'Attack', 'Spells', 'Survival', 'Shop', 'Discounts', 'Fortune'] as const;
type Track = (typeof TRACKS)[number];

const STEPS: { track: Track; from: number; to: number; text: string }[] = [
  { track: 'Power', from: 1, to: 3, text: 'First 3 points into Power for raw stats: about +1% win rate over peers.' },
  {
    track: 'Shop',
    from: 1,
    to: 4,
    text: 'Up to 9 points: Shop to 4 for the extra limited-time offer slot. The 50 gold and cheaper rerolls on the way do little; the slot is the point (early shards, scepters, twice the souvenir chances). Another +1% or so.',
  },
  { track: 'Power', from: 4, to: 7, text: 'Power to 7: +6 primary attribute, +3 to the others and an upgraded starting augment. About +4% over other builds by now.' },
  { track: 'Resources', from: 1, to: 2, text: 'Resources to 2: a little HP and mana.' },
  { track: 'Fortune', from: 1, to: 4, text: 'The next 12 points: Fortune and Spells, both to 4. Together about +0.5%. That covers the first ~24 points that matter.' },
  { track: 'Spells', from: 1, to: 4, text: '' },
  { track: 'Attack', from: 1, to: 8, text: 'With many more points: Attack to 8 for early lifesteal and sustain. Gains here are marginal; about +5% in total at 50 points.' },
];
const AVOID: { track: Track; from: number; to: number }[] = [
  { track: 'Survival', from: 1, to: 4 },
  { track: 'Shop', from: 5, to: 8 },
  { track: 'Fortune', from: 5, to: 8 },
];

function cellOf(track: Track, tier: number) {
  const i = STEPS.findIndex((s) => s.track === track && tier >= s.from && tier <= s.to);
  if (i >= 0) return { step: i === 5 ? 5 : i + 1 - (i > 5 ? 1 : 0) };
  if (AVOID.some((a) => a.track === track && tier >= a.from && tier <= a.to)) return { avoid: true };
  return {};
}

function BlessingGrid() {
  const [hover, setHover] = useState<number | null>(null);
  const shape = (t: number) => (t <= 3 ? 'sq' : t === 4 ? 'tri' : t <= 7 ? 'circ' : 'dia');
  return (
    <div className="bless">
      <table>
        <thead>
          <tr>
            <th />
            {[1, 2, 3, 4, 5, 6, 7, 8].map((t) => (
              <th key={t}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {TRACKS.map((tr) => (
            <tr key={tr}>
              <th>{tr}</th>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((t) => {
                const c = cellOf(tr, t);
                const cls = ['cell', shape(t), c.step ? 'buy' : '', c.avoid ? 'avoid' : '', c.step && hover === c.step ? 'hot' : ''].join(' ');
                return (
                  <td key={t}>
                    <span className={cls} onMouseEnter={() => c.step && setHover(c.step)} onMouseLeave={() => setHover(null)}>
                      {c.step ?? (c.avoid ? '×' : '')}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <ol className="steps">
        {STEPS.filter((s) => s.text).map((s, i) => (
          <li key={i} className={hover === i + 1 ? 'hot' : ''} onMouseEnter={() => setHover(i + 1)} onMouseLeave={() => setHover(null)}>
            <b>
              {s.track} {s.from}–{s.to}
              {s.track === 'Fortune' ? ', Spells 1–4' : ''}
            </b>{' '}
            {s.text}
          </li>
        ))}
        <li className="avoid-line">
          <b>Never:</b> Survival 1–4 and Fortune 5–8 are the worst cells in the tree. Shop 5+ is never positive (at best break even with lots of
          points). Resources to 8 for the extra life comes out neutral.
        </li>
      </ol>
    </div>
  );
}

function Frame({ t, caption }: { t: number; caption: string }) {
  const { guide2 } = useData();
  return (
    <figure className="frame">
      <img src={asset(`guide2/key_${t}.jpg`)} alt={caption} loading="lazy" />
      <figcaption className="muted small">
        {caption} ·{' '}
        <a href={`https://www.youtube.com/watch?v=${guide2.video.id}&t=${t}s`} target="_blank" rel="noreferrer">
          {Math.floor(t / 60)}:{String(t % 60).padStart(2, '0')} in the video
        </a>
      </figcaption>
    </figure>
  );
}

export function StrategyPage() {
  const { guide2 } = useData();
  const v = guide2.video;
  return (
    <div className="strategy">
      <h1>Strategy from 197,473 parsed player games</h1>
      <p className="muted">
        Findings from TheWonderCow's{' '}
        <a href={v.url} target="_blank" rel="noreferrer">
          “{v.title}”
        </a>{' '}
        (19 December), summarised. Numbers are his. For the narration and every chart, see the <a href="#/guide2">chapters</a>.
      </p>

      <section className="card">
        <h2>Blessing points: the build</h2>
        <p>
          The usual habit is wrong: about 21% of runs max Fortune, and Fortune 1 is the most bought cell below 50 points. Players who take
          Fortune 8 win about 3% fewer runs than peers with the same points. Spending the first ~24 points well is worth about 4 points of win
          rate. The order holds for every hero and team, at Harlequin and above.
        </p>
        <BlessingGrid />
        <Frame t={1615} caption="The full build up to 50 points, Harlequin and above" />
      </section>

      <section className="card">
        <h2>What Fortune and luck really do</h2>
        <ul>
          <li>Fortune adds hidden luck: +4 per tier, +8 for the later (double-cost) tiers.</li>
          <li>
            Each luck point raises the uncommon and rare chances by 1% of their base (relative, not absolute). Luck does <b>not</b> change the
            legendary chance.
          </li>
          <li>
            Legendary odds instead climb 2 points each time you see a non-legendary augment. Fortune 8 (and Shop 8) show more augments, so
            about one more legendary per run than Fortune 4. Fortune 4 then Shop 8 is the better route if legendaries are all you want.
          </li>
          <li>
            Fortune 4's tooltip says it doubles legendaries. Over 279,532 shop stages from 32,095 runs: item augments go from 3.3% legendary
            to 4.1%; other augments from 3% to 4.4%.
          </li>
          <li>Fortune 5–8 costs 12 points and does almost nothing. The same points take two other tracks to tier 4.</li>
        </ul>
      </section>

      <section className="card">
        <h2>Eldritch augments</h2>
        <ul>
          <li>An Eldritch modifier on an otherwise positive augment has no measurable effect on that augment's win rate.</li>
          <li>Fully Eldritch items cost under 1% each (stats, spell amp, move speed, max HP and item cost penalties stand out).</li>
          <li>You can usually buy the remaining components without the Eldritch augment within two or three shops or rerolls.</li>
          <li>Fortune 4 only cuts full-Eldritch buys from 0.18 to 0.15 per round.</li>
        </ul>
      </section>

      <section className="card">
        <h2>What each difficulty changes</h2>
        <ul>
          <li>
            Normal enemies: HP climbs fast up to Puppet King, then +3% of the base per Insanity level (linear). Damage +6% per level, then +2%
            per Insanity level.
          </li>
          <li>
            Bosses: since the 17 December patch, about +6% base HP per level (was 10%): roughly +1,000 to +3,500 HP per Insanity level,
            depending on the boss.
          </li>
          <li>
            Eldritch enemies: the "twice as many" at Puppet King is against Clown; it is about +15% over Harlequin, then +1–2 per Insanity
            level. You never have to fight them.
          </li>
          <li>
            Eldritch shop augments start at Jester and their rate does not change after. Harlequin (bosses get Eldritch modifiers) is the
            last tier that really changes the game, which is why the sheets group Harlequin and above.
          </li>
          <li>
            Win rates: Jester 35.6%, Harlequin 21.7%, Puppet King 25.6%, Insanity 20.1%, because better players play higher. The same team
            with the same draft, rank and blessing points wins about 28 points less often on Insanity than on Harlequin. Harlequin teams
            would gain about 2 points by drafting the stronger heroes the way higher lobbies do.
          </li>
          <li>
            Experience matters more than points: doubling games played is worth about +2.2 points (+2.9 at Harlequin and above), against
            +1.6 for 10 more upgrade points.
          </li>
        </ul>
      </section>

      <section className="card">
        <h2>Rerolls</h2>
        <p>
          The base price is now 50 in act 1 and 75 more in each later act (it was 75 for the whole run). Early rerolls are a bit cheaper, but
          they still raise later prices, and early gold is better spent on surviving (a lost life costs at least 500 gold at high
          difficulty). Avoid rerolling; if you fish for an item or augment, do it in the third act of a stage, just before the boss. Players
          have learned: stage 1 rerolls are down to about a third.
        </p>
      </section>

      <section className="card">
        <h2>When a death is worth it</h2>
        <div className="row wrap top">
          <div className="grow">
            <h3>Harlequin and Puppet King</h3>
            <ul>
              <li>1 team death: one Eldritch enemy, 2 to 3 stars on a level, or the stage 1 boss.</li>
              <li>Break even: an average NPC mission.</li>
              <li>2 team deaths: the stage 2 boss.</li>
              <li>Never: 1 to 2 stars. If 3 stars is out of reach, kite and leave when the level ends.</li>
            </ul>
            <h3>Insanity</h3>
            <ul>
              <li>Break even: one Eldritch enemy.</li>
              <li>1 death: the stage 2 boss, or 3 stars on a level.</li>
              <li>Anything else is a net loss.</li>
            </ul>
          </div>
          <Frame t={1826} caption="Team deaths each objective is worth" />
        </div>
      </section>

      <section className="card">
        <h2>Spare lives and the Encore</h2>
        <p>
          At Harlequin and above, a team that goes into the stage 1 and stage 2 bosses with at least 3 spare lives between them survives
          about 85% of the time; whoever still has lives should run if the others die. Going into the Encore (the second phase of the final
          fight) with fewer than 5 spare lives loses 90% or more. Play stage 1 carefully and save lives for the end. This is also why maxing
          Resources for the extra life doesn't pay: at difficulties where it would matter, good players rarely risk dying.
        </p>
        <Frame t={1923} caption="Boss fight survival by team spare lives" />
      </section>

      <section className="card">
        <h2>His tools</h2>
        <p>
          The video shows a free antique tracker and souvenir tracker, and member tools: the full hero cheat sheets, a Blessing Planner that
          gives the best build for any number of points, and “Playing now”, which suggests heroes and items for your achievements. They are
          linked from his{' '}
          <a href="https://www.patreon.com/TheWonderCow/posts/new-video-and-of-178681931" target="_blank" rel="noreferrer">
            Patreon blog post
          </a>
          . This site does not copy them.
        </p>
      </section>
    </div>
  );
}
