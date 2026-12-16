import test from "node:test";
import assert from "node:assert/strict";
import {
  COLS, ROWS, GOAL_ROW, TICK_HZ, MOVE_TICKS, START, SAFE_ROWS, ROADS,
  carsAt, blocked, hopKills, makeWorld,
} from "./sim.mjs";
import { DIFFICULTIES, RACE_ROAD, COUNTDOWN_TICKS, createRace, stepRace } from "./race.mjs";

const LIMIT = TICK_HZ * 90;

/** Run a race to its end with an optional player policy. */
function run(seed, difficulty, policy = () => null, opts = {}) {
  let r = createRace(seed, difficulty, opts);
  let guard = 0;
  while (!r.winner && guard++ < LIMIT) r = stepRace(r, policy(r));
  return r;
}

test("both frogs race the same traffic", () => {
  // The whole premise. If the AI were handed its own world the comparison
  // would be meaningless, so this checks they are literally the same object
  // and that it is the one the seed describes.
  const r = createRace(7, "hard");
  assert.equal(r.world.seed, 7);
  for (let row = 0; row < ROWS; row++) {
    assert.deepEqual(carsAt(r.world, row, 120), carsAt(r.player.world, row, 120));
    assert.deepEqual(carsAt(r.world, row, 120), carsAt(r.ai.world, row, 120));
  }
});

test("nobody moves during the countdown, but the traffic does", () => {
  let r = createRace(3, "hard");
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

test("the hard-mode AI never dies and always gets there", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const r = run(seed, "hard");
    assert.equal(r.ai.deaths, 0, `seed ${seed}: the hard-mode AI died`);
    assert.equal(r.winner, "ai", `seed ${seed}: unopposed, the AI should win`);
    assert.equal(r.ai.row, GOAL_ROW);
    assert.ok(r.finished.ai !== null, `seed ${seed}: no finish tick recorded`);
  }
});

test("more lookahead is a faster crossing, on one road", () => {
  // Half of what makes the difficulty levels honest: the opponent is not
  // handed a fudge factor, it is handed a horizon. The road is pinned to hard
  // for all three, because a difficulty changes the traffic as well and
  // timing three searches against three different roads would compare nothing.
  const mean = (horizon) => {
    let total = 0;
    let n = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const r = run(seed, "hard", () => null, { horizon, road: ROADS.hard });
      if (r.finished.ai !== null) {
        total += r.finished.ai;
        n++;
      }
    }
    return total / n;
  };
  const short = mean(45);
  const mid = mean(150);
  const full = mean(2700);
  assert.ok(mid < short, `150 ticks (${mid}) was not faster than 45 (${short})`);
  assert.ok(full < mid, `a full solve (${full}) was not faster than 150 ticks (${mid})`);
});

test("the easier road gives a frog more time to react", () => {
  // The other half of the ladder, and measured as the thing a player feels
  // rather than as the clock. Optimal crossing time is the wrong measure: easy
  // mode's traffic is slower, so its pattern takes longer to come round and an
  // optimal solver is actually a little SLOWER on it than on medium. That is
  // not difficulty, it is just a longer wait.
  //
  // What difficulty means here is how long a frog standing in a gap has before
  // the gap closes. Nothing sets that number directly -- it falls out of the
  // speeds, the car lengths and the gap allocator together -- so this is a
  // claim about the road, not a restatement of the constants.
  const measure = (road) => {
    let lethal = 0;
    let cells = 0;
    let grace = 0;
    let graceN = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const world = makeWorld(seed, road);
      for (let tick = 0; tick < 420; tick += 7) {
        for (let row = 0; row < ROWS; row++) {
          if (SAFE_ROWS.has(row)) continue;
          for (let col = 0; col < COLS; col++) {
            cells++;
            if (blocked(world, row, col, tick)) {
              lethal++;
              continue;
            }
            let t = 0;
            while (t < 240 && !blocked(world, row, col, tick + t)) t++;
            grace += t;
            graceN++;
          }
        }
      }
    }
    return { lethal: lethal / cells, grace: grace / graceN };
  };
  const easy = measure(ROADS.easy);
  const medium = measure(ROADS.medium);
  const hard = measure(ROADS.hard);

  assert.ok(easy.grace > medium.grace * 1.2,
    `easy grace ${easy.grace} is not clearly longer than medium ${medium.grace}`);
  assert.ok(medium.grace > hard.grace * 1.1,
    `medium grace ${medium.grace} is not clearly longer than hard ${hard.grace}`);
  // Half a second is the floor worth defending: below it the cooldown between
  // hops is a sizeable fraction of the time you have, and the lane stops being
  // a decision and becomes a reflex test.
  assert.ok(hard.grace / TICK_HZ > 0.3, `hard leaves only ${hard.grace} ticks`);
  // And easy should also be visibly emptier, which is the car length doing it.
  assert.ok(easy.lethal < medium.lethal - 0.05,
    `easy is ${easy.lethal} lethal against medium's ${medium.lethal}`);
});

test("a short-sighted AI can die, and carries on racing when it does", () => {
  // On easy mode's own road, so this is the opponent a player actually meets
  // there: one that sees three quarters of a second and pays for it.
  let died = 0;
  let finished = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const r = run(seed, "easy");
    if (r.ai.deaths > 0) died++;
    if (r.ai.row === GOAL_ROW) finished++;
  }
  assert.ok(died > 0, "a 4-move horizon should sometimes be fatal");
  assert.equal(finished, 40, "every race should still finish");
});

test("exactly one winner, and it is whoever touched the bank first", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const r = run(seed, "medium", () => "up");
    assert.ok(["player", "ai", "tie"].includes(r.winner), `seed ${seed}: ${r.winner}`);
    const { player, ai } = r.finished;
    if (r.winner === "player") assert.ok(player !== null && (ai === null || player < ai));
    if (r.winner === "ai") assert.ok(ai !== null && (player === null || ai < player));
    if (r.winner === "tie") assert.equal(player, ai);
  }
});

test("the race stops accepting input once it is over", () => {
  let r = run(5, "hard");
  const frozen = { row: r.player.row, col: r.player.col, tick: r.tick };
  for (let i = 0; i < 40; i++) r = stepRace(r, "up");
  assert.equal(r.player.row, frozen.row, "the player kept moving after the finish");
  assert.equal(r.tick, frozen.tick, "the clock kept running after the finish");
});

test("the same seed and the same inputs give the same race", () => {
  const script = (r) => (r.tick % 13 === 0 ? "up" : r.tick % 29 === 0 ? "left" : null);
  for (const seed of [2, 14, 31]) {
    const a = run(seed, "medium", script);
    const b = run(seed, "medium", script);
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
  let r = createRace(9, "hard");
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

test("difficulties are declared in the order they claim to be", () => {
  const keys = Object.keys(DIFFICULTIES);
  assert.deepEqual(keys, ["easy", "medium", "hard"]);
  let lastHorizon = 0;
  for (const k of keys) {
    const d = DIFFICULTIES[k];
    assert.ok(typeof d.label === "string" && d.label.length > 0, `${k} has no label`);
    assert.ok(d.blurb.length > 40 && d.traffic.length > 0, `${k} is not described`);
    assert.ok(d.horizon > lastHorizon, `${k} horizon ${d.horizon} does not exceed ${lastHorizon}`);
    lastHorizon = d.horizon;
    // A horizon is only meaningful if it is also stated in seconds, since that
    // is the thing a player can actually feel.
    assert.ok(Math.abs(d.seconds - d.horizon / TICK_HZ) < 0.01, `${k} seconds wrong`);
    // And the road must NOT move with it. A difficulty is the opponent and
    // nothing else, so all three cross identical traffic. If this ever fails,
    // the setting has gone back to changing the game underneath the player
    // and the ladder stops being a statement about the search.
    assert.equal(d.road, RACE_ROAD, `${k} is not on the one road`);
  }
  const roads = keys.map((k) => DIFFICULTIES[k].road);
  assert.equal(new Set(roads).size, 1, "the difficulties are not all on one road");
  // The same seed must therefore build the same world on every setting.
  for (const seed of [1, 9, 23]) {
    const worlds = keys.map((k) => createRace(seed, k).world);
    const shape = (w) => w.lanes.map((l) => [l.speed, l.cars.map((c) => [c.len, c.offset])]);
    assert.deepEqual(shape(worlds[0]), shape(worlds[1]), `seed ${seed}: easy and medium differ`);
    assert.deepEqual(shape(worlds[1]), shape(worlds[2]), `seed ${seed}: medium and hard differ`);
  }
});

/**
 * A stand-in for a decent player.
 *
 * Hops up when up is clear; when it is not, shuffles towards whichever side
 * has a gap opening sooner; stands still only when neither side helps. It
 * judges all of that from the road as it was `lag` ticks ago, because nobody
 * reacts instantly.
 *
 * It is a weaker player than a person: it never uses the three seconds of
 * countdown to plan, and it only ever looks one row ahead. So the win rates
 * below are a floor, not a forecast. What they are good for is the shape of
 * the ladder, which is the thing that would otherwise drift without anyone
 * noticing.
 */
function decentPlayer(lag = 12) {
  return (r) => {
    const f = r.player;
    if (!f.alive || r.tick < f.nextMoveAt) return null;
    const w = r.world;
    const t = Math.max(1, r.tick - lag);
    const safe = (row, col) => !hopKills(w, f.row, f.col, row, col, t, MOVE_TICKS);
    if (safe(f.row - 1, f.col)) return "up";
    const wait = (col) => {
      if (col < 0 || col >= COLS) return Infinity;
      for (let d = 0; d < 150; d++) if (!blocked(w, f.row - 1, col, t + d)) return d;
      return Infinity;
    };
    const here = wait(f.col);
    const left = safe(f.row, f.col - 1) ? wait(f.col - 1) : Infinity;
    const right = safe(f.row, f.col + 1) ? wait(f.col + 1) : Infinity;
    if (left < here - 6 && left <= right) return "left";
    if (right < here - 6) return "right";
    return null;
  };
}

test("the three modes are three different opponents, on one road", () => {
  // The road is pinned, so a difficulty can only show up in how the opponent
  // plays. Measure the opponent directly -- how often it dies and how long it
  // takes -- rather than through a win rate, because a win rate also moves
  // when the stand-in player gets better or worse and would hide a regression
  // in the search behind a change in the test's own frog.
  const measure = (key) => {
    let deaths = 0;
    let time = 0;
    let finished = 0;
    let worst = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = run(seed, key);
      deaths += r.ai.deaths;
      if (r.ai.won || r.ai.row === GOAL_ROW) finished++;
      if (r.finished.ai !== null) {
        time += r.finished.ai / TICK_HZ;
        worst = Math.max(worst, r.finished.ai / TICK_HZ);
      }
    }
    return { deaths: deaths / 40, time: time / 40, finished, worst };
  };
  const easy = measure("easy");
  const medium = measure("medium");
  const hard = measure("hard");

  // Each rung has to be clearly better than the one below it on the same road,
  // on both counts, by a margin a player can feel. Measured over 60 seeds the
  // ladder runs 19.5s and 4.5 deaths, 10.9s and 2.7 deaths, 5.4s and none; the
  // bars below sit under those with room, so this catches the ladder
  // collapsing rather than it drifting by a tenth.
  assert.ok(easy.deaths > medium.deaths * 1.4,
    `easy dies ${easy.deaths} a race, barely worse than medium's ${medium.deaths}`);
  assert.ok(easy.time > medium.time * 1.5,
    `easy takes ${easy.time}s against medium's ${medium.time}s`);
  assert.ok(medium.deaths > 1, `medium only dies ${medium.deaths} a race, it is not a middle`);
  assert.ok(medium.time > hard.time * 1.6,
    `medium takes ${medium.time}s against hard's ${hard.time}s`);

  // Easy is meant to be worse, not catatonic. A short horizon can leave a frog
  // shuffling on a kerb for a minute and a half, which is not a difficulty, it
  // is a player waiting. At a horizon of 45 one seed in forty did exactly that
  // and took 97 seconds, which is how this bound got here.
  assert.ok(easy.worst < 60,
    `the worst easy crossing took ${easy.worst}s, which is nobody's idea of a race`);

  // Hard searches the whole crossing before it moves, so it is perfect. If
  // this ever fails the search has stopped being optimal.
  assert.equal(hard.deaths, 0, `hard died ${hard.deaths} times a race`);
  assert.equal(hard.finished, 40, "hard did not finish every race");

  // Easy is bad, but it must still be an opponent rather than roadkill: it has
  // to get there every time, or the race is over before the player enjoys it.
  assert.equal(easy.finished, 40, `easy only finished ${easy.finished} of 40`);
});

test("no difficulty can be beaten by standing still, and Hard cannot be beaten at all", () => {
  const rate = (key, policy) => {
    let wins = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = run(seed, key, policy);
      if (r.winner === "player" || r.winner === "tie") wins++;
    }
    return wins / 40;
  };
  assert.equal(rate("easy", () => null), 0, "a frog that never moves won on easy");
  // Against a provably optimal route, a one-row-lookahead player with a fifth
  // of a second of lag has no win. This is the claim the Hard setting makes.
  assert.equal(rate("hard", decentPlayer()), 0, "hard was beaten");
});
