import { useMemo, useState } from 'react';
import { asset, fmtTime, num, useData } from '../data';
import { HeroIcon, ItemIcon, ItemModal, Recipe, useItemModal } from './Icons';

export function AntiquesPage() {
  const { antiques, items, game } = useData();
  const { open, modal } = useItemModal();
  const [hero, setHero] = useState('');
  const [kind, setKind] = useState<'final' | 'parts' | 'all'>('final');
  const list = antiques
    .filter((a) => (kind === 'all' ? true : kind === 'final' ? a.kind === 'final' : a.kind !== 'final'))
    .filter((a) => !hero || a.heroes.includes(hero));
  return (
    <div>
      <h1>Antiques</h1>
      <p className="muted">
        Every antique in patch {game.meta.patch}: every recipe, cost, and the heroes whose shop can offer it. Marked against the video's
        antique sheet: <span className="tag new">New</span> antiques were added after the video, and heroes outlined in green or red were
        added to or removed from the pool. Building any 22 counts for the achievement.
      </p>
      <div className="row wrap filters">
        {(['final', 'parts', 'all'] as const).map((k) => (
          <button key={k} className={kind === k ? 'chip active' : 'chip'} onClick={() => setKind(k)}>
            {k === 'final' ? 'Finished antiques' : k === 'parts' ? 'Antique components' : 'All'}
          </button>
        ))}
      </div>
      <div className="row wrap filters">
        <button className={hero === '' ? 'chip active' : 'chip'} onClick={() => setHero('')}>
          All heroes
        </button>
        {[...game.heroes]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((h) => (
            <button key={h.key} className={hero === h.key ? 'chip active' : 'chip'} onClick={() => setHero(h.key)}>
              {h.name}
            </button>
          ))}
      </div>
      <table className="tbl antiques">
        <thead>
          <tr>
            <th>Antique</th>
            <th>Recipe</th>
            <th>Heroes</th>
          </tr>
        </thead>
        <tbody>
          {list.map((a) => {
            const removed = (a.videoHeroes ?? []).filter((h) => !a.heroes.includes(h));
            return (
              <tr key={a.key}>
                <td>
                  <span className="row">
                    <ItemIcon k={a.key} size={48} onClick={open} />
                    <span>
                      <b>{items[a.key]?.name}</b>
                      <div className="muted small">{a.cost ? `${a.cost} gold` : ''}</div>
                      <div className="row wrap">
                        {a.newSinceVideo && <span className="tag new">New</span>}
                        {!a.achievement && <span className="tag">Not for achievement</span>}
                        {items[a.key]?.videoName && <span className="muted small">video sheet: {items[a.key].videoName}</span>}
                      </div>
                    </span>
                  </span>
                </td>
                <td>
                  {[a.components, ...a.alternatives].map((parts, i) => (
                    <div key={i} className="recipe-line">
                      {i > 0 && <span className="muted small">or </span>}
                      <Recipe parts={parts} onPick={open} />
                    </div>
                  ))}
                  <div className="muted small">
                    {a.components.map((c) => `${c.count > 1 ? c.count + '× ' : ''}${items[c.item]?.name ?? c.item}`).join(' + ')}
                    {a.scroll ? ` + recipe ${a.scroll}g` : ''}
                  </div>
                </td>
                <td>
                  <div className="row wrap">
                    {a.heroes.map((h) => {
                      const added = a.videoHeroes && !a.videoHeroes.includes(h) && game.heroes.find((g) => g.key === h)?.inVideo;
                      return (
                        <a key={h} href={`#/hero/${h}`} className={added ? 'pool-added' : ''} title={added ? 'Added since the video' : undefined}>
                          <HeroIcon k={h} size={44} />
                        </a>
                      );
                    })}
                    {removed.map((h) => (
                      <a key={h} href={`#/hero/${h}`} className="pool-removed" title="On the video's sheet, not in the current pool">
                        <HeroIcon k={h} size={44} />
                      </a>
                    ))}
                    {!a.heroes.length && <span className="muted small">Not in any hero's pool</span>}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {modal}
    </div>
  );
}

export function ItemsPage({ selected }: { selected?: string }) {
  const { items, heroes } = useData();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'video' | 'event' | 'antique'>('all');
  const [sel, setSel] = useState<string | null>(selected ?? null);
  const stats = useMemo(() => {
    const m: Record<string, { heroes: Set<string>; gaps: number[]; core: number }> = {};
    const get = (k: string) => (m[k] ??= { heroes: new Set(), gaps: [], core: 0 });
    for (const h of heroes) {
      for (const r of h.shop.itemValue) {
        get(r.item).heroes.add(h.key);
        const g = num(r.ownBy31);
        if (g !== null) get(r.item).gaps.push(g);
      }
      for (const s of h.souvenirs)
        for (const c of s.coreItems) {
          get(c).core++;
          get(c).heroes.add(h.key);
        }
      for (const sec of h.shop.firstShop) for (const it of sec.items) get(it.item).heroes.add(h.key);
    }
    return m;
  }, [heroes]);
  const keys = Object.keys(items)
    .filter((k) => items[k].inMode !== false || stats[k])
    .filter((k) => (kind === 'video' ? stats[k] : kind === 'event' ? items[k].event && !items[k].antique : kind === 'antique' ? items[k].antique : true))
    .filter((k) => items[k].name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (stats[b]?.core ?? 0) - (stats[a]?.core ?? 0) || items[a].name.localeCompare(items[b].name));
  return (
    <div>
      <h1>Item index</h1>
      <p className="muted">
        Every item in the mode, from current game data, with the video's stats where it has them. Click one for its stats, recipes and hero
        pools.
      </p>
      <div className="row wrap filters">
        <input className="search inline" placeholder="Search items…" value={q} onChange={(e) => setQ(e.target.value)} />
        {(
          [
            ['all', 'All'],
            ['video', 'In the video'],
            ['antique', 'Antiques'],
            ['event', 'Other event items'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} className={kind === k ? 'chip active' : 'chip'} onClick={() => setKind(k)}>
            {l}
          </button>
        ))}
        <span className="muted small">{keys.length} items</span>
      </div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Item</th>
            <th>Cost</th>
            <th>Core item for</th>
            <th>Avg. value of owning it by 3-1</th>
            <th>Heroes in video data</th>
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => {
            const s = stats[k];
            const it = items[k];
            const avg = s?.gaps.length ? s.gaps.reduce((a, b) => a + b, 0) / s.gaps.length : null;
            return (
              <tr key={k} className="clickable" onClick={() => setSel(k)}>
                <td>
                  <span className="row">
                    <ItemIcon k={k} size={36} />
                    <span>
                      {it.name} {it.antique && <span className="tag antique">Antique</span>}
                      {it.event && !it.antique && <span className="tag">Event</span>}
                      {it.unreleased && <span className="tag warn">Unreleased</span>}
                    </span>
                  </span>
                </td>
                <td className="muted">{it.cost || '–'}</td>
                <td>{s?.core ? `${s.core} souvenir builds` : '–'}</td>
                <td className={avg === null ? 'muted' : avg > 0 ? 'pos' : 'neg'}>{avg === null ? '–' : `${avg > 0 ? '+' : ''}${avg.toFixed(1)} pts (${s!.gaps.length} heroes)`}</td>
                <td>
                  <div className="row wrap">
                    {[...(s?.heroes ?? [])].map((h) => (
                      <HeroIcon key={h} k={h} size={36} />
                    ))}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {sel && <ItemModal k={sel} onClose={() => setSel(null)} onPick={setSel} />}
    </div>
  );
}

export function ChangesPage() {
  const { game, items, guide, antiques } = useData();
  const { open, modal } = useItemModal();
  const c = game.changes;
  const heroName = (k: string) => game.heroes.find((h) => h.key === k)?.name ?? k;
  return (
    <div className="changes">
      <h1>What changed since the video</h1>
      <p className="muted">
        The video ({guide.video.uploadDate.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3')}) predates the Act II finale. This compares its cheat
        sheets with patch {game.meta.patch} game data (build {game.meta.build}, extracted {game.meta.generated}).
      </p>
      <section className="card">
        <h3>New heroes ({c.newHeroes.length})</h3>
        <div className="row wrap">
          {c.newHeroes.map((h) => (
            <a key={h} href={`#/hero/${h}`} className="ally">
              <HeroIcon k={h} size={96} />
              <span className="small">{heroName(h)}</span>
            </a>
          ))}
        </div>
        <p className="muted small">No win-rate data for these yet; their pages show antiques, souvenirs, items and augments from the game files.</p>
      </section>
      <section className="card">
        <h3>New antiques ({c.newAntiques.length})</h3>
        <div className="antique-list">
          {c.newAntiques.map((k) => {
            const a = items[k];
            const ant = antiques.find((x) => x.key === k);
            return (
              <div key={k} className="antique">
                <ItemIcon k={k} size={56} onClick={open} />
                <span className="eq">=</span>
                <Recipe parts={ant?.components ?? []} onPick={open} />
                <div className="antique-meta">
                  <b>{a?.name}</b>
                  <span className="muted small">
                    {a?.cost}g · {ant?.heroes.length} heroes
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <section className="card">
        <h3>Unidentified icons, now named</h3>
        <p className="muted small">The video's sheets showed these icons without names. The game data identifies them.</p>
        {c.resolved.map((r) => (
          <div key={r.item} className="line">
            <ItemIcon k={r.item} size={40} onClick={open} />
            <span className="grow">
              <b>{items[r.item]?.name}</b> <span className="muted small">was “{r.videoName}”</span>
            </span>
          </div>
        ))}
      </section>
      <section className="card">
        <h3>Antique pool changes for video heroes</h3>
        {c.poolChanges.map((p) => (
          <div key={p.antique} className="line">
            <ItemIcon k={p.antique} size={40} onClick={open} />
            <span className="grow">
              <b>{items[p.antique]?.name}</b>
              {p.added.length > 0 && <span className="pos"> + {p.added.map(heroName).join(', ')}</span>}
              {p.removed.length > 0 && <span className="neg"> − {p.removed.map(heroName).join(', ')}</span>}
            </span>
          </div>
        ))}
        <p className="muted small">
          Vambrace is still buildable by everyone as a part of Apex and Treads of Ermacor; “removed” means it is no longer offered as an
          antique of its own.
        </p>
      </section>
      <section className="card">
        <h3>Hero-specific event items</h3>
        <p className="muted small">Finished items only some heroes are offered. Not on the video's sheets.</p>
        {c.heroItems.map((k) => (
          <div key={k} className="line">
            <ItemIcon k={k} size={40} onClick={open} />
            <span className="grow">
              <b>{items[k]?.name}</b> <span className="muted small">{items[k]?.owners?.map(heroName).join(', ')}</span>
            </span>
          </div>
        ))}
        <h3>In the files, not offered yet</h3>
        {c.unreleased.map((k) => (
          <div key={k} className="line">
            <ItemIcon k={k} size={40} onClick={open} />
            <span className="grow">
              <b>{items[k]?.name}</b> <span className="muted small">{items[k]?.owners?.map(heroName).join(', ')}</span>
            </span>
          </div>
        ))}
      </section>
      <section className="card">
        <h3>Souvenir names</h3>
        <p className="muted small">
          The video's data uses older names, or the underlying ability name, for these souvenirs. The app shows the game's current name.
        </p>
        <table className="tbl">
          <thead>
            <tr>
              <th>In the video</th>
              <th>In the game now</th>
            </tr>
          </thead>
          <tbody>
            {c.renamedSouvenirs.map(([a, b]) => (
              <tr key={a}>
                <td className="muted">{a}</td>
                <td>{b}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card">
        <h3>Sources</h3>
        <ul>
          {game.meta.sources.map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noreferrer">
                {s.name}
              </a>{' '}
              <span className="muted small">({s.used})</span>
            </li>
          ))}
        </ul>
        <p className="muted small">Both are community datamines of the Dota 2 game files, not official Valve data.</p>
      </section>
      {modal}
    </div>
  );
}

export function GuidePage({ chapter, video = 1 }: { chapter?: number; video?: 1 | 2 }) {
  const data = useData();
  const guide = video === 2 ? data.guide2 : data.guide;
  const base = video === 2 ? '#/guide2' : '#/guide';
  const other = video === 2 ? data.guide : data.guide2;
  const [zoom, setZoom] = useState<string | null>(null);
  const ch = chapter !== undefined ? guide.chapters[chapter] : undefined;
  const v = guide.video;
  if (!ch)
    return (
      <div>
        <h1>{v.title}</h1>
        <p className="muted">
          {v.channel} · {v.uploadDate.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3')} ·{' '}
          <a href={v.url} target="_blank" rel="noreferrer">
            Watch on YouTube
          </a>
        </p>
        <p>
          The guide chapters below pair each key frame (charts, shop screens, maps) with the narration around it, taken from the video's
          auto-generated captions.
        </p>
        <p className="small">
          Also: <a href={video === 2 ? '#/guide' : '#/guide2'}>“{other.video.title}”</a> ({other.video.uploadDate.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3')})
          {video === 2 && (
            <>
              {' '}
              · <a href="#/strategy">its findings in short</a>
            </>
          )}
        </p>
        <div className="chapter-grid">
          {guide.chapters.map((c, i) => (
            <a key={i} href={`${base}/${i}`} className="chapter card">
              {c.blocks.find((b) => b.img) && <img src={asset(c.blocks.find((b) => b.img)!.img!)} alt="" loading="lazy" />}
              <div>
                <b>{c.title}</b>
                <div className="muted small">
                  {fmtTime(c.start)} – {fmtTime(c.end)} · {c.blocks.filter((b) => b.img).length} frames
                </div>
              </div>
            </a>
          ))}
        </div>
      </div>
    );
  return (
    <div>
      <a href={base} className="small">
        ← All chapters
      </a>
      <h1>{ch.title}</h1>
      <p className="muted">
        <a href={`https://www.youtube.com/watch?v=${v.id}&t=${Math.floor(ch.start)}s`} target="_blank" rel="noreferrer">
          Watch from {fmtTime(ch.start)}
        </a>
      </p>
      <div className="blocks">
        {ch.blocks.map((b, i) => (
          <div key={i} className="block">
            {b.text && (
              <p>
                <a className="ts" href={`https://www.youtube.com/watch?v=${v.id}&t=${b.t}s`} target="_blank" rel="noreferrer">
                  {fmtTime(b.t)}
                </a>{' '}
                {b.text}
              </p>
            )}
            {b.img && <img src={asset(b.img)} alt={`Frame at ${fmtTime(b.t)}`} loading="lazy" onClick={() => setZoom(b.img)} />}
          </div>
        ))}
      </div>
      <div className="row pager">
        {chapter! > 0 && <a href={`${base}/${chapter! - 1}`}>← {guide.chapters[chapter! - 1].title}</a>}
        <span className="grow" />
        {chapter! < guide.chapters.length - 1 && <a href={`${base}/${chapter! + 1}`}>{guide.chapters[chapter! + 1].title} →</a>}
      </div>
      {zoom && (
        <div className="modal-backdrop" onClick={() => setZoom(null)}>
          <img className="zoomed" src={asset(zoom)} alt="" />
        </div>
      )}
    </div>
  );
}

export function ComparePage() {
  const { heroes } = useData();
  const [sort, setSort] = useState<'winRate' | 'games' | 'final' | 'name'>('winRate');
  const games = (g: string) => (num(g) ?? 0) * (g.endsWith('M') ? 1000 : 1);
  const final = (h: (typeof heroes)[number]) => h.rounds.find((r) => r.round === '3-3')?.successAll ?? 0;
  const list = [...heroes].sort((a, b) =>
    sort === 'name' ? a.name.localeCompare(b.name) : sort === 'games' ? games(b.games) - games(a.games) : sort === 'final' ? final(b) - final(a) : b.winRate - a.winRate,
  );
  const th = (k: typeof sort, l: string) => (
    <th className="clickable" onClick={() => setSort(k)}>
      {l}
      {sort === k ? ' ▾' : ''}
    </th>
  );
  return (
    <div>
      <h1>All heroes</h1>
      <table className="tbl">
        <thead>
          <tr>
            {th('name', 'Hero')}
            {th('winRate', 'Win rate')}
            {th('games', 'Games')}
            <th>Since Dec 10</th>
            {th('final', 'Reach finale')}
            <th>Best souvenir</th>
            <th>Best ally</th>
            <th>Worst ally</th>
          </tr>
        </thead>
        <tbody>
          {list.map((h) => (
            <tr key={h.key} className="clickable" onClick={() => (location.hash = `#/hero/${h.key}`)}>
              <td>
                <span className="row">
                  <HeroIcon k={h.key} size={56} />
                  <b>{h.name}</b>
                </span>
              </td>
              <td className="wr">{h.winRate}%</td>
              <td>{h.games}</td>
              <td className={num(h.sinceLaunch)! >= 0 ? 'pos' : 'neg'}>{h.sinceLaunch}</td>
              <td>{final(h)}%</td>
              <td>
                {h.souvenirs[0]?.name} <span className="muted small">{h.souvenirs[0]?.winRate}</span>
              </td>
              <td>
                <span className="row">
                  {h.bestAllies[0] && <HeroIcon k={h.bestAllies[0].hero} size={40} />} <span className="pos">{h.bestAllies[0]?.delta}</span>
                </span>
              </td>
              <td>
                <span className="row">
                  {h.worstAllies[0] && <HeroIcon k={h.worstAllies[0].hero} size={40} />} <span className="neg">{h.worstAllies[0]?.delta}</span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
