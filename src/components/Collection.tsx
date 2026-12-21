import { useEffect, useMemo, useRef, useState } from 'react';
import { asset, useData } from '../data';
import { scanScreenshot, type ScanResult } from '../souvenirScan';
import { HeroIcon, useSouvenirModal } from './Icons';

const STORE = 'mom.souvenirs.owned';
const SEED = 'mom.souvenirs.seed';

/** Ticked souvenirs. They start from data/owned.json (read from a screenshot) until the user changes them. */
function useOwned() {
  const [owned, setOwnedState] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(STORE) ?? '[]'));
    } catch {
      return new Set();
    }
  });
  const [seed, setSeed] = useState<{ from: string; owned: string[] } | null>(null);
  useEffect(() => {
    fetch(asset('data/owned.json'))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { from: string; owned: string[] } | null) => {
        if (!d) return;
        setSeed(d);
        if (localStorage.getItem(SEED) !== d.from) {
          localStorage.setItem(SEED, d.from);
          localStorage.setItem(STORE, JSON.stringify(d.owned));
          setOwnedState(new Set(d.owned));
        }
      })
      .catch(() => {});
  }, []);
  const setOwned = (f: Set<string> | ((o: Set<string>) => Set<string>)) =>
    setOwnedState((o) => {
      const n = typeof f === 'function' ? f(o) : f;
      localStorage.setItem(STORE, JSON.stringify([...n]));
      return n;
    });
  return [owned, setOwned, seed] as const;
}

type Pick = { hero: string; gets: string[]; only: string[]; main: number; flex: number };

/**
 * Heroes to play for the missing souvenirs. Heroes that are the only source of a missing
 * souvenir come first; the rest is a greedy cover: each step takes the hero who can give
 * the most souvenirs still uncovered.
 */
function plan(missing: Set<string>, game: ReturnType<typeof useData>['game']): Pick[] {
  const pool = (h: string) => {
    const g = game.heroes.find((x) => x.key === h)!;
    return { main: g.souvenirsMain.filter((k) => missing.has(k)), flex: g.souvenirsFlex.filter((k) => missing.has(k)) };
  };
  const sources = (k: string) => [...new Set([...game.souvenirs[k].main, ...game.souvenirs[k].flex])];
  const only = new Map<string, string[]>();
  for (const k of missing) {
    const src = sources(k);
    if (src.length === 1) only.set(src[0], [...(only.get(src[0]) ?? []), k]);
  }
  const covered = new Set<string>();
  const picks: Pick[] = [];
  const take = (h: string) => {
    const p = pool(h);
    const gets = [...p.main, ...p.flex].filter((k) => !covered.has(k));
    gets.forEach((k) => covered.add(k));
    picks.push({ hero: h, gets, only: only.get(h) ?? [], main: p.main.length, flex: p.flex.length });
  };
  [...only.keys()].sort((a, b) => only.get(b)!.length - only.get(a)!.length || pool(b).main.length - pool(a).main.length).forEach(take);
  for (;;) {
    let best: string | null = null;
    let bestN = 0;
    for (const g of game.heroes) {
      if (picks.some((p) => p.hero === g.key)) continue;
      const p = pool(g.key);
      const n = [...p.main, ...p.flex].filter((k) => !covered.has(k)).length;
      if (n > bestN) {
        bestN = n;
        best = g.key;
      }
    }
    if (!best) break;
    take(best);
  }
  return picks;
}

export function CollectionPage() {
  const { game, heroes } = useData();
  const [owned, setOwned, seed] = useOwned();
  const [show, setShow] = useState<'all' | 'missing' | 'owned'>('all');
  const [scan, setScan] = useState<{ busy?: boolean; err?: string; res?: ScanResult } | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const { openSouvenir, souvenirModal } = useSouvenirModal();
  const all = useMemo(
    () =>
      Object.entries(game.souvenirs)
        .filter(([, s]) => !s.unused)
        .sort((a, b) => a[1].name.localeCompare(b[1].name)),
    [game],
  );
  const missing = useMemo(() => new Set(all.map(([k]) => k).filter((k) => !owned.has(k))), [all, owned]);
  const picks = useMemo(() => plan(missing, game), [missing, game]);
  const name = (h: string) => game.heroes.find((g) => g.key === h)?.name ?? h;
  const wr = (h: string) => heroes.find((x) => x.key === h)?.winRate;

  const toggle = (k: string) =>
    setOwned((o) => {
      const n = new Set(o);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  const runScan = async (f: Blob) => {
    setScan({ busy: true });
    try {
      const res = await scanScreenshot(
        f,
        all.map(([k, s]) => ({ key: k, icon: s.icon ? asset(s.icon) : null })),
      );
      setOwned(new Set(res.owned));
      setScan({ res });
    } catch (e) {
      setScan({ err: e instanceof Error ? e.message : String(e) });
    }
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const it = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
      const f = it?.getAsFile();
      if (f) runScan(f);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const q = query.trim().toLowerCase();
  const shown = all.filter(([k, s]) => {
    if (show === 'missing' ? owned.has(k) : show === 'owned' ? !owned.has(k) : false) return false;
    if (!q) return true;
    return s.name.toLowerCase().includes(q) || [...s.main, ...s.flex].some((h) => name(h).toLowerCase().includes(q));
  });
  const focusSet = useMemo(() => {
    const g = focus ? game.heroes.find((h) => h.key === focus) : null;
    return new Set(g ? [...g.souvenirsMain, ...g.souvenirsFlex] : []);
  }, [focus, game]);

  return (
    <div className="collection">
      <h1>Souvenir collection</h1>
      <p className="muted">
        Tick the souvenirs you already have on the left. The right side lists the heroes to play for the rest and updates as you tick.
        Your selection stays in this browser.
      </p>

      <div className="coll-layout">
        <section className="card">
          <div className="row wrap">
            <b className="big">
              {all.length - missing.size} / {all.length}
            </b>
            <span className="muted">collected</span>
            <span className="grow" />
            <button className="chip" onClick={() => setOwned(new Set(all.map(([k]) => k)))}>
              Tick all
            </button>
            <button className="chip" onClick={() => setOwned(new Set())}>
              Untick all
            </button>
            {seed && (
              <button className="chip" onClick={() => setOwned(new Set(seed.owned))} title={`Ticks from the ${seed.from}`}>
                Reset to screenshot
              </button>
            )}
            <button className="chip" onClick={() => file.current?.click()} disabled={scan?.busy}>
              {scan?.busy ? 'Reading screenshot…' : 'Import from screenshot'}
            </button>
            <input
              ref={file}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) runScan(f);
                e.target.value = '';
              }}
            />
          </div>
          {scan?.err && <p className="neg">{scan.err}</p>}
          {scan?.res && (
            <p className="small">
              Read {scan.res.slots} icons: {scan.res.owned.length} owned, {scan.res.missing.length} missing.
              {scan.res.slots !== all.length && <span className="neg"> The game has {all.length}; check the result.</span>}
              {scan.res.unsure.length > 0 && (
                <span className="muted">
                  {' '}
                  Not sure about: {scan.res.unsure.map((k) => game.souvenirs[k].name).join(', ')}.
                </span>
              )}
            </p>
          )}
          <div className="row wrap coll-tools">
            <input
              className="coll-search"
              placeholder="Search souvenir or hero…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {(
              [
                ['all', 'All'],
                ['missing', `Missing (${missing.size})`],
                ['owned', `Have (${all.length - missing.size})`],
              ] as const
            ).map(([k, l]) => (
              <button key={k} className={show === k ? 'chip active' : 'chip'} onClick={() => setShow(k)}>
                {l}
              </button>
            ))}
            {focus && (
              <button className="chip active" onClick={() => setFocus(null)}>
                {name(focus)} ✕
              </button>
            )}
          </div>
          <p className="muted small">
            Click a souvenir to tick it as collected, click again to untick. Right-click for what it does. Screenshot import (or Ctrl+V)
            reads the “Collect all souvenirs” panel: coloured icons count as collected.
          </p>
          <div className="souv-grid">
            {shown.map(([k, s]) => (
              <button
                key={k}
                className={`souv${owned.has(k) ? ' owned' : ''}${focusSet.has(k) ? ' lit' : ''}`}
                title={`${s.name}\n${s.desc}\n\nFrom: ${[...new Set([...s.main, ...s.flex])].map(name).join(', ')}`}
                aria-pressed={owned.has(k)}
                onClick={() => toggle(k)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openSouvenir(k);
                }}
              >
                <span className="tick">{owned.has(k) ? '✓' : ''}</span>
                {s.icon ? <img src={asset(s.icon)} alt="" /> : <span className="noicon">?</span>}
                <span className="small">{s.name}</span>
              </button>
            ))}
            {!shown.length && <span className="muted">Nothing matches.</span>}
          </div>
        </section>

        <section className="card coll-plan">
          <h2>Heroes to play</h2>
          {missing.size === 0 ? (
            <p>All souvenirs collected.</p>
          ) : (
            <>
              <p className="muted small">
                {picks.length} heroes cover your {missing.size} missing souvenirs. Heroes who are the only source of one come first. Gold =
                only this hero gives it. Click a souvenir here to tick it; click a hero to show their souvenirs on the left.
              </p>
              {picks.map((p, i) => (
                <div
                  key={p.hero}
                  className={`coll-hero${focus === p.hero ? ' active' : ''}`}
                  onClick={() => setFocus(focus === p.hero ? null : p.hero)}
                >
                  <div className="row">
                    <span className="muted">{i + 1}.</span>
                    <HeroIcon k={p.hero} size={36} />
                    <b className="grow">{name(p.hero)}</b>
                    <span className="muted small" title="Missing souvenirs in this hero's own pool / in the shared pool">
                      {p.gets.length} new · {p.main} own pool · {p.flex} shared
                      {wr(p.hero) !== undefined && <> · {wr(p.hero)}% win</>}
                    </span>
                  </div>
                  <div className="row wrap">
                    {p.gets.map((k) => (
                      <SouvenirChip key={k} k={k} only={p.only.includes(k)} onTick={toggle} onOpen={openSouvenir} />
                    ))}
                  </div>
                </div>
              ))}
            </>
          )}
        </section>
      </div>
      {souvenirModal}
    </div>
  );
}

function SouvenirChip({ k, only, onTick, onOpen }: { k: string; only: boolean; onTick: (k: string) => void; onOpen: (k: string) => void }) {
  const { game } = useData();
  const s = game.souvenirs[k];
  return (
    <span
      className={`souv-chip clickable${only ? ' only' : ''}`}
      title={`${s.name}${only ? ' (only from this hero)' : ''}\n${s.desc}\n\nClick: tick as collected. Right-click: details.`}
      onClick={(e) => {
        e.stopPropagation();
        onTick(k);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onOpen(k);
      }}
    >
      {s.icon && <img src={asset(s.icon)} alt="" />}
      {s.name}
    </span>
  );
}
