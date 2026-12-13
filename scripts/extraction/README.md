# Extraction pipeline (Python)

These are the scripts that produced `public/data`. They were run once from a scratch folder, so paths at the top of `common.py`, `match.py`, `build.py` and `merge_game.py` (`V`, `REF`, `APP`, `ROOT`) point to that location. Edit those paths before running them again.

Requirements: Python 3.12+, `yt-dlp`, `ffmpeg`, `numpy`, `pillow`, `rapidocr`, `onnxruntime`.

Order:

1. Download the video, captions and info: `yt-dlp -f "bv*[height<=1440]" ...`, plus `--write-auto-subs --write-info-json`
2. `segs.py`: frame differencing to find stable pages. Extract one frame per page into `pages/p_NNN.png`, and the antique sheet at t=66s.
3. `ocrall.py`: OCR every page at 2× scale and cache the result to `ocr/*.json`
4. Download the reference icons from dotaconstants into `ref/{items,heroes,abilities}`
5. `extract.py`: per-page layout parsing, giving `raw_extract.json` and `icons.json` (plus icon crops)
6. `vtt.py` and `guide.py`: captions and keyframes for the guide chapters
7. `build.py`: resolves icons (including the custom, unidentified ones), reads the antique sheet, and writes `public/data/*.json` and `public/icons/**`

8. Copy the `public/data/*.json` that `build.py` wrote into a `video_data/` folder: it is the input for the next two steps.
9. `chartfix.py --write`: cross-checks the “All runs” labels against the chart dots, and extrapolates difficulty lines hidden under the finale dot
10. Clone `stasjan11/midway-of-madness-wiki` and `htmyname/midway-helper` into `gh/`, then run `merge_game.py [path/to/public]`. It merges the patch 7.42b game data, re-keys items to game ids, copies the item, souvenir and hero icons, and writes `public/data/*.json` including `game.json`.

`cluster.py` and `verify.py` build contact sheets for checking low-confidence icon matches by eye.
