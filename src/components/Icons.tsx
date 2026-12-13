import { useState } from 'react';
import { asset, useData } from '../data';
import type { Part } from '../types';

export function ItemIcon({ k, size = 40, onClick }: { k: string; size?: number; onClick?: (k: string) => void }) {
  const { items } = useData();
  const it = items[k];
  const style = { width: size, height: size * 0.727 };
  const click = onClick ? () => onClick(k) : undefined;
  if (!it) return <span className="icon missing" style={style} title={k} />;
  const title = it.name + (it.cost ? ` (${it.cost} gold)` : '');
  if (!it.icon)
    return (
      <span className={`icon item noimg${onClick ? ' clickable' : ''}`} style={style} title={title} onClick={click}>
        {it.name}
      </span>
    );
  return (
    <img
      className={`icon item${it.unreleased ? ' unreleased' : ''}${onClick ? ' clickable' : ''}`}
      src={asset(it.icon)}
      alt={it.name}
      title={title}
      style={style}
      onClick={click}
      loading="lazy"
    />
  );
}

export function useHeroName() {
  const { game } = useData();
  return (k: string) => game.heroes.find((h) => h.key === k)?.name ?? k;
}

export function HeroIcon({ k, size = 64 }: { k: string; size?: number }) {
  const name = useHeroName()(k);
  return (
    <img
      className="icon hero"
      src={asset(`icons/heroes/${k}.png`)}
      alt={name}
      title={name}
      style={{ width: size, height: size * 0.5625 }}
      loading="lazy"
    />
  );
}

export function AbilityIcon({ k, size = 34 }: { k: string | null; size?: number }) {
  const { abilities } = useData();
  if (!k || !abilities[k]) return <span className="icon ability missing" style={{ width: size, height: size }} title="Talent / unknown" />;
  const a = abilities[k];
  return <img className="icon ability" src={asset(a.icon)} alt={a.name} title={a.name} style={{ width: size, height: size }} loading="lazy" />;
}

/** Souvenir name as the game calls it now, with the video's name when it differs, and its effect on hover. */
export function SouvenirName({
  k,
  videoName,
  onOpen,
  compact,
}: {
  k: string | null;
  videoName?: string;
  onOpen?: (k: string) => void;
  /** Put the video's name in the hover text only. */
  compact?: boolean;
}) {
  const { game } = useData();
  const s = k ? game.souvenirs[k] : undefined;
  if (!s) return <b>{videoName}</b>;
  const renamed = videoName && norm(videoName) !== norm(s.name);
  return (
    <span
      className={`souvenir${onOpen ? ' clickable' : ''}`}
      title={(renamed ? `Video: ${videoName}\n\n` : '') + s.desc}
      onClick={onOpen ? () => onOpen(k!) : undefined}
    >
      {s.icon && <img src={asset(s.icon)} alt="" className="souvenir-icon" />}
      <b>{s.name}</b>
      {renamed && !compact && <span className="muted small"> (video: {videoName})</span>}
    </span>
  );
}
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function SouvenirModal({ k, onClose }: { k: string; onClose: () => void }) {
  const { game } = useData();
  const s = game.souvenirs[k];
  if (!s) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <div className="modal-head">
          {s.icon && <img src={asset(s.icon)} alt="" className="souvenir-big" />}
          <div>
            <h2>{s.name}</h2>
            <div className="row wrap">
              <span className="tag">Souvenir</span>
              {s.exclusive && <span className="tag">Hero exclusive</span>}
              {s.unused && <span className="tag warn">Not in any pool</span>}
            </div>
          </div>
        </div>
        <p className="pre">{s.desc}</p>
        {s.upgrades.length > 0 && (
          <section>
            <h3>Upgrades (rare / legendary augments)</h3>
            {s.upgrades.map((u, i) => (
              <div key={i} className="small">
                {Object.entries(u.stats)
                  .map(([a, b]) => `${a.replace(/_/g, ' ')}: ${b}`)
                  .join(' · ')}
              </div>
            ))}
          </section>
        )}
        <HeroPoolRow label="Hero pool (main)" heroes={s.main} onClose={onClose} />
        <HeroPoolRow label="Flex pool" heroes={s.flex} onClose={onClose} />
      </div>
    </div>
  );
}

function HeroPoolRow({ label, heroes, onClose }: { label: string; heroes: string[]; onClose: () => void }) {
  if (!heroes.length) return null;
  return (
    <section>
      <h3>
        {label} ({heroes.length})
      </h3>
      <div className="row wrap">
        {heroes.map((h) => (
          <a key={h} href={`#/hero/${h}`} onClick={onClose}>
            <HeroIcon k={h} size={48} />
          </a>
        ))}
      </div>
    </section>
  );
}

/** Item details: name, cost, tooltip, every recipe, what it builds into, and which heroes can get it. */
export function ItemModal({ k, onClose, onPick }: { k: string; onClose: () => void; onPick: (k: string) => void }) {
  const { items, antiques, heroes, game } = useData();
  const it = items[k];
  const ant = antiques.find((a) => a.key === k);
  const usedIn = Object.entries(items)
    .filter(([kk, v]) => kk !== k && v.recipes?.some((r) => r.parts.includes(k)))
    .map(([kk]) => kk);
  const inVideoData = heroes.filter(
    (h) => h.shop.itemWinRates.some((r) => r.item === k) || h.souvenirs.some((s) => s.coreItems.includes(k)),
  );
  const pool = game.heroes.filter((h) => h.itemPool.includes(k) || h.antiques.includes(k)).map((h) => h.key);
  if (!it) return null;
  const recipes = it.recipes?.length ? it.recipes : it.components?.length ? [{ parts: it.components, scroll: 0 }] : [];
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <div className="modal-head">
          <ItemIcon k={k} size={88} />
          <div>
            <h2>{it.name}</h2>
            {it.cost ? <div className="muted">{it.cost} gold</div> : null}
            <div className="row wrap">
              {it.antique && <span className="tag antique">Antique</span>}
              {ant?.newSinceVideo && <span className="tag new">New since video</span>}
              {it.event && !it.antique && <span className="tag">Event item</span>}
              {it.unreleased && <span className="tag warn">In game files, not offered yet</span>}
            </div>
            {it.videoName && <div className="muted small">Shown in the video as “{it.videoName}”.</div>}
          </div>
        </div>
        {it.tip && <Tip tip={it.tip} />}
        {recipes.length > 0 && (
          <section>
            <h3>{recipes.length > 1 ? `Recipes (${recipes.length} ways)` : 'Recipe'}</h3>
            {recipes.map((r, i) => (
              <div key={i} className="recipe-line">
                <Recipe parts={count(r.parts)} onPick={onPick} />
                {r.scroll > 0 && <span className="muted small"> + recipe scroll {r.scroll}g</span>}
              </div>
            ))}
            {!it.antique && recipes[0].parts.some((p) => items[p]?.recipes?.length) && (
              <>
                <h3>Full tree</h3>
                <RecipeTree k={k} onPick={onPick} />
              </>
            )}
          </section>
        )}
        {usedIn.length > 0 && (
          <section>
            <h3>Builds into</h3>
            <div className="row wrap">
              {usedIn.map((u) => (
                <ItemIcon key={u} k={u} size={48} onClick={onPick} />
              ))}
            </div>
          </section>
        )}
        {ant && ant.heroes.length > 0 && <HeroPoolRow label="Heroes offered it (patch data)" heroes={ant.heroes} onClose={onClose} />}
        {!ant && it.owners && <HeroPoolRow label="Only offered to" heroes={it.owners} onClose={onClose} />}
        {!ant && !it.owners && pool.length > 0 && pool.length < game.heroes.length && (
          <HeroPoolRow label="In the item pool of" heroes={pool} onClose={onClose} />
        )}
        {!ant && pool.length === game.heroes.length && <p className="muted small">In every hero's item pool.</p>}
        {inVideoData.length > 0 && <HeroPoolRow label="Win-rate data in the video for" heroes={inVideoData.map((h) => h.key)} onClose={onClose} />}
        <a className="small" href={`#/items/${k}`} onClick={onClose}>
          Open in item index →
        </a>
      </div>
    </div>
  );
}

function Tip({ tip }: { tip: NonNullable<import('../types').Item['tip']> }) {
  return (
    <section className="tip">
      {tip.stats.length > 0 && (
        <div className="tip-stats">
          {tip.stats.map((s, i) => (
            <div key={i}>{s}</div>
          ))}
        </div>
      )}
      {tip.abilities.map((a, i) => (
        <div key={i} className="tip-ability">
          <div className="tip-title">
            <b>{a.title}</b>
            {a.cooldown && <span className="muted small"> · cooldown {a.cooldown}</span>}
            {a.mana && <span className="muted small"> · mana {a.mana}</span>}
          </div>
          <div className="pre small">{a.text}</div>
        </div>
      ))}
      {tip.notes.map((n, i) => (
        <div key={i} className="muted small">
          {n}
        </div>
      ))}
    </section>
  );
}

export const count = (parts: string[]): Part[] =>
  parts.reduce<Part[]>((out, p) => {
    const hit = out.find((o) => o.item === p);
    if (hit) hit.count++;
    else out.push({ item: p, count: 1 });
    return out;
  }, []);

export function Recipe({ parts, onPick }: { parts: Part[]; onPick?: (k: string) => void }) {
  return (
    <div className="recipe">
      {parts.map((p, i) => (
        <span key={i} className="recipe-part">
          {i > 0 && <span className="plus">+</span>}
          {p.count > 1 && <span className="count">{p.count}×</span>}
          <ItemIcon k={p.item} size={44} onClick={onPick} />
        </span>
      ))}
    </div>
  );
}

function RecipeTree({ k, onPick, depth = 0 }: { k: string; onPick: (k: string) => void; depth?: number }) {
  const { items } = useData();
  const it = items[k];
  const r = it?.recipes?.[0] ?? (it?.components ? { parts: it.components, scroll: 0 } : null);
  if (!r) return null;
  return (
    <ul className="tree">
      {count(r.parts).map(({ item: c, count: n }) => (
        <li key={c}>
          <span className="row">
            <ItemIcon k={c} size={36} onClick={onPick} />
            <span>
              {n > 1 ? `${n}× ` : ''}
              {items[c]?.name ?? c}
              {items[c]?.cost ? <span className="muted"> · {items[c].cost}g</span> : null}
            </span>
          </span>
          {depth < 3 && items[c]?.recipes?.length ? <RecipeTree k={c} onPick={onPick} depth={depth + 1} /> : null}
        </li>
      ))}
      {r.scroll > 0 && <li className="muted small">Recipe scroll · {r.scroll}g</li>}
    </ul>
  );
}

export function useItemModal() {
  const [k, setK] = useState<string | null>(null);
  const modal = k ? <ItemModal k={k} onClose={() => setK(null)} onPick={setK} /> : null;
  return { open: setK, modal };
}

export function useSouvenirModal() {
  const [k, setK] = useState<string | null>(null);
  const modal = k ? <SouvenirModal k={k} onClose={() => setK(null)} /> : null;
  return { openSouvenir: setK, souvenirModal: modal };
}
