import { useEffect, useMemo, useRef, useState } from 'react';
import { asset, useData } from '../data';
import { scanScreenshot, type ScanResult } from '../souvenirScan';
import { HeroIcon, useSouvenirModal } from './Icons';

const STORE = 'mom.souvenirs.owned';

function useOwned() {
  const [owned, setOwned] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(STORE) ?? '[]'));
    } catch {
      return new Set();
    }
  });
  useEffect(() => localStorage.setItem(STORE, JSON.stringify([...owned])), [owned]);
  return [owned, setOwned] as const;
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
  const [owned, setOwned] = useOwned();
  const [show, setShow] = useState<'all' | 'missing' | 'owned'>('all');
  const [scan, setScan] = useState<{ busy?: boolean; err?: string; res?: ScanResult } | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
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

  const shown = all.filter(([k]) => (show === 'missing' ? !owned.has(k) : show === 'owned' ? owned.has(k) : true));
  const focusPick = focus ? picks.find((p) => p.hero === focus) : null;

  return (
    <div className="collection">
      <h1>Souvenir collection</h1>
      <p className="muted">
        Mark the souvenirs you already have, and this page lists the heroes to play for the rest. Souvenirs only count for the achievement
        after the first boss. Your selection stays in this browser.
      </p>

      <section className="card">
        <div className="row wrap">
          <b className="big">
            {all.length - missing.size} / {all.length}
          </b>
          <span className="muted">collected</span>
          <span className="grow" />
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
          <button className="chip" onClick={() => setOwned(new Set(all.map(([k]) => k)))}>
            Mark all
          </button>
          <button className="chip" onClick={() => setOwned(new Set())}>
            Clear
          </button>
        </div>
        <p className="muted small">
          Screenshot: open the “Collect all souvenirs” achievement in the Midway of Madness menu and screenshot it (or paste it here with
          Ctrl+V). Coloured icons count as owned, grey ones as missing.
        </p>
        {scan?.err && <p className="neg">{scan.err}</p>}
        {scan?.res && (
          <p className="small">
            Read {scan.res.slots} icons: {scan.res.owned.length} owned, {scan.res.missing.length} missing.
            {scan.res.slots !== all.length && <span className="neg"> The game has {all.length}; check the result.</span>}
            {scan.res.unsure.length > 0 && (
              <span className="muted">
                {' '}
                Not sure about: {scan.res.unsure.map((k) => game.souvenirs[k].name).join(', ')}. Click to fix if wrong.
              </span>
            )}
          </p>
        )}
      </section>

      {missing.size > 0 && (
        <section className="card">
          <h2>Heroes to play</h2>
          <p className="muted small">
            {picks.length} heroes cover all {missing.size} missing souvenirs. Heroes who are the only source of a souvenir come first; then
            each next hero adds the most new ones. A hero's own pool shows up more often than the shared one. Click a hero to highlight
            what they give.
          </p>
          <table className="tbl">
            <thead>
              <tr>
                <th>Hero</th>
                <th>Gives you</th>
                <th title="Missing souvenirs in this hero's own pool / in the shared pool">Missing in pool</th>
              </tr>
            </thead>
            <tbody>
              {picks.map((p, i) => (
                <tr key={p.hero} className={`clickable${focus === p.hero ? ' active' : ''}`} onClick={() => setFocus(focus === p.hero ? null : p.hero)}>
                  <td>
                    <span className="row">
                      <span className="muted">{i + 1}.</span>
                      <HeroIcon k={p.hero} size={48} />
                      <span>
                        <b>{name(p.hero)}</b>
                        {wr(p.hero) !== undefined && <div className="muted small">{wr(p.hero)}% win rate</div>}
                      </span>
                    </span>
                  </td>
                  <td>
                    <div className="row wrap">
                      {p.gets.map((k) => (
                        <SouvenirChip key={k} k={k} only={p.only.includes(k)} onOpen={openSouvenir} />
                      ))}
                      {!p.gets.length && <span className="muted small">nothing new after the heroes above</span>}
                    </div>
                  </td>
                  <td className="muted">
                    {p.main} own · {p.flex} shared
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="card">
        <div className="row wrap">
          <h2 className="grow">All souvenirs</h2>
          {(
            [
              ['all', 'All'],
              ['missing', `Missing (${missing.size})`],
              ['owned', `Owned (${all.length - missing.size})`],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={show === k ? 'chip active' : 'chip'} onClick={() => setShow(k)}>
              {l}
            </button>
          ))}
        </div>
        <p className="muted small">Click to mark owned or missing. Right-click for what it does.</p>
        <div className="souv-grid">
          {shown.map(([k, s]) => {
            const lit = focusPick ? [...game.heroes.find((h) => h.key === focus)!.souvenirsMain, ...game.heroes.find((h) => h.key === focus)!.souvenirsFlex].includes(k) : false;
            return (
              <button
                key={k}
                className={`souv${owned.has(k) ? ' owned' : ''}${lit ? ' lit' : ''}`}
                title={`${s.name}\n${s.desc}\n\nFrom: ${[...new Set([...s.main, ...s.flex])].map(name).join(', ')}`}
                onClick={() => toggle(k)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openSouvenir(k);
                }}
              >
                {s.icon ? <img src={asset(s.icon)} alt="" /> : <span className="noicon">?</span>}
                <span className="small">{s.name}</span>
              </button>
            );
          })}
        </div>
      </section>
      {souvenirModal}
    </div>
  );
}

function SouvenirChip({ k, only, onOpen }: { k: string; only: boolean; onOpen: (k: string) => void }) {
  const { game } = useData();
  const s = game.souvenirs[k];
  return (
    <span
      className={`souv-chip clickable${only ? ' only' : ''}`}
      title={`${s.name}${only ? ' (only from this hero)' : ''}\n${s.desc}`}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(k);
      }}
    >
      {s.icon && <img src={asset(s.icon)} alt="" />}
      {s.name}
    </span>
  );
}
