import test from "node:test";
import assert from "node:assert/strict";
import {
  COLS, ROWS, GOAL_ROW, MOVE_TICKS, SAFE_ROWS, START,
  TICK_HZ, makeWorld, blocked, hopKills, step, initialState, replay,
} from "./sim.mjs";
import { plan, dangerMap } from "./solver.mjs";

const SEEDS = Array.from({ length: 120 }, (_, i) => i + 1);

/** Drive a plan's timetable through the real game. */
function execute(seed) {
  const world = makeWorld(seed);
  const p = plan(world, START.row, START.col, 1, TICK_HZ * 45);
  assert.ok(p.reachedGoal, `seed ${seed} has no route`);
  const byTick = new Map(p.schedule.map((e) => [e.tick, e.move]));

  let s = initialState(world);
  while (!s.won && s.tick < p.endTick + MOVE_TICKS) {
    s = step(s, byTick.get(s.tick + 1) ?? null);
  }
  return { state: s, plan: p };
}

test("every seed is crossable, and the plan survives the real rules", () => {
  for (const seed of SEEDS) {
    const { state, plan: p } = execute(seed);
    assert.equal(state.deaths, 0, `seed ${seed} died executing its own plan`);
    assert.equal(state.won, true, `seed ${seed} did not reach the goal`);
    assert.equal(state.row, GOAL_ROW);
    assert.ok(p.schedule.length >= ROWS - 1, `seed ${seed} crossed in fewer moves than rows`);
  }
});

test("a plan climbs at least as many rows as there are rows", () => {
  for (const seed of SEEDS.slice(0, 40)) {
    const p = plan(makeWorld(seed), START.row, START.col, 1, TICK_HZ * 45);
    const forward = p.schedule.filter((m) => m.move === "up").length;
    assert.ok(forward >= START.row - GOAL_ROW, `seed ${seed} climbed too few rows`);
  }
});

test("replays are deterministic from the seed and the inputs", () => {
  for (const seed of SEEDS.slice(0, 30)) {
    const { state } = execute(seed);
    const again = replay(seed, state.inputs);
    assert.equal(again.won, state.won, `seed ${seed} replay diverged on outcome`);
    assert.equal(again.tick, state.tick, `seed ${seed} replay diverged on time`);
    assert.equal(again.row, state.row);
    assert.equal(again.col, state.col);
    assert.equal(again.deaths, state.deaths);
  }
});

test("a replay is small enough to put in a URL", () => {
  const { state } = execute(7);
  const encoded = JSON.stringify([7, state.inputs]);
  assert.ok(encoded.length < 1200, `replay was ${encoded.length} bytes`);
});

test("hopKills and the game agree about every hop, at every phase of traffic", () => {
  // The solver trusts hopKills; the game trusts blocked(). If the two ever
  // disagree the AI dies on a route it proved was safe. So this takes every
  // hop out of every road cell at every phase of the traffic, plays it through
  // the real step() loop, and insists hopKills refused anything that died.
  //
  // Standing still has to be covered as well as moving, but on its own it is
  // not enough: for a stay the origin and the destination are the same cell, so
  // a hopKills that wrongly watched the origin would still look correct. Only
  // the hops with somewhere to go can tell those apart.
  const HOPS = [["up", -1, 0], ["left", 0, -1], ["right", 0, 1], [null, 0, 0]];
  let checked = 0;
  for (const seed of [3, 42]) {
    const world = makeWorld(seed);
    for (let row = 0; row < ROWS; row++) {
      if (SAFE_ROWS.has(row)) continue;
      for (let col = 0; col < COLS; col++) {
        for (let tick = 0; tick < 420; tick += 5) {
          for (const [move, dr, dc] of HOPS) {
            const toRow = row + dr;
            const toCol = col + dc;
            if (toRow < 0 || toRow >= ROWS || toCol < 0 || toCol >= COLS) continue;
            if (toRow === GOAL_ROW) continue; // The game ends; nothing to kill.

            let died = false;
            let s = { ...initialState(world), tick, row, col, nextMoveAt: tick };
            for (let t = 0; t < MOVE_TICKS; t++) {
              s = step(s, t === 0 ? move : null);
              if (!s.alive) died = true;
            }
            const refused = hopKills(world, row, col, toRow, toCol, tick);
            checked++;
            assert.ok(
              !died || refused,
              `seed ${seed} ${move ?? "stay"} from ${row},${col} at tick ${tick}: ` +
                `the game killed a frog that hopKills allowed`,
            );
          }
        }
      }
    }
  }
  assert.ok(checked > 50000, `only checked ${checked} hops`);
});

test("safe rows are always safe and the board has a median", () => {
  const world = makeWorld(11);
  for (const row of SAFE_ROWS) {
    for (let col = 0; col < COLS; col++) {
      for (let tick = 0; tick < 900; tick += 11) {
        assert.equal(blocked(world, row, col, tick), false, `row ${row} was blocked`);
      }
    }
  }
  assert.ok(SAFE_ROWS.has(6), "there is a median to wait on");
  assert.equal(world.lanes.filter((l) => l.kind === "road").length, ROWS - SAFE_ROWS.size);
});

test("every road lane has a gap wide enough to stand in", () => {
  for (const seed of SEEDS) {
    const world = makeWorld(seed);
    for (const lane of world.lanes) {
      if (lane.kind !== "road") continue;
      const used = lane.cars.reduce((a, c) => a + c.len, 0);
      assert.ok(
        COLS - used >= lane.cars.length * lane.minGap - 1e-9,
        `seed ${seed} row ${lane.row} has no room for its gaps`,
      );
      // And the gap floor must actually exceed the frog plus a car's travel
      // over one move window, or standing in it is death however well timed.
      assert.ok(lane.minGap > 1 + (lane.speed * MOVE_TICKS) / 60);
    }
  }
});

test("the danger map agrees with the board it describes", () => {
  const world = makeWorld(5);
  const tick = 240;
  const map = dangerMap(world, tick);
  assert.equal(map.length, ROWS);
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const d = map[row][col];
      if (d === -1) assert.ok(blocked(world, row, col, tick), `${row},${col} claimed occupied`);
      else if (Number.isFinite(d)) {
        assert.equal(blocked(world, row, col, tick), false);
        assert.ok(blocked(world, row, col, tick + d), `${row},${col} impact at +${d} was wrong`);
      }
    }
  }
});

test("a frog cannot move twice inside one move window", () => {
  // The cooldown is what makes the timetable physical. Without it the solver
  // could schedule a sprint the game would never allow.
  // Sideways along the start kerb, which is a safe row, so the only thing
  // under test is the cooldown and not whether a car turned up.
  const world = makeWorld(4);
  let s = initialState(world);
  s = step(s, "left");
  const after = s.col;
  assert.equal(after, START.col - 1, "the first move did not happen");
  for (let i = 1; i < MOVE_TICKS; i++) {
    s = step(s, "left");
    assert.equal(s.col, after, `a second move landed ${i} ticks after the first`);
    assert.ok(s.alive, "died on a safe row");
  }
  s = step(s, "left");
  assert.equal(s.col, after - 1, "the cooldown never expired");
});
