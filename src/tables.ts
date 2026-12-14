import { BOXES, type BoxName, GOLD, mulberry32, NAMES, type Name, Race, type RaceResult, type Racer, type Rules, shuffle, SILVER } from "./game.ts";
import { collect } from "./parallel.ts";
import RATINGS from "./ratings.json" with { type: "json" };
import { racerRows, type RacerRow, rowPoints } from "./results.ts";

/** Points `r` scored in `result`, if it was race `race` (0–3) of a game. */
export const points = (result: RaceResult, r: Racer, race: number) =>
  rowPoints({ gold: +(result.finishers[0] === r.seat), silver: +(result.finishers[1] === r.seat), bronze: r.bronze }, race);

export const trackFor = (race: number, box: BoxName = "base") => BOXES[box].tracks[race % 2];

/** "Race 1, Mild Mile (3/2)": race `race` (0–3), its track and chip values. */
export const raceTitle = (race: number, box: BoxName = "base") => `Race ${race + 1}, ${trackFor(race, box).name} (${GOLD[race]}/${SILVER[race]})`;

/** Options that can cross to a worker thread: plain data, no functions. */
export type Options = {
  n?: number;
  players?: number;
  rules?: Partial<Rules>;
  /** Ratings for racers that pick other racers (Twin, Egg, Mastermind, Copycat). */
  ratings?: Partial<Record<Name, number>>;
  /** Each earlier race's chance of 1st per racer, to draw earlier winners for Twin from. */
  earlier?: Partial<Record<Name, number>>[];
  /** Which batch of `n` races this is, so batches don't repeat each other's seeds. */
  batch?: number;
  /** Which box's racers, tracks and bronze to race with. */
  box?: BoxName;
};

/** One earlier winner per earlier race, drawn by chance of 1st, none of them in `lineup`. */
export function winners(earlier: Partial<Record<Name, number>>[], lineup: Name[], rng: () => number) {
  const ws: Name[] = [];
  for (const odds of earlier) {
    const xs = Object.entries(odds).filter(([name]) => !lineup.includes(name as Name) && !ws.includes(name as Name));
    let x = rng() * xs.reduce((s, [, p]) => s + p!, 0);
    const w = xs.find(([, p]) => (x -= p!) <= 0);
    if (w) ws.push(w[0] as Name);
  }
  return ws;
}

/**
 * Earlier winners for a race that stands for either race on its track: races 1 and 3 on the Mild
 * Mile (0 or 2 earlier races), or 2 and 4 on the Wild Wilds (1 or 3), drawn by `ratings.json`'s
 * chances of 1st. So Twin averages over the races it could be in.
 */
function standalone(race: number, lineup: Name[], rng: () => number) {
  const k = race % 2 + 2 * Math.floor(rng() * 2);
  const first = RATINGS.first as Record<Name, number[]>;
  return winners([0, 1, 2].slice(0, k).map((i) => Object.fromEntries(NAMES.map((name) => [name, first[name][i]]))), lineup, rng);
}

function race(o: Options, race: number, racers: Name[], rng: () => number) {
  const ratings = o.ratings;
  const box = BOXES[o.box ?? "base"];
  return new Race({
    racers,
    track: trackFor(race, o.box),
    rng,
    deck: box.names.filter((n) => !racers.includes(n)),
    supply: box.bronze,
    rules: o.rules,
    policy: ratings ? { rating: (name) => ratings[name] ?? 0 } : undefined,
    winners: o.earlier ? winners(o.earlier, racers, rng) : racers.includes("Twin") ? standalone(race, racers, rng) : [],
  }).run();
}

export function tableTask(r: number, o: Options, seed: number, n: number) {
  const rng = mulberry32(seed + 1000 * (o.batch ?? 0));
  const players = o.players ?? 5;
  return Array.from({ length: n }, () => {
    const lineup = shuffle([...BOXES[o.box ?? "base"].names], rng).slice(0, players);
    return racerRows(race(o, r, lineup, rng), lineup);
  });
}

/** A row per racer per race in race `r` (0–3), from random lineups. */
export const tableRows = (r: number, o: Options = {}) => collect<RacerRow>(import.meta.url, "tableTask", [r, o], o.n ?? 100000);

export function forcedTask(name: Name, r: number, o: Options, seed: number, n: number) {
  const rng = mulberry32(seed);
  const others = BOXES[o.box ?? "base"].names.filter((x) => x !== name);
  return Array.from({ length: n }, () => {
    const lineup = shuffle([name, ...shuffle(others, rng).slice(0, (o.players ?? 5) - 1)], rng);
    return racerRows(race(o, r, lineup, rng), lineup).filter((x) => x.racer === name);
  });
}

/** `name`'s row in each race of race `r` (0–3), racing in every race. */
export const forcedRows = (name: Name, r: number, o: Options = {}) => collect<RacerRow>(import.meta.url, "forcedTask", [name, r, o], o.n ?? 100000);
