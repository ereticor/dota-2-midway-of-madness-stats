# Midway of Madness – hero cheat sheets

A small React + Vite app that lets you browse the data from TheWonderCow's video
[“The hidden math that lets you break Dota's new game mode, Midway of Madness”](https://youtu.be/CyHEiwndAuc),
updated with the current items, antiques and hero pools from patch 7.42b (the Act II finale), which came out after the video.

Live site: https://ereticor.github.io/dota-2-midway-of-madness-stats/

Pick a hero to see everything from that hero's three cheat-sheet pages:

- **Live stats**: the current win rate from public runs (OpenDota), best and worst teammates, best trios, win rate by day and the final items in runs that reached 30 minutes
- **Overview**: win rate, games played, chance of success by round (all runs plus difficulties 0–2), top souvenirs, the biggest item win-rate swings, skill build and allies
- **Souvenirs & augments**: the 12 starting souvenirs with core items and the augment to chase, the top souvenir pairs, the top augments, and the best and worst allies
- **Shop & items**: which items show up in the first shop rounds, the skill build and secondary build, and win rate by item (passed vs purchased, pickup-round gains, pass vs buy, pin vs pass)
- **Antiques**: the antiques this hero can build now, with recipes, marked against the video's sheet (new antiques, added to or dropped from the pool)
- **NPCs**: take, skip or even verdicts for every event NPC
- **Rounds**: per-round damage, kills, damage taken, deaths and gold (average plus the interquartile range)
- **Commentary**: what the narration says about the hero, with links to the timestamps
- **Current pool (7.42b)**: the hero's souvenir pool (exclusives, main and flex) with effects, hero-only event items, every ability augment and the full shop item pool

Souvenirs are shown under their current in-game names, with the video's name alongside where it differs. Click a souvenir for its effect, upgrades and hero pool.

The 11 heroes added after the video (Arc Warden, Bex & Bogg, Dawnbreaker, Dazzle, Invoker, Keeper of the Light, Mars, Oracle, Spirit Breaker, Ursa, Windranger) are listed too. Their pages have live stats and the current-pool data, as the video has no stats for them.

Other pages:

- **Live stats**: every hero's live win rate next to the video's, the best and worst trios, run lengths, what kills players and when antiques get completed
- **Replays**: from parsed replays: a map of where heroes die, souvenir win rates, what kills heroes, how far runs get and when antiques are bought
- **All heroes**: a sortable comparison table
- **Antiques**: every antique in 7.42b (26 finished plus their antique components), with every recipe, cost and hero pool. Filter by hero.
- **Items**: an index of every item in the mode. Click an item for its stats and abilities, every recipe, the full recipe tree, what it builds into, and which heroes can get it.
- **Guide**: every chapter of the video, with key frames (charts, shop screens, level maps) next to the narration
- **What changed**: what is different in 7.42b compared with the video:
  - new heroes and antiques
  - the five unidentified icons, now named
  - antique pool changes
  - hero-only event items
  - souvenir renames

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in dist/ (relative paths, so it can be hosted anywhere)
```

## Deploy

Every push to `main` builds the site and deploys it to GitHub Pages, using `.github/workflows/deploy.yml`.
The same workflow also runs every day at 05:17 UTC: it refreshes the live stats, commits `public/data/live.json` and redeploys. You can also start it by hand from the Actions tab.
An `OPENDOTA_API_KEY` repository secret is optional; without it the job stays inside OpenDota's free limits.
Turn Pages on once under **Settings → Pages → Build and deployment → Source: GitHub Actions**.
The site is then at https://ereticor.github.io/dota-2-midway-of-madness-stats/.

## Where the data comes from

`public/data/*.json` was extracted from the video frames, not typed in by hand:

1. Every stable frame of the cheat-sheet section (0:50–6:08) was found with frame differencing. There are 3 pages per hero, plus the antique sheet.
2. Text and numbers were read with OCR (RapidOCR / PP-OCR), using the fixed layout of the sheets to know which cell is which.
3. Item, ability and hero icons were identified by template-matching them against Valve's official icons (the list comes from `odota/dotaconstants`). Each match searches a few pixels of alignment around the expected spot.
4. The difficulty 0/1/2 curves were traced from the chart's line colours, so those values are accurate to about ±1 point. The “All runs” values are the printed labels.
5. Guide chapters use the video's auto-generated captions, so expect a few misheard names.

6. The “All runs” labels were cross-checked against the position of each chart dot. Five labels the OCR misread (dropped digits such as “79%” read as “9”) were corrected. Difficulty lines hidden under the finale dot were extrapolated from their last visible segment.

### Current game data (patch 7.42b)

Items, recipes, costs, antiques, hero pools, souvenirs and augments come from two community datamines of the Dota 2 game files (build 7030):

- [stasjan11/midway-of-madness-wiki](https://github.com/stasjan11/midway-of-madness-wiki): heroes, antique hero pools, souvenirs and augments
- [htmyname/midway-helper](https://github.com/htmyname/midway-helper): item recipes, costs, tooltips and each hero's shop item pool

`scripts/extraction/merge_game.py` merges them with the video data. It re-keys every item to its game id, so the video's “Unidentified” icons became Treads of Ermacor, Slippers of the Abyss, Wand of the Brine, Watcher's Gaze and Pelt of the Old Wolf. It also writes `public/data/game.json`. This is not official Valve data. The two datamines disagree slightly on a few totals, and the app uses midway-helper's computed recipe cost.

Known limitations:

- The video's statistics (win rates, item swings, allies) are from before 7.42b. Balance changes since then (new antiques, boss magic-resistance buffs, the Prince's Knife rework) may have shifted them.
- Four items exist in the game files but are not offered yet (Cluster Bomb, Demolitionist's Boots, Explosive Spring, Stasis Trap). They have no icon and are marked “Unreleased”.
- OCR on low-contrast cells can still be off. Treat odd values with suspicion and check the video if a number matters.

### Live stats (OpenDota)

`scripts/live/update.mjs` reads real runs from [OpenDota](https://www.opendota.com):

- **Win rates and teams:** Midway runs are in OpenDota's public match list as game mode 19 (event), with the four heroes on Radiant. The script reads every run since the 7.42b release (10 December 2026) through the SQL explorer and adds up hero, duo, trio, daily and run-length win rates. Runs under 10 minutes count as early quits and are left out.
- **Final items:** a random sample of runs is fetched from `/matches/{id}` each day. Item ids are decoded with `scripts/live/ids.json` (from the game files). Item win rates only use runs that reached 30 minutes, so late items do not look better just for being late.
- **Parsed replays:** a few runs a day are sent to OpenDota's replay parser. Those give purchase times and what killed each hero.
- **Incremental:** `public/data/live.json` keeps the totals plus a cursor (the last match id read), so each run only reads new matches. Run it with `node scripts/live/update.mjs` (Node 22+). Budget settings are at the top of the script.

Limits: the public data has no difficulty, souvenirs, augments, shop rolls, NPC choices or round reached. TheWonderCow's numbers come from his own replay parsing and are split by difficulty, so the live and video win rates are not directly comparable. Four new antiques (Apex, Arcanist's Armor, Vermillion Robe, Vindicator's Axe) are newer than the item id table and are counted as unknown ids for now.

### Parsed replays

`scripts/replays` downloads real replays and reads what the public match data leaves out: souvenirs, death positions, purchases, kills of event bosses, modifiers and game events. It is a job you start for a date range. It stops when the range is done, so it is not always running.

1. For each day, it samples public runs that lasted 10+ minutes.
2. It asks OpenDota for each run's replay key (a parse request), then downloads the replay from Valve.
3. `scripts/replays/parser` (Java, using [clarity](https://github.com/skadistats/clarity)) dumps each replay to JSON. The replay itself is deleted.
4. Summaries are saved as `data/replays/runs/<day>/<match>.json.gz`, and `scripts/replays/aggregate.mjs` builds `public/data/replays.json` from them.

Days that already have enough runs are skipped, so running it again only fills the gaps. Valve keeps replays for about two weeks, so older days cannot be filled in later.

**On GitHub Actions:** Actions → **Parse replays** → Run workflow. Enter the first day, the day to stop before, runs per day and a cap. Actions minutes are free for public repositories; private repositories get 2,000 free minutes a month. A run of 150 replays takes roughly one to two hours. When it is done, the job commits the results and starts the Pages deploy.

**Locally** (JDK 21, Maven and Node 22.15+ needed):

```bash
mvn -q -f scripts/replays/parser/pom.xml package
FROM=2026-12-10 UNTIL=2026-12-14 PER_DAY=40 node scripts/replays/run.mjs
node scripts/replays/aggregate.mjs
```

Settings are listed at the top of `scripts/replays/run.mjs`. The event's data layout is undocumented, so the parser also records which event entity classes, game events and game-state fields exist. The page lists them under “Raw event data”, which shows what can be added to the analysis next, such as difficulty, round reached and augments.

All data and analysis belong to [TheWonderCow](https://www.youtube.com/@thewondercow) (written version on Patreon). Dota 2 icons © Valve. This is a fan-made, non-commercial viewer.
