// Reads the in-game "Collect all souvenirs" panel from a screenshot: finds the icon grid,
// matches every icon against the souvenir icons, and treats coloured icons as owned
// (the game greys out the ones you don't have yet).

const N = 24; // size of the grey-scale vectors that get compared

export type ScanResult = { owned: string[]; missing: string[]; slots: number; unsure: string[]; grid: number[][][] };

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => fail(new Error(`could not load ${src}`));
    im.src = src;
  });
}

/** Normalised grey-scale vector of a square region of a canvas. */
function vec(src: CanvasImageSource, sx: number, sy: number, sw: number, sh: number): Float32Array {
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, sx, sy, sw, sh, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N).data;
  const v = new Float32Array(N * N);
  let mean = 0;
  for (let i = 0; i < v.length; i++) {
    v[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    mean += v[i];
  }
  mean /= v.length;
  let norm = 0;
  for (let i = 0; i < v.length; i++) {
    v[i] -= mean;
    norm += v[i] * v[i];
  }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= norm;
  return v;
}

const dot = (a: Float32Array, b: Float32Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

/** Longest run where the profile stays above thr, bridging dips shorter than gap. */
function span(p: number[], thr: number, gap: number): [number, number] | null {
  let best: [number, number] | null = null;
  let s = -1;
  let last = -1e9;
  p.forEach((v, i) => {
    if (v <= thr) return;
    if (s < 0 || i - last > gap) s = i;
    last = i;
    if (!best || last + 1 - s > best[1] - best[0]) best = [s, last + 1];
  });
  return best;
}

function segments(p: number[], thr: number, minLen: number): [number, number][] {
  const out: [number, number][] = [];
  let s = -1;
  p.forEach((v, i) => {
    if (v > thr && s < 0) s = i;
    if (v <= thr && s >= 0) {
      if (i - s >= minLen) out.push([s, i]);
      s = -1;
    }
  });
  if (s >= 0 && p.length - s >= minLen) out.push([s, p.length]);
  return out;
}

export async function scanScreenshot(file: Blob, souvenirs: { key: string; icon: string | null }[]): Promise<ScanResult> {
  const url = URL.createObjectURL(file);
  let shot: HTMLImageElement;
  try {
    shot = await loadImage(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const W = shot.naturalWidth;
  const H = shot.naturalHeight;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(shot, 0, 0);
  const px = g.getImageData(0, 0, W, H).data;

  // The panel background is the most common dark colour.
  const hist = new Map<number, number>();
  for (let i = 0; i < px.length; i += 4 * 7) {
    const k = ((px[i] >> 2) << 12) | ((px[i + 1] >> 2) << 6) | (px[i + 2] >> 2);
    hist.set(k, (hist.get(k) ?? 0) + 1);
  }
  let bgKey = 0;
  let bgN = -1;
  for (const [k, n] of hist) {
    const r = (k >> 12) << 2;
    if (n > bgN && r < 90) {
      bgN = n;
      bgKey = k;
    }
  }
  const bg = [((bgKey >> 12) & 63) << 2, ((bgKey >> 6) & 63) << 2, (bgKey & 63) << 2];
  const isBg = new Uint8Array(W * H);
  for (let i = 0, j = 0; j < isBg.length; i += 4, j++)
    isBg[j] = Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2]) < 24 ? 1 : 0;

  const colFrac = (x0: number, x1: number, y0: number, y1: number) => {
    const p: number[] = [];
    for (let x = x0; x < x1; x++) {
      let n = 0;
      for (let y = y0; y < y1; y++) n += isBg[y * W + x];
      p.push(n / (y1 - y0));
    }
    return p;
  };
  const rowFrac = (x0: number, x1: number, y0: number, y1: number) => {
    const p: number[] = [];
    for (let y = y0; y < y1; y++) {
      let n = 0;
      for (let x = x0; x < x1; x++) n += isBg[y * W + x];
      p.push(n / (x1 - x0));
    }
    return p;
  };
  const cx = span(colFrac(0, W, 0, H), 0.1, Math.round(W / 200));
  if (!cx) throw new Error('could not find the souvenir panel');
  const ry = span(rowFrac(cx[0], cx[1], 0, H), 0.1, Math.round(H / 200));
  if (!ry) throw new Error('could not find the souvenir panel');
  const minLen = Math.max(8, Math.round((cx[1] - cx[0]) / 60));
  const xs = segments(colFrac(cx[0], cx[1], ry[0], ry[1]).map((v) => 1 - v), 0.08, minLen).map(([a, b]) => [a + cx[0], b + cx[0]]);
  const ys = segments(rowFrac(cx[0], cx[1], ry[0], ry[1]).map((v) => 1 - v), 0.08, minLen).map(([a, b]) => [a + ry[0], b + ry[0]]);
  // Keep the runs that are icon-sized: side panels and text make wider or narrower ones.
  const iconSized = (runs: number[][]) => {
    const w = runs.map(([p, q]) => q - p).sort((p, q) => p - q);
    const med = w[Math.floor(w.length / 2)] ?? 0;
    return runs.filter(([p, q]) => Math.abs(q - p - med) <= med * 0.1);
  };
  // Icon columns and rows are evenly spaced: keep the longest evenly spaced chain, which drops
  // icon-sized pieces of the menus around the panel.
  const evenlySpaced = (runs: number[][]) => {
    if (runs.length < 3) return runs;
    const steps = runs.slice(1).map((r, i) => r[0] - runs[i][0]).sort((p, q) => p - q);
    const pitch = steps[Math.floor(steps.length / 2)];
    let best: number[][] = [];
    let cur: number[][] = [runs[0]];
    for (let i = 1; i < runs.length; i++) {
      const ok = [0, 1].every((e) => Math.abs(runs[i][e] - runs[i - 1][e] - pitch) <= pitch * 0.05);
      if (ok) cur.push(runs[i]);
      else cur = [runs[i]];
      if (cur.length > best.length) best = [...cur];
    }
    return best.length >= 2 ? best : runs;
  };
  // A run cut off by the edge of the panel is not a whole icon.
  const whole = (runs: number[][], lo: number, hi: number) => runs.filter(([p, q]) => p > lo && q < hi);
  xs.splice(0, xs.length, ...evenlySpaced(iconSized(whole(xs, cx[0], cx[1]))));
  ys.splice(0, ys.length, ...evenlySpaced(iconSized(whole(ys, ry[0], ry[1]))));
  const cells: { x0: number; y0: number; x1: number; y1: number }[] = [];
  for (const [y0, y1] of ys)
    for (const [x0, x1] of xs) {
      let n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) n += isBg[y * W + x];
      if (1 - n / ((y1 - y0) * (x1 - x0)) >= 0.3) cells.push({ x0, y0, x1, y1 });
    }
  if (cells.length < 20) throw new Error(`found only ${cells.length} icons; crop the screenshot to the souvenir panel and try again`);

  // Reference vectors from the site's own icons, at three crops of the art.
  const refs: { key: string; v: Float32Array[] }[] = [];
  const tile = document.createElement('canvas');
  tile.width = tile.height = 128;
  const tg = tile.getContext('2d')!;
  await Promise.all(
    souvenirs.map(async (s) => {
      const im = s.icon ? await loadImage(s.icon).catch(() => null) : null;
      if (!im) return;
      tg.fillStyle = '#000';
      tg.fillRect(0, 0, 128, 128);
      tg.drawImage(im, 0, 0, 128, 128);
      const v = [0.64, 0.7, 0.76].map((f) => {
        const m = (128 * (1 - f)) / 2;
        return vec(tile, m, m, 128 - 2 * m, 128 - 2 * m);
      });
      refs.push({ key: s.key, v });
    }),
  );

  // Score every cell against every souvenir, allowing a small shift.
  const scores: { c: number; r: number; s: number }[] = [];
  const owned: boolean[] = [];
  cells.forEach((c, ci) => {
    const w = c.x1 - c.x0;
    const h = w * 0.25;
    const mx = (c.x0 + c.x1) / 2;
    const my = (c.y0 + c.y1) / 2;
    const d = Math.max(1, Math.round(w / 30));
    const vs: Float32Array[] = [];
    for (const dx of [-d, 0, d]) for (const dy of [-d, 0, d]) vs.push(vec(cv, mx + dx - h, my + dy - h, 2 * h, 2 * h));
    refs.forEach((r, ri) => {
      let best = -1;
      for (const a of vs) for (const b of r.v) best = Math.max(best, dot(a, b));
      scores.push({ c: ci, r: ri, s: best });
    });
    // Greyed-out icons have no colour at all.
    let sat = 0;
    let n = 0;
    for (let y = Math.round(c.y0 + w * 0.3); y < c.y1 - w * 0.3; y++)
      for (let x = Math.round(c.x0 + w * 0.3); x < c.x1 - w * 0.3; x++) {
        const i = (y * W + x) * 4;
        const mxc = Math.max(px[i], px[i + 1], px[i + 2]);
        const mnc = Math.min(px[i], px[i + 1], px[i + 2]);
        sat += mxc ? (mxc - mnc) / mxc : 0;
        n++;
      }
    owned.push(sat / Math.max(1, n) > 0.03);
  });

  // One souvenir per cell: take the best pairs first.
  scores.sort((a, b) => b.s - a.s);
  const cellTaken = new Set<number>();
  const refTaken = new Set<number>();
  const res: ScanResult = { owned: [], missing: [], slots: cells.length, unsure: [], grid: [xs, ys, [cx, ry]] };
  for (const { c, r, s } of scores) {
    if (cellTaken.has(c) || refTaken.has(r)) continue;
    cellTaken.add(c);
    refTaken.add(r);
    const k = refs[r].key;
    (owned[c] ? res.owned : res.missing).push(k);
    if (s < 0.75) res.unsure.push(k);
  }
  // A souvenir the site has no icon for can still fill the one cell nothing matched.
  const leftCells = cells.map((_, i) => i).filter((i) => !cellTaken.has(i));
  const noIcon = souvenirs.filter((s) => !refs.some((r) => r.key === s.key));
  if (leftCells.length === 1 && noIcon.length === 1) {
    (owned[leftCells[0]] ? res.owned : res.missing).push(noIcon[0].key);
    res.unsure.push(noIcon[0].key);
  }
  return res;
}
