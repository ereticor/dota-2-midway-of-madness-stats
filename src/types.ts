export type Stat = { avg: string; iqr: string[] };
export type RoundRow = {
  round: string;
  successAll: number | null;
  d0: number | null;
  d1: number | null;
  d2: number | null;
  stats: Record<string, Stat>;
};
export type Souvenir = {
  rank: number;
  name: string;
  runs: string;
  winRate: string;
  delta: string;
  lowSample: boolean;
  coreItems: string[];
  augment: string;
  /** Souvenir id in the current game data (names changed since the video). */
  key: string;
};
export type Pair = { souvenirs: string[]; keys: string[]; winRate: string; peakDamage: string; lowSample: boolean };
export type Augment = { augment: string; ability: string; winRate: string; picked: string; lowSample: boolean };
export type Ally = { hero: string; delta: string };
export type Gain = { value: string; round: string } | null;
export type ItemWinRate = {
  item: string;
  passed: string | null;
  purchased: string | null;
  gainLow: Gain;
  gainHigh: Gain;
  passVsBuy: string;
  pinVsPass: string;
};
export type Build = { info: string; levels: (string | null)[] };
export type Npc = { name: string; options: { choice: string; verdict: string; value: number | null }[] };
export type Hero = {
  key: string;
  name: string;
  winRate: number;
  games: string;
  sinceLaunch: string;
  rounds: RoundRow[];
  souvenirs: Souvenir[];
  pairs: Pair[];
  augments: Augment[];
  bestAllies: Ally[];
  worstAllies: Ally[];
  shop: {
    firstShop: { label: string; items: { item: string; when?: string }[] }[];
    skillBuild: Build | null;
    secondaryBuild: Build | null;
    itemWinRates: ItemWinRate[];
    antiques: string[];
    npcs: Npc[];
  };
  commentary: { t: number; text: string }[];
};
export type Tooltip = {
  stats: string[];
  abilities: { title: string; text: string; cooldown: string | null; mana: string | null }[];
  notes: string[];
  lore: string | null;
};
export type Item = {
  name: string;
  icon: string | null;
  cost?: number | null;
  /** First recipe's parts (game item keys). */
  components?: string[] | null;
  /** Every way to build it; scroll = gold for the recipe scroll (0 = none). */
  recipes?: { parts: string[]; scroll: number }[];
  usedIn?: string[];
  antique?: boolean;
  /** Item made for the event (antiques, hero items). */
  event?: boolean;
  /** False for items the game data marks as outside the mode. */
  inMode?: boolean;
  /** In the game files but not yet offered in the mode. */
  unreleased?: boolean;
  /** Heroes offered this event item, when only a few are. */
  owners?: string[] | null;
  tip?: Tooltip | null;
  /** What the video's data called it, when it differs. */
  videoName?: string;
};
export type Ability = { name: string; icon: string };
export type Part = { item: string; count: number };
export type Antique = {
  key: string;
  components: Part[];
  /** Other ways to build it. */
  alternatives: Part[][];
  scroll: number;
  cost: number | null;
  /** Heroes whose pool has it in the current game data. */
  heroes: string[];
  /** Heroes the video's antique sheet showed (null: not on the sheet). */
  videoHeroes: string[] | null;
  achievement: boolean;
  kind: 'final' | 'upgradable' | 'additional' | string;
  newSinceVideo: boolean;
};
export type GameSouvenir = {
  name: string;
  icon: string | null;
  desc: string;
  main: string[];
  flex: string[];
  exclusive: boolean;
  unused: boolean;
  upgrades: { name: string; stats: Record<string, string> }[];
};
export type GameHero = {
  key: string;
  name: string;
  attr: string;
  roles: string[];
  melee: boolean;
  starter: boolean;
  unlockCost: number;
  inVideo: boolean;
  antiques: string[];
  itemPool: string[];
  heroItems: string[];
  souvenirsMain: string[];
  souvenirsFlex: string[];
  abilities: string[];
  augments: { ability: string; options: string[][] }[];
};
export type Game = {
  meta: { patch: string; build: string; generated: string; sources: { name: string; url: string; used: string }[] };
  heroes: GameHero[];
  souvenirs: Record<string, GameSouvenir>;
  changes: {
    newHeroes: string[];
    newAntiques: string[];
    resolved: { item: string; videoName: string }[];
    poolChanges: { antique: string; added: string[]; removed: string[] }[];
    heroItems: string[];
    unreleased: string[];
    renamedSouvenirs: [string, string][];
  };
};
export type Guide = {
  video: { id: string; title: string; channel: string; uploadDate: string; url: string; description: string };
  chapters: { title: string; start: number; end: number; blocks: { t: number; img: string | null; text: string }[] }[];
};
export type WL = [number, number]; // [runs, wins]
export type Live = {
  meta: { source: string; since: string; updated: string; cursor: number; runs: number; minDuration: number; late: number };
  totals: { n: number; w: number; quits: number };
  heroes: Record<string, { n: number; w: number; dur: number; late: number; lateW: number; quits: number }>;
  days: Record<string, { n: number; w: number; heroes: Record<string, WL> }>;
  durations: Record<string, WL>;
  pairs: Record<string, WL>;
  trios: Record<string, WL>;
  ranks: Record<string, WL>;
  items: { runs: number; lateRuns: number; heroes: Record<string, { runs: number; lateRuns: number; items: Record<string, WL> }>; unknown: Record<string, number> };
  parsed: {
    pending: number[];
    done: number[];
    runs: number;
    heroes: Record<string, { runs: number; deaths: number; killers: Record<string, number> }>;
    killers: Record<string, number>;
    antiqueTimes: Record<string, { n: number; sum: number; w: number }>;
  };
};
export type Replays = {
  meta: { updated: string; runs: number; wins: number; days: number; first: string | null; last: string | null };
  deaths: [number, number, string, number, number, number][]; // x, y, hero, killer index, game time, won
  killerNames: string[];
  killers: Record<string, number>;
  heroKillers: Record<string, Record<string, number>>;
  souvenirs: Record<string, WL>;
  heroSouvenirs: Record<string, Record<string, WL>>;
  souvenirCount: Record<string, WL>;
  antiques: Record<string, { n: number; w: number; sum: number }>;
  progress: Record<string, { runs: number; wins: number; sum: number }>;
  modifiers: Record<string, WL>;
  abilities: Record<string, WL>;
  discovery: {
    gameEvents: Record<string, { n: number; runs: number; sample: string | null }>;
    rulesFields: Record<string, { changes: number; sample: unknown }>;
    eventClasses: string[];
  };
};
export type Data = {
  heroes: Hero[];
  items: Record<string, Item>;
  abilities: Record<string, Ability>;
  antiques: Antique[];
  guide: Guide;
  game: Game;
  live: Live | null;
  replays: Replays | null;
};
