import { Race, type Racer, type Track } from "./game.ts";
import { warpAll } from "./second-wind.ts";

export const TWISTS = [
  "Alchemy Lab Containment Breach!",
  "Bonkbug Infestation at the Finish Line!",
  "The Conveyor Belt is On!",
  "Curse Wands for Everyone!",
  "The Fans Demand Chaos!",
  "Mirror World Theory Confirmed!",
  "No Running by the Scrying Pool!",
  "The Piñata is Leaking!",
  "Randomness has Randomly Ceased!",
  "Roast Chicken on the Ground!",
  "Season Finale!",
  "Swap Meet!",
  "You Tromped on a Time Imp!",
] as const;
export type Twist = (typeof TWISTS)[number];

/**
 * Twisty Twirl's twist cards, from the Second Wind rulebook, p. 22: "When the first racer passes
 * through the twist, draw a twist card and do what it says! Only one twist card gets drawn each race
 * (unless a card tells you otherwise)." Each card's text and its notes from p. 28 are quoted, then
 * our reading. A racer passes through by moving onto or over space 14, forward. Twists are track
 * powers, so they resolve before racer powers.
 */
const CARDS: Record<Twist, (race: Race, r: Racer, t: Twists) => void> = {
  /**
   * Put the W.E.R.E.M.O.U.T.H. on the Start. Roll for its move after every turn. Any racer it
   * passes is eliminated.
   *
   * If someone is racing as Bite Mark, they still race as the W.E.R.E.M.O.U.T.H., but go back to the
   * Start and will move more often. I can cross the finish line, but don't place or get points
   * (unless I'm controlled by a Bite Mark player).
   *
   * Bite Mark warps to the Start transformed, and moves its roll after every turn as well as taking
   * its own.
   */
  "Alchemy Lab Containment Breach!"(race, _, t) {
    const b = race.onTrack().find((q) => q.name === "Bite Mark");
    if (!b) {
      t.were = 0;
      return;
    }
    b.state.were = true;
    t.biter = b.seat;
    race.warp(b, 0);
  },
  /** When a racer stops on one of the last 2 spaces, they move backwards 5. */
  "Bonkbug Infestation at the Finish Line!"(_, __, t) {
    t.bonk = true;
  },
  /** Warp all racers to one space after Start. Everybody gets +3 to their main move. */
  "The Conveyor Belt is On!"(race, _, t) {
    warpAll(race, race.onTrack(), 1);
    t.boost += 3;
  },
  /**
   * After each player's turn, they roll a die. Skip that many players in turn order.
   *
   * Players and racers that are finished or eliminated are still included in counting and still
   * roll for skipping. If players have multiple racers, roll for each of course.
   */
  "Curse Wands for Everyone!"(_, __, t) {
    t.wands = true;
  },
  /** Draw 2 twist cards and do both in order. */
  "The Fans Demand Chaos!"(race, r, t) {
    t.draw(race, r);
    t.draw(race, r);
  },
  /**
   * Reverse the direction of the race.
   *
   * If multiple racers are on the Start when this happens, turn order determines the finish order,
   * e.g. the player closest in turn order would win!
   *
   * Space k becomes 30 - k, so racers on the Start cross the finish, starting with the current
   * player and going clockwise.
   */
  "Mirror World Theory Confirmed!"(race, _, t) {
    const track = race.track;
    const n = track.length;
    const flip = (k: number) => n - k;
    race.track = {
      ...track,
      corner1: flip(track.corner2),
      corner2: flip(track.corner1),
      twist: track.twist === undefined ? undefined : flip(track.twist),
      spaces: Object.fromEntries(
        Object.entries(track.spaces).map(([k, s]) => [
          flip(+k),
          { ...s, ...(s.arrow && { arrow: -s.arrow }), ...(s.whirl !== undefined && { whirl: flip(s.whirl) }) },
        ]),
      ),
    };
    t.chips = new Set([...t.chips].map(flip));
    if (t.were !== null) t.were = t.were === 0 ? null : flip(t.were);
    const start = race.byPriority().filter((q) => q.pos === 0);
    for (const q of race.onTrack()) q.pos = flip(q.pos);
    race.say("the race reverses");
    for (const q of start) if (race.active(q)) race.finish(q);
  },
  /** Any racer that moves 6+ spaces for their main move is eliminated instead. */
  "No Running by the Scrying Pool!"(_, __, t) {
    t.scrying = true;
  },
  /**
   * Put a point chip on every empty space after the first corner. When a racer stops on a space
   * with one, they take it.
   *
   * One-point bronze chips from the box, while they last.
   */
  "The Piñata is Leaking!"(race, _, t) {
    for (let k = race.track.corner1 + 1; k < race.track.length && race.supply > 0; k++) {
      if (race.at(k).length) continue;
      race.supply--;
      t.chips.add(k);
    }
  },
  /**
   * All players roll their die: that's what they roll for anything for the rest of the race.
   *
   * Twists are technically a track power, so these happen before racer powers, so racers like
   * Stunner would still change these to a 1, for example.
   */
  "Randomness has Randomly Ceased!"(race, _, t) {
    t.fixed = new Map(race.racers.map((q) => [q.seat, race.draw()]));
  },
  /**
   * Move the last place racer 7.
   *
   * If multiple racers are in last place, they all get the bonus. They move simultaneously, if it
   * matters.
   */
  "Roast Chicken on the Ground!"(race) {
    race.moveTogether(race.last().map((q) => [q, 7]));
  },
  /**
   * The racers who finish 1st and 2nd race one-on-one to win both trophies. They start on the
   * second corner and 1st place goes first.
   *
   * This counts as a new race, just quicker. So powers like Nepo Baby still trigger. Any points
   * gotten by other racers that weren't 1st or 2nd chips stay with those racers.
   *
   * The winner takes both the gold and the silver. Nepo Baby's start puts it back on the first
   * corner, behind the second.
   */
  "Season Finale!"(_, __, t) {
    t.finale = true;
  },
  /**
   * All players draw a new racer and can swap it with their current one.
   *
   * The decision is simultaneous. If you swap, your new racer starts at the same space as the old
   * racer. Start of race powers do not happen, though end of race powers could!
   *
   * Racers still on the track draw, and swap for a better-rated racer.
   */
  "Swap Meet!"(race) {
    const offers = race.byPriority().map((q) => {
      const card = race.deck[Math.floor(race.rng() * race.deck.length)];
      race.deck = race.deck.filter((n) => n !== card);
      return [q, card] as const;
    });
    for (const [q, card] of offers) {
      if (!card || race.policy.rating(card, race) <= race.policy.rating(q.name, race)) continue;
      race.say(`${q.name} swaps for ${card}`);
      Object.assign(q, { name: card, copied: [], state: {}, tripped: false });
    }
    race.hooks.clear();
    race.copying = race.nulling = undefined;
  },
  /**
   * The racer that triggered this is eliminated, but participates in the next race as an extra
   * racer for their player.
   *
   * If Mush triggered this, they start with all the powers they had when they were eliminated.
   *
   * Races here stand alone, so the extra racer never runs.
   */
  "You Tromped on a Time Imp!"(race, r) {
    if (race.active(r)) race.eliminate(r);
  },
};

/** The twist cards of one race: the deck, and what the drawn ones changed. */
export class Twists {
  deck: Twist[] = [...TWISTS];
  triggered = false;
  /** Added to every main move (The Conveyor Belt). */
  boost = 0;
  bonk = false;
  scrying = false;
  wands = false;
  finale = false;
  /** Spaces with a Piñata chip. */
  chips = new Set<number>();
  /** Each seat's roll for the rest of the race (Randomness has Randomly Ceased). */
  fixed: Map<number, number> | null = null;
  /** The W.E.R.E.M.O.U.T.H.'s space while it's on the track, when no Bite Mark is racing. */
  were: number | null = null;
  /** A Bite Mark racing as the W.E.R.E.M.O.U.T.H. */
  biter: number | null = null;

  /** The track the race started on, for Season Finale. */
  course: Track;
  /** Cards to draw first, in order. */
  scripted: Twist[];

  constructor(course: Track, scripted: Twist[] = []) {
    this.course = course;
    this.scripted = [...scripted];
  }

  clone(): Twists {
    const c: Twists = Object.assign(Object.create(Twists.prototype), this);
    c.deck = [...this.deck];
    c.scripted = [...this.scripted];
    c.chips = new Set(this.chips);
    c.fixed = this.fixed && new Map(this.fixed);
    return c;
  }

  /** Draws a twist card for `r`, who passed through the twist, and does it. */
  draw(race: Race, r: Racer) {
    this.triggered = true;
    const next = this.scripted.shift();
    const i = next ? this.deck.indexOf(next) : Math.floor(race.rng() * this.deck.length);
    const [card] = this.deck.splice(i, 1);
    if (!card) return;
    race.say(`twist: ${card}`);
    CARDS[card](race, r, this);
  }

  /** Track effects of the cards for `r` stopping on `at`. */
  arrive(race: Race, r: Racer, at: number) {
    if (this.chips.delete(at)) r.bronze++;
    if (this.bonk && at >= race.track.length - 2) race.once(`${r.seat}:bonk`, () => race.move(r, -5));
  }

  afterTurn(race: Race) {
    const b = this.biter === null ? null : race.racers[this.biter];
    if (b && race.active(b)) race.move(b, race.d6(b));
    if (this.were === null) return;
    const n = race.track.length;
    const from = this.were;
    const to = from + race.d6();
    race.say(`W.E.R.E.M.O.U.T.H. moves ${from} → ${Math.min(to, n)}`);
    this.were = to >= n ? null : to;
    for (const q of race.onTrack()) if (q.pos > from && (to >= n || q.pos < to)) race.eliminate(q);
  }

  /** The seat to go next after `r`'s turn, with Curse Wands. */
  next(race: Race, r: Racer) {
    const n = race.racers.length;
    let seat = r.seat;
    if (!race.onTrack().length) return seat;
    // With Randomness has Randomly Ceased, finished seats can skip to each other forever: a loop
    // completed once, then play goes on clockwise.
    const seen = new Set<number>();
    let q = r;
    do {
      seat = (seat + 1 + race.d6(q)) % n;
      q = race.racers[seat];
      // A roll can end the race: Mush rolling as Party Pooper and Doppelgängster.
      if (!race.onTrack().length) return seat;
      if (seen.has(seat)) {
        while (!race.active(race.racers[seat])) seat = (seat + 1) % n;
        return seat;
      }
      seen.add(seat);
    } while (!race.active(q));
    return seat;
  }

  /** Season Finale, once the race is over. */
  end(race: Race) {
    if (!this.finale || race.finishers.length < 2) return;
    const [a, b] = race.finishers;
    if (a === b) return;
    const finale = new Race({
      racers: [a.name, b.name],
      players: [a.player, b.player],
      track: this.course,
      rng: race.rng,
      dice: race.dice,
      policy: race.policy,
      winners: race.winners,
      deck: race.deck,
      bank: race.bank,
      supply: race.supply,
      rules: race.rules,
      log: !!race.log,
    });
    for (const q of finale.racers) q.pos = this.course.corner2;
    race.say("— season finale");
    finale.run();
    race.log?.push(...finale.log!);
    race.deck = finale.deck;
    race.supply = finale.supply;
    race.dice = finale.dice;
    a.bronze += finale.racers[0].bronze;
    b.bronze += finale.racers[1].bronze;
    const w = finale.finishers[0];
    if (!w) return;
    const [winner, loser] = w.seat === 0 ? [a, b] : [b, a];
    race.finishers = [winner, winner];
    winner.place = 1;
    loser.place = 2;
  }
}
