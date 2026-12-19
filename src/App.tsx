import { useEffect, useState } from 'react';
import { DataCtx, asset, loadData, parseHash, type Route } from './data';
import type { Data } from './types';
import { HeroPage } from './components/HeroPage';
import { AntiquesPage, ChangesPage, ComparePage, GuidePage, ItemsPage } from './components/Pages';
import { GameHeroPage } from './components/GamePool';
import { StrategyPage } from './components/Strategy';
import { CollectionPage } from './components/Collection';
import { LivePage } from './components/Live';
import { ReplaysPage } from './components/Replays';

function useRoute(): Route {
  const [r, setR] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => {
      setR(parseHash(location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

export default function App() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const route = useRoute();
  useEffect(() => {
    loadData().then(setData, (e) => setErr(String(e)));
  }, []);
  if (err) return <div className="center">Failed to load data: {err}</div>;
  if (!data) return <div className="center muted">Loading…</div>;
  const heroKey = route.page === 'hero' ? route.key || data.heroes[0].key : '';
  const hero = data.heroes.find((h) => h.key === heroKey);
  const gameHero = data.game.heroes.find((h) => h.key === heroKey);
  const winRate = Object.fromEntries(data.heroes.map((h) => [h.key, h.winRate]));
  const liveWr = (k: string) => {
    const h = data.live?.heroes[k];
    return h && h.n ? `${((100 * h.w) / h.n).toFixed(1)}%` : null;
  };
  const shown = [...data.game.heroes]
    .sort((a, b) => Number(b.inVideo) - Number(a.inVideo) || a.name.localeCompare(b.name))
    .filter((h) => h.name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <DataCtx.Provider value={data}>
      <div className="layout">
        <aside className="sidebar">
          <div className="brand">
            <b>Midway of Madness</b>
            <span className="muted small">hero cheat sheets</span>
          </div>
          <nav className="mainnav">
            <a href="#/compare" className={route.page === 'compare' ? 'active' : ''}>
              All heroes
            </a>
            {data.live && (
              <a href="#/live" className={route.page === 'live' ? 'active' : ''}>
                Live stats
              </a>
            )}
            {data.replays && (
              <a href="#/replays" className={route.page === 'replays' ? 'active' : ''}>
                Replays
              </a>
            )}
            <a href="#/antiques" className={route.page === 'antiques' ? 'active' : ''}>
              Antiques
            </a>
            <a href="#/items" className={route.page === 'items' ? 'active' : ''}>
              Items
            </a>
            <a href="#/collection" className={route.page === 'collection' ? 'active' : ''}>
              Souvenir collection
            </a>
            <a href="#/strategy" className={route.page === 'strategy' ? 'active' : ''}>
              Strategy (Dec 19 video)
            </a>
            <a href="#/guide2" className={route.page === 'guide' && route.video === 2 ? 'active' : ''}>
              Dec 19 video chapters
            </a>
            <a href="#/guide" className={route.page === 'guide' && route.video === 1 ? 'active' : ''}>
              Dec 7 video chapters
            </a>
            <a href="#/changes" className={route.page === 'changes' ? 'active' : ''}>
              What changed ({data.game.meta.patch})
            </a>
          </nav>
          <input className="search" placeholder="Find hero…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="hero-list">
            {shown.map((h, i) => (
              <div key={h.key}>
                {!h.inVideo && shown[i - 1]?.inVideo !== false && <div className="list-sep muted small">Added after the video</div>}
                <a href={`#/hero/${h.key}`} className={h.key === heroKey ? 'active' : ''}>
                  <img src={asset(`icons/heroes/${h.key}.png`)} alt="" />
                  <span className="grow">{h.name}</span>
                  <span className="muted small" title={data.live ? 'live win rate (OpenDota)' : 'win rate in the video'}>
                    {liveWr(h.key) ?? (h.inVideo ? `${winRate[h.key]}%` : 'new')}
                  </span>
                </a>
              </div>
            ))}
          </div>
        </aside>
        <main className="content">
          {route.page === 'hero' && hero && <HeroPage key={hero.key} hero={hero} />}
          {route.page === 'hero' && !hero && gameHero && <GameHeroPage key={gameHero.key} gh={gameHero} />}
          {route.page === 'hero' && !hero && !gameHero && <div className="muted">Unknown hero.</div>}
          {route.page === 'changes' && <ChangesPage />}
          {route.page === 'antiques' && <AntiquesPage />}
          {route.page === 'items' && <ItemsPage key={route.key} selected={route.key} />}
          {route.page === 'guide' && <GuidePage key={`${route.video}-${route.chapter}`} video={route.video} chapter={route.chapter} />}
          {route.page === 'strategy' && <StrategyPage />}
          {route.page === 'collection' && <CollectionPage />}
          {route.page === 'compare' && <ComparePage />}
          {route.page === 'live' && <LivePage />}
          {route.page === 'replays' && <ReplaysPage />}
          <footer className="muted small">
            Hero cheat sheets transcribed from{' '}
            <a href={data.guide2.video.url} target="_blank" rel="noreferrer">
              “{data.guide2.video.title}”
            </a>{' '}
            (19 December) and the mode guide from{' '}
            <a href={data.guide.video.url} target="_blank" rel="noreferrer">
              “{data.guide.video.title}”
            </a>{' '}
            (7 December), both by {data.guide.video.channel}. Full dashboards and trackers are on his{' '}
            <a href="https://www.patreon.com/TheWonderCow/posts/new-video-and-of-178681931" target="_blank" rel="noreferrer">
              Patreon blog
            </a>
            . Current items, pools and souvenirs from patch {data.game.meta.patch} game-file datamines (
            <a href="#/changes">sources</a>). Live stats from <a href="https://www.opendota.com" target="_blank" rel="noreferrer">OpenDota</a>. Icons © Valve.
          </footer>
        </main>
      </div>
    </DataCtx.Provider>
  );
}
