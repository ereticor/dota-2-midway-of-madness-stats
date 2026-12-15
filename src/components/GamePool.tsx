import { useState } from 'react';
import { asset, useData } from '../data';
import type { GameHero } from '../types';
import { ItemIcon, Recipe, SouvenirName, useItemModal, useSouvenirModal } from './Icons';
import { HeroLive } from './Live';
import { HeroDataOverview } from './HeroData';

/** Antiques a hero can build: current game data, marked against what the video's sheet showed. */
export function HeroAntiques({ heroKey, open }: { heroKey: string; open: (k: string) => void }) {
  const { antiques, items, heroes } = useData();
  const inVideo = heroes.some((h) => h.key === heroKey);
  const list = antiques.filter((a) => a.heroes.includes(heroKey) || a.videoHeroes?.includes(heroKey));
  return (
    <section className="card">
      <h3>Antiques ({list.filter((a) => a.heroes.includes(heroKey)).length})</h3>
      <div className="antique-list">
        {list.map((a) => {
          const now = a.heroes.includes(heroKey);
          const before = a.videoHeroes?.includes(heroKey) ?? false;
          return (
            <div key={a.key} className={`antique${now ? '' : ' gone'}`}>
              <ItemIcon k={a.key} size={56} onClick={open} />
              <span className="eq">=</span>
              <div>
                <Recipe parts={a.components} onPick={open} />
                {a.alternatives.length > 0 && <div className="muted small">or {a.alternatives.length} other recipe{a.alternatives.length > 1 ? 's' : ''}</div>}
              </div>
              <div className="antique-meta">
                <b>{items[a.key]?.name}</b>
                <span className="muted small">{a.cost ? `${a.cost}g` : ''}</span>
                {a.newSinceVideo && <span className="tag new">New antique</span>}
                {inVideo && now && !before && !a.newSinceVideo && <span className="tag new">Added since video</span>}
                {inVideo && !now && before && <span className="tag warn">No longer in pool</span>}
              </div>
            </div>
          );
        })}
      </div>
      <p className="muted small">Pool from patch data. Click any icon for the item's stats and full recipe.</p>
    </section>
  );
}

export function PoolView({ gh }: { gh: GameHero }) {
  const { game, items } = useData();
  const { open, modal } = useItemModal();
  const { openSouvenir, souvenirModal } = useSouvenirModal();
  const [q, setQ] = useState('');
  const exclusive = gh.souvenirsMain.filter((s) => game.souvenirs[s]?.exclusive);
  const shared = gh.souvenirsMain.filter((s) => !game.souvenirs[s]?.exclusive);
  const filt = (k: string) => !q || game.souvenirs[k]?.name.toLowerCase().includes(q.toLowerCase()) || game.souvenirs[k]?.desc.toLowerCase().includes(q.toLowerCase());
  const big = gh.itemPool.filter((k) => (items[k]?.cost ?? 0) >= 2000 && !items[k]?.owners);
  const small = gh.itemPool.filter((k) => (items[k]?.cost ?? 0) < 2000 && !items[k]?.owners);
  return (
    <div className="grid2">
      <HeroAntiques heroKey={gh.key} open={open} />
      <section className="card">
        <h3>Hero items</h3>
        {gh.heroItems.length ? (
          <div className="antique-list">
            {gh.heroItems.map((k) => (
              <div key={k} className="antique">
                <ItemIcon k={k} size={56} onClick={open} />
                <span className="eq">=</span>
                <Recipe parts={(items[k]?.components ?? []).map((c) => ({ item: c, count: 1 }))} onPick={open} />
                <div className="antique-meta">
                  <b>{items[k]?.name}</b>
                  <span className="muted small">{items[k]?.cost ? `${items[k].cost}g` : ''}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">No hero-specific event items.</p>
        )}
        <h3>Ability changes &amp; augments</h3>
        <p className="muted small">Abilities: {gh.abilities.join(', ')}</p>
        <div className="augments">
          {gh.augments.map((a) => (
            <details key={a.ability}>
              <summary>
                <b>{a.ability}</b> <span className="muted small">{a.options.length} augments</span>
              </summary>
              <ul className="small">
                {a.options.map((o, i) => (
                  <li key={i}>{o.join(' · ')}</li>
                ))}
              </ul>
            </details>
          ))}
        </div>
        <p className="muted small">Values are per augment tier (common / uncommon / rare / legendary).</p>
      </section>
      <section className="card span2">
        <div className="row">
          <h3 className="grow">Souvenir pool</h3>
          <input className="search inline" placeholder="Filter souvenirs…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {[
          ['Hero exclusives', exclusive],
          ['Main pool', shared],
          ['Flex pool', gh.souvenirsFlex],
        ].map(([label, list]) => (
          <div key={label as string}>
            <div className="label">
              {label as string} ({(list as string[]).length})
            </div>
            <div className="souvenir-grid">
              {(list as string[]).filter(filt).map((k) => (
                <div key={k} className="souvenir-card clickable" onClick={() => openSouvenir(k)}>
                  <SouvenirName k={k} />
                  <div className="muted small clamp">{game.souvenirs[k]?.desc}</div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </section>
      <section className="card span2">
        <h3>Shop item pool ({gh.itemPool.length})</h3>
        <div className="label">Finished items</div>
        <div className="row wrap">
          {big.map((k) => (
            <ItemIcon key={k} k={k} size={44} onClick={open} />
          ))}
        </div>
        <div className="label">Components &amp; basics</div>
        <div className="row wrap">
          {small.map((k) => (
            <ItemIcon key={k} k={k} size={36} onClick={open} />
          ))}
        </div>
        <p className="muted small">Everything this hero's shop can offer, including parts of its antiques.</p>
      </section>
      {modal}
      {souvenirModal}
    </div>
  );
}

/** Page for a hero the video does not cover: only the current game data. */
const GAME_TABS = ['Overview', 'Live stats', 'Antiques', 'Current pool'] as const;

export function GameHeroPage({ gh }: { gh: GameHero }) {
  const { game } = useData();
  const [tab, setTab] = useState<(typeof GAME_TABS)[number]>('Overview');
  const { open, modal } = useItemModal();
  const { openSouvenir, souvenirModal } = useSouvenirModal();
  return (
    <div className="hero-page">
      <header className="hero-head">
        <img src={asset(`icons/heroes/${gh.key}.png`)} alt="" className="portrait" />
        <div className="grow">
          <h1>
            {gh.name} <span className="tag new">New since video</span>
          </h1>
          <div className="muted">
            {gh.attr} · {gh.melee ? 'Melee' : 'Ranged'} · {gh.roles.join(', ')}
          </div>
        </div>
        <div className="kpi">
          <b>{gh.starter ? 'Free' : `${gh.unlockCost}`}</b>
          <span>{gh.starter ? 'starter hero' : gh.unlockCost ? 'Cogs to unlock' : 'free'}</span>
        </div>
      </header>
      <nav className="tabs">
        {GAME_TABS.map((t) => (
          <button key={t} className={t === tab ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'Current pool' ? `Current pool (${game.meta.patch})` : t}
          </button>
        ))}
      </nav>
      {tab === 'Overview' && <HeroDataOverview heroKey={gh.key} open={open} openSouvenir={openSouvenir} />}
      {tab === 'Live stats' && <HeroLive heroKey={gh.key} />}
      {tab === 'Antiques' && <HeroAntiques heroKey={gh.key} open={open} />}
      {tab === 'Current pool' && <PoolView gh={gh} />}
      {modal}
      {souvenirModal}
    </div>
  );
}
