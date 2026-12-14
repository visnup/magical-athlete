import assert from "node:assert/strict";
import { test } from "node:test";
import { type Name, type Race, type RaceOptions, type Track, TWISTY_TWIRL, WHIRLY_WORLD } from "./game.ts";
import { setup } from "./setup.ts";
import { type Twist, TWISTS } from "./twists.ts";

const positions = (race: Race) => race.racers.map((r) => r.pos);

// Twin, Egg and Mastermind do nothing once a race is under way without a prediction.
const blanks: Name[] = ["Twin", "Egg", "Mastermind"];

test("Whirl: when a racer stops on a space with a whirl, they warp to the other end", () => {
  const race = setup(blanks, [0, 2, 10], [4, 4], { track: WHIRLY_WORLD });
  race.turn(race.racers[0]);
  race.turn(race.racers[1]);
  assert.deepEqual(positions(race), [6, 4, 10]);
});

test("Whirl: passing over a whirl does nothing", () => {
  const race = setup(blanks, [3, 0, 10], [2], { track: WHIRLY_WORLD });
  race.turn(race.racers[0]);
  assert.deepEqual(positions(race), [5, 0, 10]);
});

test("Twist: only the first racer to pass through draws a card", () => {
  const race = setup(blanks, [10, 12, 0], [5, 3], { track: TWISTY_TWIRL, twists: ["Roast Chicken on the Ground!", "Season Finale!"] });
  race.turn(race.racers[0]);
  assert.equal(race.racers[2].pos, 7);
  race.turn(race.racers[1]);
  assert.equal(race.twists!.finale, false);
});

/** `blanks` at `pos` on the Twisty Twirl, the first passing through the twist with `card`. */
function twist(card: Twist, pos: number[], dice: number[] = [], names = blanks, o: Partial<RaceOptions> = {}) {
  const race = setup(names, pos, [4, ...dice], { track: TWISTY_TWIRL, twists: [card], ...o });
  race.turn(race.racers[0]);
  return race;
}

const cards: Record<Twist, () => void> = {
  "Alchemy Lab Containment Breach!"() {
    // Put the W.E.R.E.M.O.U.T.H. on the Start. Roll for its move after every turn. Any racer it
    // passes is eliminated.
    let race = twist("Alchemy Lab Containment Breach!", [10, 1, 3], [3]);
    race.twists!.afterTurn(race);
    assert.notEqual(race.racers[1].eliminated, null);
    assert.equal(race.racers[2].eliminated, null);
    // If someone is racing as Bite Mark, they still race as the W.E.R.E.M.O.U.T.H., but go back to
    // the Start.
    race = twist("Alchemy Lab Containment Breach!", [10, 8, 3], [4], ["Twin", "Bite Mark", "Egg"]);
    assert.equal(race.racers[1].pos, 0);
    race.twists!.afterTurn(race);
    assert.equal(race.racers[1].pos, 4);
    assert.notEqual(race.racers[2].eliminated, null);
  },
  "Bonkbug Infestation at the Finish Line!"() {
    // When a racer stops on one of the last 2 spaces, they move backwards 5.
    const race = twist("Bonkbug Infestation at the Finish Line!", [10, 24, 0], [4]);
    race.turn(race.racers[1]);
    assert.equal(race.racers[1].pos, 23);
  },
  "The Conveyor Belt is On!"() {
    // Warp all racers to one space after Start. Everybody gets +3 to their main move.
    const race = twist("The Conveyor Belt is On!", [10, 5, 0], [2]);
    assert.deepEqual(positions(race), [1, 1, 1]);
    race.turn(race.racers[1]);
    assert.equal(race.racers[1].pos, 6);
  },
  "Curse Wands for Everyone!"() {
    // After each player's turn, they roll a die. Skip that many players in turn order. Players that
    // are finished still roll for skipping.
    const race = twist("Curse Wands for Everyone!", [10, 5, 0], [1, 1]);
    race.racers[2].place = 1;
    assert.equal(race.twists!.next(race, race.racers[0]), 1);
  },
  "The Fans Demand Chaos!"() {
    // Draw 2 twist cards and do both in order.
    const race = setup(blanks, [10, 5, 0], [4], { track: TWISTY_TWIRL, twists: ["The Fans Demand Chaos!", "Season Finale!", "Curse Wands for Everyone!"] });
    race.turn(race.racers[0]);
    assert.equal(race.twists!.finale, true);
    assert.equal(race.twists!.wands, true);
  },
  "Mirror World Theory Confirmed!"() {
    // Reverse the direction of the race. Racers on the Start finish, in turn order.
    const race = twist("Mirror World Theory Confirmed!", [10, 5, 0]);
    assert.deepEqual(positions(race), [16, 25, 30]);
    assert.equal(race.racers[2].place, 1);
    assert.equal(race.track.corner1, 15);
  },
  "No Running by the Scrying Pool!"() {
    // Any racer that moves 6+ spaces for their main move is eliminated instead.
    const race = twist("No Running by the Scrying Pool!", [10, 5, 0], [6, 5]);
    race.turn(race.racers[1]);
    assert.notEqual(race.racers[1].eliminated, null);
    race.turn(race.racers[2]);
    assert.equal(race.racers[2].pos, 5);
  },
  "The Piñata is Leaking!"() {
    // Put a point chip on every empty space after the first corner. When a racer stops on a space
    // with one, they take it.
    const race = twist("The Piñata is Leaking!", [10, 20, 0], [2, 2]);
    assert.equal(race.twists!.chips.size, 15);
    race.turn(race.racers[1]);
    assert.equal(race.racers[1].bronze, 1);
    race.turn(race.racers[0]);
    assert.equal(race.racers[0].bronze, 1);
  },
  "Randomness has Randomly Ceased!"() {
    // All players roll their die: that's what they roll for anything for the rest of the race.
    const race = twist("Randomness has Randomly Ceased!", [10, 5, 0], [1, 2, 3, 6]);
    race.turn(race.racers[1]);
    race.turn(race.racers[1]);
    assert.equal(race.racers[1].pos, 9);
  },
  "Roast Chicken on the Ground!"() {
    // Move the last place racer 7. If multiple racers are in last place, they all move.
    const race = twist("Roast Chicken on the Ground!", [10, 0, 0]);
    assert.deepEqual(positions(race), [14, 7, 7]);
  },
  "Season Finale!"() {
    // The racers who finish 1st and 2nd race one-on-one to win both trophies. They start on the
    // second corner and 1st place goes first.
    const race = twist("Season Finale!", [10, 27, 26], [3, 4, 1, 6, 1, 6, 1, 6]);
    const result = race.race(race.racers[1]);
    assert.deepEqual(result.finishers, [2, 2]);
  },
  "Swap Meet!"() {
    // All players draw a new racer and can swap it with their current one, on the same space.
    const race = twist("Swap Meet!", [10, 5, 0], [], blanks, { policy: { rating: (name) => +!blanks.includes(name) } });
    assert.ok(race.racers.every((r) => !blanks.includes(r.name)));
    assert.deepEqual(positions(race), [14, 5, 0]);
  },
  "You Tromped on a Time Imp!"() {
    // The racer that triggered this is eliminated.
    const race = twist("You Tromped on a Time Imp!", [10, 5, 0]);
    assert.notEqual(race.racers[0].eliminated, null);
  },
};

for (const card of TWISTS) test(card, cards[card]);

test("Whirl: a whirl that leads back to itself completes the loop once, then stops", () => {
  const track: Track = { ...WHIRLY_WORLD, spaces: { 2: { whirl: 10 }, 10: { whirl: 2, arrow: -8 } } };
  const race = setup(blanks, [0, 20, 20], [2], { track });
  race.turn(race.racers[0]);
  assert.ok(race.loops > 0);
});
