"""Cross-check the round charts in video_data/heroes.json against the frames.

1. All runs: read the white dot under each column and compare it with the OCR'd label. Labels the OCR
   misread (a dropped digit, e.g. "79%" read as "9") are replaced by the dot's value, rounded like the labels.
2. Difficulty lines hidden under the finale dot: extrapolate the last visible stretch of the line to the
   finale column.
Usage: py -I chartfix.py [--write]
"""
import json, os, sys
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COLX = [296 + 115.85 * i for i in range(14)]
COLORS = {'d0': (113, 171, 225), 'd1': (222, 199, 125), 'd2': (215, 119, 114)}
val = lambda y: (410 - y) / 2.55
# Labels read by eye where the dot rounding (±1) and the label disagree.
BY_EYE = {('shredder', 'Finale'): 50.0}

def arr(page):
    return np.asarray(Image.open(f'{ROOT}/vid/pages/{page}.png').convert('RGB'), dtype=np.int16)

def dot_y(a, x):
    """Centre of the light-grey dot of the all-runs line at column x."""
    x = int(round(x))
    win = a[125:420, x - 7:x + 8]
    grey = (np.abs(win - np.array([176, 184, 200])).sum(2) < 45)
    rows = np.where(grey.sum(1) >= 6)[0]          # dot rows are wide; the dashed line is thin
    if not len(rows): return None
    # largest contiguous group of rows
    groups = np.split(rows, np.where(np.diff(rows) > 1)[0] + 1)
    g = max(groups, key=len)
    return 125 + g.mean() if len(g) >= 5 else None

def line_y(a, x, color):
    col = a[125:420, int(x)]
    d = np.abs(col - np.array(color)).sum(1)
    ys = np.where(d < 60)[0]
    return 125 + ys.mean() if len(ys) else None

def extrapolate(a, color, x0, x1):
    """Fit the visible pixels of a line between columns x0 and x1 and evaluate it at x1."""
    pts = [(x, y) for x in range(int(x0) + 8, int(x1) - 4) if (y := line_y(a, x, color)) is not None]
    if len(pts) < 10: return None
    pts = pts[-30:]
    xs, ys = np.array(pts, dtype=float).T
    k, b = np.polyfit(xs, ys, 1)
    return round(val(k * x1 + b), 1)

def main(write):
    H = json.load(open(f'{ROOT}/video_data/heroes.json'))
    pm = json.load(open(f'{ROOT}/vid/pagemap.json'))
    fixes = []
    for h in H:
        a = arr(pm[h['key']]['rounds'])
        R = h['rounds']
        for i, r in enumerate(R):
            y = dot_y(a, COLX[i])
            if y is None: continue
            seen = round(val(y))
            if r['successAll'] is None or abs(r['successAll'] - seen) > 3:
                fixes.append((h['key'], r['round'], 'successAll', r['successAll'], float(seen)))
                seen = BY_EYE.get((h['key'], r['round']), seen)
                r['successAll'] = float(seen)
        fin = R[-1]
        for k, c in COLORS.items():
            if fin[k] is None:
                v = extrapolate(a, c, COLX[-2], COLX[-1])
                if v is not None:
                    fixes.append((h['key'], 'Finale', k, None, v))
                    fin[k] = v
    for f in fixes: print(*f)
    if write:
        json.dump(H, open(f'{ROOT}/video_data/heroes.json', 'w'), ensure_ascii=False, separators=(',', ':'))
        print('written')

main('--write' in sys.argv)
