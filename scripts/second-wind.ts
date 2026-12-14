import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { ALL, GOLD, MILD_MILE, mulberry32, type Name, Race, SECOND_WIND, shuffle, SILVER, TWISTY_TWIRL, WHIRLY_WORLD, WILD_WILDS } from "../src/game.ts";
import { collect } from "../src/parallel.ts";
import { averagesSql, parquet, query, racerRows, write } from "../src/results.ts";
import PREVIOUS from "../src/second-wind.json" with { type: "json" };
import { winners } from "../src/tables.ts";

// A game with both boxes races on each track once, in this order (Second Wind rulebook, p. 19).
const tracks = [MILD_MILE, WILD_WILDS, TWISTY_TWIRL, WHIRLY_WORLD];
const slugs = ["mild", "wild", "twisty", "whirly"];
type Ratings = Record<"points" | "first", Record<string, Record<string, number>>>;

/**
 * Races of 5 drawn from all 72 racers, base and Second Wind, as race `track` (0–3) of a game with
 * both boxes, a row per player: a Switcharoo's
 * player scores whatever racer it ends up controlling. Racers that pick racers go by `ratings`,
 * the previous run's points and chances of 1st in this dataset.
 */
export function task(track: number, ratings: Ratings, seed: number, n: number) {
  const rng = mulberry32(seed);
  const t = tracks[track];
  const points = ratings.points[t.name] ?? ratings.points[MILD_MILE.name];
  const first = ratings.first[t.name] ?? ratings.first[MILD_MILE.name];
  return Array.from({ length: n }, () => {
    const lineup = shuffle([...ALL], rng).slice(0, 5);
    // Twin's earlier winners, one from each track before this one.
    const earlier = tracks.slice(0, track).map((u) => ratings.first[u.name] ?? first);
    const result = new Race({
      racers: lineup,
      track: t,
      rng,
      deck: ALL.filter((x) => !lineup.includes(x)),
      winners: lineup.includes("Twin") ? winners(earlier, lineup, rng) : [],
      policy: {
        rating: (name) => points[name] ?? 0,
        choose: { Mastermind: (race) => race.racers.map((o) => o.name).reduce((a, b) => ((first[b] ?? 0) > (first[a] ?? 0) ? b : a)) },
      },
    }).run();
    return racerRows(result).map((row) => {
      const mine = result.racers.filter((r) => r.player === row.seat);
      return {
        ...row,
        gold: +mine.some((r) => result.finishers[0] === r.seat),
        silver: +mine.some((r) => result.finishers[1] === r.seat),
        bronze: mine.reduce((s, r) => s + r.bronze, 0),
      };
    });
  });
}

if (import.meta.main) {
  const { values: args } = parseArgs({ options: { n: { type: "string", default: "1000000" } } });
  const sets = slugs.map((s) => `second-wind-${s}-5p`);
  for (const [i, set] of sets.entries()) await write(set, await collect(import.meta.url, "task", [i, PREVIOUS], Number(args.n)));
  const rows = await Promise.all(sets.map((set, race) => query(averagesSql(race, parquet(set)))));
  const next: Ratings = { points: {}, first: {} };
  tracks.forEach((t, i) => {
    next.points[t.name] = Object.fromEntries(rows[i].map((r) => [r.racer, +r.points.toFixed(3)]));
    next.first[t.name] = Object.fromEntries(rows[i].map((r) => [r.racer, +r.first.toFixed(4)]));
  });
  writeFileSync(new URL("../src/second-wind.json", import.meta.url), JSON.stringify(next, null, 2) + "\n");

  const base = await Promise.all([0, 1].map((race) => query(averagesSql(race))));
  const sw = new Set<string>(SECOND_WIND);
  const all = rows[0].map((r) => ({ racer: r.racer as Name, points: rows.map((rs) => rs.find((w) => w.racer === r.racer)!.points as number) }));
  const total = (r: (typeof all)[number]) => r.points.reduce((s, p) => s + p, 0);
  all.sort((a, b) => total(b) - total(a));
  const fair = tracks.map((_, i) => `${((GOLD[i] + SILVER[i]) / 5).toFixed(2)} in race ${i + 1}`).join(", ");
  console.log(`Races of 5 from all ${ALL.length} racers as a game with both boxes; a fair share is ${fair}:\n`);
  console.log("| racer | race 1 | race 2 | race 3 | race 4 | against base racers only |\n| --- | --- | --- | --- | --- | --- |");
  for (const r of all) {
    const b = base.map((rs) => rs.find((x) => x.racer === r.racer)?.points);
    const vs = sw.has(r.racer) ? "" : `${b[0]!.toFixed(2)} / ${b[1]!.toFixed(2)}`;
    console.log(`| ${sw.has(r.racer) ? `**${r.racer}**` : r.racer} | ${r.points.map((p) => p.toFixed(2)).join(" | ")} | ${vs} |`);
  }
}
