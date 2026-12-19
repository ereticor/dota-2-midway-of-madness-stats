import { createContext, useContext } from 'react';
import type { Data } from './types';

const base = import.meta.env.BASE_URL;
export const asset = (p: string) => `${base}${p}`;

export async function loadData(): Promise<Data> {
  const get = (f: string) => fetch(asset(`data/${f}`)).then((r) => r.json());
  const [heroes, items, abilities, antiques, guide, guide2, game] = await Promise.all([
    get('heroes.json'),
    get('items.json'),
    get('abilities.json'),
    get('antiques.json'),
    get('guide.json'),
    get('guide2.json'),
    get('game.json'),
  ]);
  // Live stats and replay data are optional: the site still works without them.
  const [live, replays] = await Promise.all([get('live.json').catch(() => null), get('replays.json').catch(() => null)]);
  return { heroes, items, abilities, antiques, guide, guide2, game, live, replays };
}

export const DataCtx = createContext<Data | null>(null);
export function useData(): Data {
  const d = useContext(DataCtx);
  if (!d) throw new Error('data not loaded');
  return d;
}

export type Route =
  | { page: 'hero'; key: string }
  | { page: 'antiques' }
  | { page: 'items'; key?: string }
  | { page: 'guide'; video: 1 | 2; chapter?: number }
  | { page: 'strategy' }
  | { page: 'collection' }
  | { page: 'compare' }
  | { page: 'changes' }
  | { page: 'live' }
  | { page: 'replays' };

export function parseHash(h: string): Route {
  const [page, key] = h.replace(/^#\/?/, '').split('/');
  if (page === 'antiques') return { page: 'antiques' };
  if (page === 'items') return { page: 'items', key };
  if (page === 'guide') return { page: 'guide', video: 1, chapter: key ? Number(key) : undefined };
  if (page === 'guide2') return { page: 'guide', video: 2, chapter: key ? Number(key) : undefined };
  if (page === 'strategy') return { page: 'strategy' };
  if (page === 'collection') return { page: 'collection' };
  if (page === 'compare') return { page: 'compare' };
  if (page === 'changes') return { page: 'changes' };
  if (page === 'live') return { page: 'live' };
  if (page === 'replays') return { page: 'replays' };
  return { page: 'hero', key: page === 'hero' && key ? key : '' };
}

export const num = (s: string | null | undefined): number | null => {
  if (!s) return null;
  const m = s.match(/[-+]?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
};
export const tone = (s: string | null | undefined) => {
  const n = num(s);
  if (n === null) return '';
  return n > 0 ? 'pos' : n < 0 ? 'neg' : '';
};
export const fmtTime = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
