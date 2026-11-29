import test from "node:test";
import assert from "node:assert/strict";
import { ROWS, GOAL_ROW, TICK_HZ, START, carsAt } from "./sim.mjs";
import { DIFFICULTIES, COUNTDOWN_TICKS, createRace, stepRace } from "./race.mjs";

const LIMIT = TICK_HZ * 90;

/** Run a race to its end with an optional player policy. */
function run(seed, difficulty, policy = () => null) {
  let r = createRace(seed, difficulty);
  let guard = 0;
  while (!r.winner && guard++ < LIMIT) r = stepRace(r, policy(r));
  return r;
}

test("both frogs race the same traffic", () => {
  // The whole premise. If the AI were handed its own world the comparison
  // would be meaningless, so this checks they are literally the same object
  // and that it is the one the seed describes.
  const r = createRace(7, "perfect");
  assert.equal(r.world.seed, 7);
  for (let row = 0; row < ROWS; row++) {
    assert.deepEqual(carsAt(r.world, row, 120), carsAt(r.player.world, row, 120));
    assert.deepEqual(carsAt(r.world, row, 120), carsAt(r.ai.world, row, 120));
  }
});

test("nobody moves during the countdown, but the traffic does", () => {
  let r = createRace(3, "perfect");
  const before = carsAt(r.world, 1, 0);
  for (let i = 0; i < COUNTDOWN_TICKS; i++) {
    r = stepRace(r, "up");
    assert.equal(r.player.row, START.row, `player moved at tick ${r.tick}`);
    assert.equal(r.ai.row, START.row, `ai moved at tick ${r.tick}`);
    assert.equal(r.racing, false);
  }
  assert.notDeepEqual(carsAt(r.world, 1, r.tick), before, "traffic was frozen too");
  assert.equal(r.countdown, 0);
  r = stepRace(r, null);
  assert.equal(r.racing, true, "the race never started");
});

test("the perfect AI never dies and always gets there", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const r = run(seed, "perfect");
    assert.equal(r.ai.deaths, 0, `seed ${seed}: the perfect AI died`);
    assert.equal(r.winner, "ai", `seed ${seed}: unopposed, the AI should win`);
    assert.equal(r.ai.row, GOAL_ROW);
    assert.ok(r.finished.ai !== null, `seed ${seed}: no finish tick recorded`);
  }
});

test("more lookahead is a faster crossing", () => {
  // This is what makes the difficulty levels honest: they are not a fudge
  // factor, they are how far into the future the search is allowed to see.
  const mean = (d) => {
    let total = 0;
    let n = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const r = run(seed, d);
      if (r.finished.ai !== null) {
        total += r.finished.ai;
        n++;
      }
    }
    return total / n;
  };
  const cautious = mean("cautious");
  const sharp = mean("sharp");
  const perfect = mean("perfect");
  assert.ok(sharp < cautious, `sharp ${sharp} was not faster than cautious ${cautious}`);
  assert.ok(perfect < sharp, `perfect ${perfect} was not faster than sharp ${sharp}`);
});

test("a short-sighted AI can die, and carries on racing when it does", () => {
  let died = 0;
  let finished = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const r = run(seed, "cautious");
    if (r.ai.deaths > 0) died++;
    if (r.ai.row === GOAL_ROW) finished++;
  }
  assert.ok(died > 0, "a 4-move horizon should sometimes be fatal");
  assert.equal(finished, 40, "every race should still finish");
});

test("exactly one winner, and it is whoever touched the bank first", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const r = run(seed, "sharp", () => "up");
    assert.ok(["player", "ai", "tie"].includes(r.winner), `seed ${seed}: ${r.winner}`);
    const { player, ai } = r.finished;
    if (r.winner === "player") assert.ok(player !== null && (ai === null || player < ai));
    if (r.winner === "ai") assert.ok(ai !== null && (player === null || ai < player));
    if (r.winner === "tie") assert.equal(player, ai);
  }
});

test("the race stops accepting input once it is over", () => {
  let r = run(5, "perfect");
  const frozen = { row: r.player.row, col: r.player.col, tick: r.tick };
  for (let i = 0; i < 40; i++) r = stepRace(r, "up");
  assert.equal(r.player.row, frozen.row, "the player kept moving after the finish");
  assert.equal(r.tick, frozen.tick, "the clock kept running after the finish");
});

test("the same seed and the same inputs give the same race", () => {
  const script = (r) => (r.tick % 13 === 0 ? "up" : r.tick % 29 === 0 ? "left" : null);
  for (const seed of [2, 14, 31]) {
    const a = run(seed, "sharp", script);
    const b = run(seed, "sharp", script);
    assert.equal(a.winner, b.winner, `seed ${seed} diverged on the winner`);
    assert.equal(a.tick, b.tick, `seed ${seed} diverged on length`);
    assert.deepEqual(a.finished, b.finished);
    assert.equal(a.ai.deaths, b.ai.deaths);
    assert.equal(a.player.deaths, b.player.deaths);
  }
});

test("the drawn route is the route the AI actually takes", () => {
  // The ribbon on screen has to be the plan itself, not an illustration of
  // one. Sampling starts before the lights change, because the first move
  // lands on the same tick the race begins and a later start would miss the
  // frog ever standing on the kerb.
  let r = createRace(9, "perfect");
  const path = [];
  const mark = () => {
    const at = `${r.ai.row},${r.ai.col}`;
    if (path[path.length - 1] !== at) path.push(at);
  };
  let routeAtStart = null;
  while (!r.winner) {
    mark();
    r = stepRace(r, null);
    if (!routeAtStart && r.aiRouteAtStart.length) routeAtStart = r.aiRouteAtStart;
  }
  mark();

  assert.ok(routeAtStart && routeAtStart.length > 1, "no route to draw");
  assert.equal(routeAtStart[0].row, START.row);
  assert.equal(routeAtStart[0].col, START.col);
  assert.equal(routeAtStart[routeAtStart.length - 1].row, GOAL_ROW);
  // Not merely "every planned cell was visited" — the same cells, in the same
  // order, with nothing extra in between.
  assert.deepEqual(path, routeAtStart.map((c) => `${c.row},${c.col}`));
});

test("difficulties are declared with the horizon that defines them", () => {
  const keys = Object.keys(DIFFICULTIES);
  assert.ok(keys.includes("cautious") && keys.includes("sharp") && keys.includes("perfect"));
  let last = 0;
  for (const k of keys) {
    const d = DIFFICULTIES[k];
    assert.ok(typeof d.label === "string" && d.label.length > 0, `${k} has no label`);
    assert.ok(d.horizon > last, `${k} horizon ${d.horizon} does not exceed ${last}`);
    last = d.horizon;
    // A horizon is only meaningful if it is also stated in seconds, since that
    // is the thing a player can actually feel.
    assert.ok(Math.abs(d.seconds - d.horizon / TICK_HZ) < 0.01, `${k} seconds wrong`);
  }
});
