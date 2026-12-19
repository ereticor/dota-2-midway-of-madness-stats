import type { RoundRow } from '../types';

const SERIES = [
  { key: 'successAll', label: 'All runs', color: '#e8e8f0', dash: '6 4' },
  { key: 'clown', label: 'Clown', color: '#afc8e8' },
  { key: 'joker', label: 'Joker', color: '#468cd7' },
  { key: 'jester', label: 'Jester', color: '#d7c38c' },
  { key: 'harlequin', label: 'Harlequin+', color: '#cd736e' },
] as const;

/** Chance of still being alive at each round. Difficulty curves were traced from the chart's pixels (±1 pt). */
export function RoundChart({ rounds }: { rounds: RoundRow[] }) {
  const W = 900,
    H = 260,
    L = 40,
    R = 20,
    T = 20,
    B = 30;
  const x = (i: number) => L + (i * (W - L - R)) / (rounds.length - 1);
  const y = (v: number) => T + ((100 - v) / 100) * (H - T - B);
  const fill = (vals: (number | null)[]) => {
    // interpolate gaps (curves hidden behind each other in the source chart)
    const out = [...vals];
    for (let i = 0; i < out.length; i++) {
      if (out[i] !== null) continue;
      let a = i - 1;
      while (a >= 0 && out[a] === null) a--;
      let b = i + 1;
      while (b < out.length && vals[b] === null) b++;
      const va = a >= 0 ? out[a] : null;
      const vb = b < out.length ? vals[b] : null;
      out[i] = va !== null && vb !== null ? va + ((vb - va) * (i - a)) / (b - a) : (va ?? vb);
    }
    return out;
  };
  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Chance of success by round">
        {[0, 25, 50, 75, 100].map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} className="grid" />
            <text x={L - 6} y={y(g) + 4} className="axis" textAnchor="end">
              {g}%
            </text>
          </g>
        ))}
        {rounds.map((r, i) => (
          <text key={r.round} x={x(i)} y={H - 8} className={`axis${/Boss|Finale|Encore|Aghanim/.test(r.round) ? ' boss' : ''}`} textAnchor="middle">
            {r.round}
          </text>
        ))}
        {SERIES.map((s) => {
          const vals = fill(rounds.map((r) => r[s.key]));
          const pts = vals.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean);
          return (
            <polyline
              key={s.key}
              points={pts.join(' ')}
              fill="none"
              stroke={s.color}
              strokeWidth={s.key === 'successAll' ? 2.5 : 2}
              strokeDasharray={'dash' in s ? s.dash : undefined}
            />
          );
        })}
        {rounds.map((r, i) =>
          r.successAll !== null ? (
            <g key={i}>
              <circle cx={x(i)} cy={y(r.successAll)} r={4} fill="#c8cbe0" />
              <text x={x(i)} y={y(r.successAll) - 9} textAnchor="middle" className="pt">
                {r.successAll}%
              </text>
            </g>
          ) : null,
        )}
      </svg>
      <div className="legend">
        {SERIES.map((s) => (
          <span key={s.key}>
            <i style={{ background: s.color }} /> {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}
