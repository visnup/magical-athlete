import type { Name, Race, Racer } from "./game.ts";
import { landing, others, type Powers, rolled, swap } from "./racers.ts";

/** An index into `weights`, drawn in proportion to them. */
function draw(race: Race, weights: number[]) {
  let x = race.rng() * weights.reduce((s, w) => s + w, 0);
  return weights.findIndex((w) => (x -= w) < 0);
}

const opponentFirst = (me: Racer, qs: Racer[]) => qs.find((o) => o !== me && o.player !== me.player) ?? qs.find((o) => o !== me);

/**
 * Warps `qs` to `pos` at once, as Kraken does. None of them stops with each other or with `also`
 * (Fiddly details 2).
 */
export function warpAll(race: Race, qs: Racer[], pos: number, also: Racer[] = []) {
  const moved = qs.filter((q) => q.pos !== pos);
  for (const q of moved) {
    const b = race.blocker(q, pos);
    if (b) race.use(b[0], b[1]);
    race.say(`${q.name} warps ${q.pos} → ${b ? pos - 1 : pos}`);
    q.pos = b ? pos - 1 : pos;
  }
  for (const q of moved) race.arrive(q, [], [...qs, ...also]);
}

/** Le Saboteur turns `roller`'s main move backwards, once. */
function sabotage(race: Race, roller: Racer) {
  if (race.backward) return;
  const s = race.all().find(([o, p]) => p === "Le Saboteur" && o !== roller && race.active(o));
  if (s) race.use(s[0], s[1], () => (race.backward = true));
}

/** Stepdad's stepkid: the next racer to my left who isn't eliminated. */
function stepkid(race: Race, me: Racer) {
  const n = race.racers.length;
  for (let i = 1; i < n; i++) {
    const q = race.racers[(me.seat + i) % n];
    if (q.eliminated === null) return q;
  }
}

// The Second Wind expansion's cards, from the August 2026 rulebook (`rules/second-wind.pdf`): its
// flavor text, card (power name: text) and notes from pp. 24–27. Readings beyond those are ours,
// and follow them.
export const SECOND_WIND_RACERS: Partial<Record<Name, Powers>> = {
  /**
   * Bitten by a Wolfish-Enchantment-Reproducing Evil Mastication Orifice Utilized Toward Hunger.
   *
   * HUUAARRGGHHH!!!!: When I roll a 1 or 2 for my main move, I transform into a W.E.R.E.M.O.U.T.H.
   * who eliminates any racers I pass.
   *
   * I have a special piece. When I transform, replace me with it! I'm transformed for the entire
   * rest of the race. I transform before my move, so can immediately start eliminating racers.
   */
  "Bite Mark": {
    onRoll(race, me, roller, roll) {
      if (me === roller && roll >= 1 && roll <= 2 && !me.state.were) race.use(me, "Bite Mark", () => (me.state.were = true));
    },
    onPass(race, me, mover, passed) {
      if (mover !== me || !me.state.were) return;
      return () => {
        for (const q of passed) if (race.active(q)) race.use(me, "Bite Mark", () => race.eliminate(q));
      };
    },
  },

  /**
   * Bottom of his class at Loser Academy. Which is still bad.
   *
   * BLUNDERTRAIL: When I'm in last place, triple my main move roll. When I'm not, I move backwards
   * for my main move instead.
   *
   * I don't triple my backwards move. If there's ever a double reverse move situation, it's a
   * forward move!
   *
   * Tied for last counts as last, so the first turn triples. Modifiers lengthen a backward move.
   */
  "Blunderdog": {
    base: (race, me, _roll, base) => (race.last().includes(me) ? base * 3 : -base),
  },

  /**
   * She's from Boston.
   *
   * SLEIGHT OF PAW: Instead of rolling for my main move, I secretly set my die to any number. If
   * the player to my right guesses the number, I don't move.
   *
   * This doesn't count as a "roll" for the purposes of triggering powers.
   *
   * Both sides play the guessing game's equilibrium: Cheatah sets 4, 5 or 6 in proportion to 1/4,
   * 1/5 and 1/6, and the guesser guesses them 7/37, 13/37 and 17/37 of the time, so Cheatah moves
   * 120/37 ≈ 3.24 on average.
   */
  "Cheatah": {
    choose(race, me) {
      const set = 4 + draw(race, [15, 12, 10]);
      const right = race.racers[(me.seat + race.racers.length - 1) % race.racers.length];
      const guess = right.player === me.player ? 0 : 4 + draw(race, [7, 13, 17]);
      return set === guess ? 0 : set;
    },
    replaceMain(race, me) {
      const set: number = race.choose(me, "Cheatah");
      if (set) return set;
      race.use(me, "Cheatah");
      return true;
    },
  },

  /**
   * Banned from BoardGameGeek for too much truthtelling.
   *
   * BON MOTS: I can make racers ahead of me reroll their main move once per turn.
   *
   * After their own rerolls and before Dicemonger's, when the roll lands better than an average
   * one would.
   */
  "Critic": {
    choose: (race, me, roller: Racer, roll: number) =>
      roller.player !== me.player && landing(race, roller.pos + roll, 15) > rolled(race, roller.pos, 15),
    forcesReroll: (race, me, roller, roll) => roller.pos > me.pos && race.choose(me, "Critic", roller, roll),
  },

  /**
   * Has an EGO, just needs a Tony.
   *
   * QUELLE DRAMATIQUE!: If I'm in last place at the start of my turn, I swap spaces with the lead
   * racer. Otherwise, I swap with the last place racer.
   *
   * This counts as a warp. I never occupy the same space as a racer I switch places with: we
   * switch simultaneously. I pick if there are ties for lead and last place.
   *
   * Tied for last counts as last. I pick an opponent.
   */
  "Diva": {
    startTurn(race, me) {
      const last = race.last();
      const t = opponentFirst(me, last.includes(me) ? race.lead() : last);
      if (t && t.pos !== me.pos) race.use(me, "Diva", () => swap(race, me, t));
    },
  },

  /**
   * Nice sense of self you've got there. Be a shame if something happened to it.
   *
   * TAKE A DIVE: The racer who finishes 1st is eliminated instead. I get their power.
   *
   * The eliminated racer doesn't finish, so they don't get points or trigger powers like
   * Mastermind. I can't use powers that trigger outside of the race itself, like Re-Runner's. I can
   * use Kraken's power even if they already used it. If I finish first, I am indeed eliminated.
   *
   * Once a race: the next racer across takes 1st.
   */
  "Doppelgängster": {
    steals: (_race, me) => !me.state.stole && (me.state.stole = true),
  },

  /**
   * His eyeliner does the running for him.
   *
   * GLORPOR: I get -1 to my main move. When the race ends, I get 3 points if I'm not past the
   * second corner.
   *
   * Being on the 2nd corner is fine. I still get points if the Spoilsport cries foul.
   */
  "Gloth": {
    modify: (_race, me, mover) => (mover === me ? -1 : 0),
    endRace(race, me) {
      if (me.pos > race.track.corner2) return;
      me.uses++;
      race.say(`${me.name}: Gloth`);
      race.bronze(me, 3);
    },
  },

  /**
   * Observes a strict code of Pigvalry.
   *
   * PIGGYBACK: I start my race on a hog that gives +2 to its rider's main move. When a racer stops
   * on the hog's space, they take it.
   *
   * Yes I get two pieces. The hog isn't a racer for power triggering purposes, it just gives the +2
   * to its rider. A racer on a hog can be tripped. If the Understudy copies me, they should find a
   * suitable hog piece to ride on. And yes, someone can ride two hogs, if the Understudy copies me.
   * My power is a "before the race" power, so Doppelgängster doesn't get a hog.
   *
   * The hog leaves the race with its rider.
   */
  "Hog Knight": {
    beforeRace(_race, me) {
      me.state.rider = me.seat;
    },
    modify: (_race, me, mover) => (mover.seat === me.state.rider ? 2 : 0),
    onArrive(race, me, mover, at, together) {
      if (me.state.rider === undefined) return;
      const rider = race.racers[me.state.rider];
      if (mover === rider || !race.stays(mover, at) || !race.stays(rider, at)) return;
      if (together.includes(mover) && together.includes(rider)) return;
      return () => race.use(me, "Hog Knight", () => (me.state.rider = mover.seat));
    },
  },

  /**
   * Like a leaptoad, but wetter.
   *
   * BOIOIOING: When I end my turn 1 space behind a racer, I take an extra turn.
   *
   * A space with multiple racers counts.
   */
  "Hopfrog": {
    endTurn(race, me, mover) {
      if (mover === me && others(race, me, me.pos + 1).length) race.use(me, "Hopfrog", () => race.queue.unshift(me));
    },
  },

  /**
   * Not even from this game and still charges rent.
   *
   * MONOPOLIZE: When a racer stops on my space, they pay me 1 point. If they can't, they trip.
   *
   * My guests are allowed and encouraged to make change.
   *
   * Example, p. 16: Party Pooper's reroll moves them to Hotel's space. Party Pooper doesn't have
   * any points, so he trips!
   *
   * Not when we arrive together (Fiddly details 2).
   */
  "Hotel": {
    onArrive(race, me, mover, at, together) {
      if (mover === me || mover.player === me.player || !race.stays(mover, at) || me.pos !== at) return;
      if (together.includes(mover) && together.includes(me)) return;
      return () =>
        race.use(me, "Hotel", () => {
          if (race.points(mover.player) <= 0) return race.trip(mover);
          mover.bronze--;
          me.bronze++;
        });
    },
  },

  /**
   * Felled by daddy issues.
   *
   * FLIGHT RISK: I get +3 to my main move. If I roll a 6 for my main move, I'm eliminated.
   *
   * Example, p. 16: Party Pooper forces Icarus's 6 to be rerolled. He rerolls a 4, sending him
   * flying 7 spaces.
   */
  "Icarus": {
    modify: (_race, me, mover) => (mover === me ? 3 : 0),
    onRoll(race, me, roller, roll) {
      if (me !== roller || roll !== 6) return;
      race.use(me, "Icarus", () => race.eliminate(me));
      return true;
    },
  },

  /**
   * The leg of history is long but it trips towards justice.
   *
   * REGISLIDE: At the start of my turn, I can trip the lead racer.
   *
   * If there's a tie, I pick.
   *
   * An opponent tied for the lead, unless I lead alone.
   */
  "Kingtripper": {
    choose: (race, me) => race.lead().find((o) => o.player !== me.player && !o.tripped) ?? null,
    startTurn(race, me) {
      const lead = race.lead();
      if (lead.length === 1 && lead[0] === me) return;
      const t: Racer | null = race.choose(me, "Kingtripper");
      if (t) race.use(me, "Kingtripper", () => race.trip(t));
    },
  },

  /**
   * Probably delicious.
   *
   * GET OVER HERE: Once per race, at the start of my turn, I can warp all other racers to my space
   * and trip them.
   *
   * The racers warp simultaneously, so powers related to stopping on a space together don't
   * trigger.
   *
   * Once an opponent is 6 or more spaces ahead.
   */
  "Kraken": {
    choose: (race, me) => race.onTrack().some((o) => o.player !== me.player && o.pos - me.pos >= 6),
    startTurn(race, me) {
      if (me.state.used || !race.choose(me, "Kraken")) return;
      me.state.used = true;
      race.use(me, "Kraken", () => {
        const qs = race.byPriority().filter((o) => o !== me);
        warpAll(race, qs, me.pos, [me]);
        for (const q of qs) race.trip(q);
      });
    },
  },

  /**
   * If he offers you sausage, don't accept.
   *
   * TROIS REVOIR: When other racers roll a 3 for their main move, they move backwards instead.
   *
   * If there's ever a double reverse move, it's a forward move! If something else modifies how many
   * spaces a racer moves, they move backwards that amount, not just 3. Show-Off goes backwards their
   * entire amount if there's a 3 rolled at any point. If Mr. Dice Guy has a 3 in his results, he
   * moves backwards even if not using the 3. If a racer's power makes them do something special on
   * a 3 that isn't a move, my power doesn't trigger.
   */
  "Le Saboteur": {
    onRoll(race, me, roller, roll, skipped) {
      if (roller !== me && roll === 3 && !skipped && !race.backward) race.use(me, "Le Saboteur", () => (race.backward = true));
    },
  },

  /**
   * No relation.
   *
   * FLEXOMANCY: When I roll this for my main move… 1: I move 7. 2: The last place racer warps to
   * me. 3: I warp to another racer and trip them. 4: I move 4 and take an extra turn. 5: The lead
   * racer moves backwards 5. 6: I move 6 and trip any racers I pass.
   *
   * 2—If there's a tie, they all come simultaneously. 3—If more than one racer is on the space I
   * warp to, they all trip. 5—If there's a tie, all of them do.
   *
   * On 2, 3 and 5 I don't move. On 5 I move back too if I lead. On 3 I warp to the racer farthest
   * ahead, an opponent if tied.
   */
  "Magical Athlete": {
    choose: (race, me) => race.onTrack().filter((o) => o !== me).sort((a, b) => b.pos - a.pos || +(a.player === me.player) - +(b.player === me.player))[0] ?? null,
    onRoll(race, me, roller, roll, skipped) {
      if (roller !== me || skipped) return;
      const p = "Magical Athlete";
      if (roll === 2) {
        const ts = race.last().filter((o) => o !== me);
        race.use(me, p, () => warpAll(race, ts, me.pos));
        return true;
      }
      if (roll === 3) {
        const t: Racer | null = race.choose(me, p);
        race.use(me, p, () => {
          if (!t) return;
          const at = t.pos;
          race.warp(me, at);
          for (const q of race.at(at)) if (q !== me) race.trip(q);
        });
        return true;
      }
      if (roll === 5) {
        race.use(me, p, () => race.moveTogether(race.lead().map((q) => [q, -5])));
        return true;
      }
      if (roll === 4) race.use(me, p, () => race.queue.unshift(me));
      if (roll === 6) {
        race.use(me, p, () => (me.state.trample = true));
        race.afterMain.push(() => (me.state.trample = false));
      }
    },
    base: (_race, _me, roll, base) => (roll === 1 ? 7 : base),
    onPass(race, me, mover, passed) {
      if (mover === me && me.state.trample) return () => race.use(me, "Magical Athlete", () => passed.forEach((q) => race.trip(q)));
    },
  },

  /**
   * A nightmare for track maintenance.
   *
   * TUNNELIN': If there aren't any racers within 1 space of me, I can skip rolling for my main move
   * and move 6 instead.
   *
   * My power still counts as my main move.
   */
  "Mole": {
    choose: (race, me) => landing(race, me.pos + 6) >= rolled(race, me.pos),
    replaceMain: (race, me) =>
      !race.onTrack().some((o) => o !== me && Math.abs(o.pos - me.pos) <= 1) && race.choose(me, "Mole") ? 6 : false,
  },

  /**
   * Don't tell him about d20s, his budget's already shot.
   *
   * YES! MORE!: I roll all six dice for my main move and pick any number that was rolled more than
   * once.
   *
   * I borrow the dice from other players and always give them back when finished! If I roll one of
   * each number… I don't move. All the dice count as "rolled" for the purposes of triggering
   * powers.
   *
   * Each die goes through Stunner and Party Pooper. A reroll forgets the last roll's 3 for Le
   * Saboteur (Fiddly details 1).
   */
  "Mr. Dice Guy": {
    choose: (race, me, options: number[]) =>
      options.reduce((a, b) => (landing(race, me.pos + b, 15) >= landing(race, me.pos + a, 15) ? b : a)),
    roll(race, me) {
      race.backward = false;
      const dice = Array.from({ length: 6 }, () => race.d6(me));
      const options = [1, 2, 3, 4, 5, 6].filter((k) => dice.filter((d) => d === k).length > 1);
      race.use(me, "Mr. Dice Guy");
      if (dice.includes(3)) sabotage(race, me);
      return options.length ? race.choose(me, "Mr. Dice Guy", options) : 0;
    },
  },

  /**
   * Make sure to sign the guest book on your way in.
   *
   * GLOBSTER MASH: When I roll a 1 or 2 for my main move, I draw a racer card and get its power for
   * the rest of the race.
   *
   * I get the new racer powers before moving. I keep adding powers if I roll 1-2 multiple times. I
   * can't use powers that trigger outside of the race itself, like Re-Runner's. If someone copies
   * me, they don't get the powers I've added. If there's ever an irreconcilable conflict between
   * powers I have, e.g. Mr. Dice Guy and Cheatah, I pick.
   *
   * Never its "before my race" power. I still move the 1 or 2.
   */
  "Mush": {
    onRoll(race, me, roller, roll) {
      if (me !== roller || roll < 1 || roll > 2 || !race.deck.length) return;
      const card = race.deck[Math.floor(race.rng() * race.deck.length)];
      race.use(me, "Mush", () => {
        race.deck = race.deck.filter((n) => n !== card);
        race.gain(me, card, false);
      });
    },
  },

  /**
   * Revenge isn't just a dish best served cold. It's also a gal.
   *
   * GRUDGE MATCH: When other racers roll for their main move, I can roll too. If I roll the same, I
   * move that amount.
   *
   * They move, then I move.
   *
   * Every time: rolling is using my power, so Scoocher moves even when I miss, as with Genius.
   */
  "Nemesis": {
    onRoll(race, me, roller, roll) {
      if (roller === me || roll < 1) return;
      race.use(me, "Nemesis", () => {
        if (race.d6(me) === roll) race.afterMain.push(() => race.move(me, roll));
      });
    },
  },

  /**
   * His dad invented acceleration. And his mom is a finish line.
   *
   * HUGELY RICH: I start the race on the first corner of the track.
   *
   * Space 12, set there before the race rather than stopping there.
   */
  "Nepo Baby": {
    beforeRace(race, me) {
      me.pos = race.track.corner1;
    },
  },

  /**
   * File or directory is corrupted and unreadable (error code CMYK 1099)
   *
   * [VOID]: Racers ahead of me get -1 to their main move and have no powers.
   *
   * Racers that pass me during their move don't get the -1. Racers passing me lose their powers
   * immediately, so W.E.R.E.M.O.U.T.H. doesn't eliminate me. Powers that trigger outside of the
   * race itself, like Re-Runner's, still happen.
   *
   * Example, p. 16: Icarus moves right past Null. While Icarus is in front, it's like his card is
   * completely blank.
   */
  "Null": {
    modify: (_race, me, mover, start) => (mover !== me && start > me.pos ? -1 : 0),
  },

  /**
   * He's coming to get you, Barbara.
   *
   * SKULLDIGGERY: I get +1 to my main move for each racer ahead of me.
   *
   * Finished racers don't count.
   *
   * Ahead when my move starts.
   */
  "Overtaker": {
    modify: (race, me, mover, start) => (mover === me ? race.onTrack().filter((o) => o.pos > start).length : 0),
  },

  /**
   * They put an animal on a homeowners association and this happened.
   *
   * NOISE COMPLAINT: All sixes must be rerolled. When they are, I move 1.
   *
   * For all rolls, not just main moves.
   */
  "Party Pooper": {
    rerollsSixes: true,
  },

  /**
   * Whenever we make an ice level, oh boy.
   *
   * TUMMY TIME: Whenever a racer passes me, I trip. While I'm tripped, double my roll for my main
   * move instead of skipping it.
   *
   * I recover from tripping after my main move.
   */
  "Penguin": {
    rollsTripped: true,
    base: (race, _me, _roll, base) => (race.recovering ? base * 2 : base),
    onPass(race, me, mover, passed) {
      if (mover !== me && passed.includes(me)) return () => race.use(me, "Penguin", () => race.trip(me));
    },
  },

  /**
   * She's a lot of people's comfort watch.
   *
   * RUN IT BACK: After my first race, I race as an extra racer for my player in all remaining
   * races.
   *
   * You race with two racers after this: me and whoever else you choose. I set the order of my
   * racers when I reveal them for the race, then fully complete each turn before moving onto my
   * second racer.
   *
   * Nothing within a race, so it's a racer with no power here.
   */
  "Re-Runner": {},

  /**
   * A very stressful hang.
   *
   * GUYS, WATCH!: After I roll for my main move, I can keep rolling and adding each amount to my
   * move. If I ever roll the same or lower, I don't move.
   *
   * I do a single main move after I stop rolling, not after each roll.
   *
   * I roll again while that's worth more on average than stopping, which is after a 1, 2 or 3, and
   * stop once the move would finish or Le Saboteur has turned it backwards.
   */
  "Show-Off": {
    base(race, me, roll, base) {
      let total = base;
      let last = roll;
      const keepGoing = () => [1, 2, 3, 4, 5, 6].reduce((s, x) => s + (x > last ? total + x : 0), 0) / 6 > total;
      while (!race.backward && me.pos + total < race.track.length && keepGoing()) {
        const x = race.d6(me);
        race.use(me, "Show-Off");
        if (x <= last) return null;
        if (x === 3) sabotage(race, me);
        total += x;
        last = x;
      }
      return total;
    },
  },

  /**
   * Nothing goes with board games like monogamy.
   *
   * TWIN FLAME: Before my race, I pick any opposing racer. When I start my turn within 5 spaces of
   * them, I warp to their space.
   *
   * I can warp forward or backward.
   *
   * I pick the best-rated opponent.
   */
  "Soulmate": {
    choose: (race, me) =>
      race.racers.filter((o) => o.player !== me.player).reduce<Racer | null>((a, b) =>
        !a || race.policy.rating(b.name, race) > race.policy.rating(a.name, race) ? b : a, null),
    beforeRace(race, me) {
      const t: Racer | null = race.choose(me, "Soulmate");
      if (t) me.state.mate = t.seat;
    },
    startTurn(race, me) {
      if (me.state.mate === undefined) return;
      const t = race.racers[me.state.mate];
      if (race.active(t) && t.pos !== me.pos && Math.abs(t.pos - me.pos) <= 5) race.use(me, "Soulmate", () => race.warp(me, t.pos));
    },
  },

  /**
   * Summoned when an auctioneer read the Necronomicon.
   *
   * TERMINAL VELOCITY: I get +1 to my main move for each point my player has. I am eliminated if
   * I'm 4+ spaces in the lead at the start of my turn.
   */
  "Speed Demon": {
    modify: (race, me, mover) => (mover === me ? Math.max(0, race.points(me.player)) : 0),
    startTurn(race, me) {
      const rest = race.onTrack().filter((o) => o !== me);
      if (rest.length && me.pos - Math.max(...rest.map((o) => o.pos)) >= 4) race.use(me, "Speed Demon", () => race.eliminate(me));
    },
  },

  /**
   * We tried to leave him out, but he threw a tantrum.
   *
   * CRY FOUL: If all other racers are 5+ spaces ahead of me at the start of my turn, the race is
   * cancelled and I get 3 points.
   *
   * No one gets any points for 1st or 2nd, unless they've finished when this happens. If so, they
   * get their points. Put any unused 1st and 2nd chips back in the box.
   *
   * Racers who've finished count as ahead.
   */
  "Spoilsport": {
    startTurn(race, me) {
      const rest = race.racers.filter((o) => o !== me && o.eliminated === null);
      if (!rest.length || rest.some((o) => o.pos < me.pos + 5)) return;
      me.uses++;
      race.say(`${me.name}: Spoilsport`);
      race.bronze(me, 3);
      race.end();
    },
  },

  /**
   * He makes your mother very happy. And he's so good with the other racers.
   *
   * STEP UP: The racer to my left gets +2 to their main move. If they finish 1st, I get 3 points.
   *
   * If my stepkid is eliminated, I get a new stepkid. If you're playing a multi-racer variant, I
   * should be the leftmost racer (if possible) so I benefit another player's racer. If I finish or
   * am eliminated, my power stops. Sorry kid.
   *
   * To my left is next in turn order.
   */
  "Stepdad": {
    modify: (race, me, mover) => (mover !== me && mover === stepkid(race, me) ? 2 : 0),
    onFirst(race, me, winner) {
      if (winner !== me && winner === stepkid(race, me)) race.use(me, "Stepdad", () => race.bronze(me, 3));
    },
  },

  /**
   * There's nothing in the rulebook that says a banana can't be nude.
   *
   * EXHIBIT B: When I pass any number of racers during my main move, I get 1 point.
   *
   * I get 1 point regardless of how many racers I pass during the move. Nice try.
   */
  "Streaker": {
    onPass(race, me, mover, passed, main) {
      if (mover === me && main && passed.length) return () => race.use(me, "Streaker", () => race.bronze(me, 1));
    },
  },

  /**
   * Jealous?
   *
   * STOP TRAFFIC: Other racers within 1 space of me roll a 1 for all rolls.
   */
  "Stunner": {
    stuns: (_race, me, roller) => roller !== me && Math.abs(roller.pos - me.pos) <= 1,
  },

  /**
   * Comes from down under. And also up over.
   *
   * MARSWAPIAL: When I end my turn within 1 space of another racer, I can swap who controls which
   * racer: their player takes my card and I take theirs.
   *
   * Players fully trade racer cards! You each have different racers now. Racer tokens stay on the
   * same spaces of course. If there are multiple racers within a space, I pick. If I swap with
   * Mush, I get the powers too.
   *
   * Each player keeps the chips they already have. I swap for an opponent 1 space ahead.
   */
  "Switcharoo": {
    choose: (race, me) =>
      race.onTrack().find((o) => o.player !== me.player && o.pos === me.pos + 1) ?? null,
    endTurn(race, me, mover) {
      if (mover !== me) return;
      const t: Racer | null = race.choose(me, "Switcharoo");
      if (t) {
        race.use(me, "Switcharoo", () => {
          [me.player, t.player] = [t.player, me.player];
          [me.bronze, t.bronze] = [t.bronze, me.bronze];
        });
      }
    },
  },

  /**
   * Loves to talk attachment styles.
   *
   * REAR END: At the start of my turn, I can warp to the space behind the next racer ahead of me.
   *
   * I still take my main move after I warp.
   */
  "Tail": {
    choose: (race, me, to: number) => landing(race, to, 15) > me.pos,
    startTurn(race, me) {
      const ahead = race.onTrack().filter((o) => o.pos > me.pos);
      if (!ahead.length) return;
      const to = Math.min(...ahead.map((o) => o.pos)) - 1;
      if (to > me.pos && race.choose(me, "Tail", to)) race.use(me, "Tail", () => race.warp(me, to));
    },
  },

  /**
   * Pray you never meet The Sprinkler.
   *
   * POWER WASH: At the end of my turn, roll a die and trip every racer within that many spaces
   * ahead of me.
   */
  "The Hose": {
    endTurn(race, me, mover) {
      if (mover !== me) return;
      race.use(me, "The Hose", () => {
        const d = race.d6(me);
        for (const q of race.onTrack()) if (q.pos > me.pos && q.pos - me.pos <= d) race.trip(q);
      });
    },
  },

  /**
   * Her name looks great on a paper insert.
   *
   * THE METHOD: Before my race, I copy an opposing racer's power.
   *
   * I only copy racers in this race. I can copy another racer my player is using. I can't use
   * powers that trigger after the race, like Re-Runner's. I can use powers that trigger before the
   * race, like Egg's. If I copy Hog Knight, find a piece somewhere nearby to be the hog.
   *
   * The best-rated one, with its "before my race" power, as Egg and Twin get theirs.
   */
  "Understudy": {
    choose: (race, _me, options: Name[]) => race.best(options),
    beforeRace(race, me) {
      const options = race.racers.filter((o) => o !== me && o.name !== "Understudy").map((o) => o.name);
      if (options.length) race.gain(me, race.choose(me, "Understudy", options));
    },
  },
};
