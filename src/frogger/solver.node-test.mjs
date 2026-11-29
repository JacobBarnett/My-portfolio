import test from "node:test";
import assert from "node:assert/strict";
import {
  COLS, ROWS, GOAL_ROW, MOVE_TICKS, DWELL_TICKS, START,
  makeWorld, hopKills, initialState, step,
} from "./sim.mjs";
import { plan } from "./solver.mjs";

const FULL = 60 * 45;

/** Issue a schedule through the real game and report what happened. */
function execute(world, schedule, from = 0, until = null) {
  const byTick = new Map(schedule.map((e) => [e.tick, e.move]));
  const stop = until ?? (schedule.length ? schedule[schedule.length - 1].tick + MOVE_TICKS : from);
  let s = { ...initialState(world), tick: from - 1, nextMoveAt: from };
  while (s.tick < stop && !s.won) s = step(s, byTick.get(s.tick + 1) ?? null);
  return s;
}

/**
 * An independent shortest-time search over the same lattice. Layered and
 * deliberately naive, so it cannot share a bug with the A*.
 */
function bfsTicks(world, startTick, capTicks = FULL) {
  const layers = new Map();
  const put = (ti, row, col) => {
    if (!layers.has(ti)) layers.set(ti, new Set());
    layers.get(ti).add(row * 16 + col);
  };
  put(0, START.row, START.col);
  const span = Math.floor(capTicks / DWELL_TICKS);
  const moveSteps = MOVE_TICKS / DWELL_TICKS;
  for (let ti = 0; ti <= span; ti++) {
    const here = layers.get(ti);
    if (!here) continue;
    const tick = startTick + ti * DWELL_TICKS;
    for (const id of here) {
      const row = Math.floor(id / 16);
      const col = id % 16;
      if (row === GOAL_ROW) return ti * DWELL_TICKS;
      if (!hopKills(world, row, col, row, col, tick, DWELL_TICKS)) put(ti + 1, row, col);
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const r = row + dr;
        const c = col + dc;
        if (r < 0 || r >= ROWS || c < 0 || c >= COLS) continue;
        if (hopKills(world, row, col, r, c, tick, MOVE_TICKS)) continue;
        put(ti + moveSteps, r, c);
      }
    }
  }
  return null;
}

test("a plan is a timetable the game can actually follow", () => {
  for (const seed of [1, 4, 9, 16, 25]) {
    const world = makeWorld(seed);
    const p = plan(world, START.row, START.col, 100, FULL);
    assert.ok(p.reachedGoal, `seed ${seed} found no route`);
    let last = 99;
    for (const e of p.schedule) {
      assert.ok(["up", "down", "left", "right"].includes(e.move), `bad move ${e.move}`);
      assert.ok(e.tick > last, `seed ${seed}: schedule is not in order`);
      // Two moves closer together than a move window cannot both be issued.
      if (last >= 100) assert.ok(e.tick - last >= MOVE_TICKS, `seed ${seed}: moves ${e.tick - last} ticks apart`);
      last = e.tick;
    }
  }
});

test("executing a plan survives and wins", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const world = makeWorld(seed);
    const p = plan(world, START.row, START.col, 100, FULL);
    const s = execute(world, p.schedule, 100);
    assert.equal(s.deaths, 0, `seed ${seed} died on its own plan`);
    assert.equal(s.won, true, `seed ${seed} did not reach the bank`);
  }
});

test("the plan is the quickest crossing there is", () => {
  // Cross-checked against a separate naive search, because "my A* says so" is
  // not evidence that an A* is optimal.
  for (let seed = 1; seed <= 25; seed++) {
    const world = makeWorld(seed);
    const mine = plan(world, START.row, START.col, 182, FULL).ticks;
    const theirs = bfsTicks(world, 182);
    assert.equal(mine, theirs, `seed ${seed}: A* says ${mine} ticks, BFS says ${theirs}`);
  }
});

test("seed 6 is no longer three times harder than it needs to be", () => {
  // Regression. The frog used to be locked to a 9-tick lattice, so it only
  // ever met the traffic at one phase and this board took 1892 ticks to
  // cross. Three ticks off that lattice it took 572. Pausing by less than a
  // move window is what closed the gap.
  const p = plan(makeWorld(6), START.row, START.col, 182, FULL);
  assert.ok(p.reachedGoal);
  assert.ok(p.endTick < 900, `seed 6 still takes ${p.endTick - 182} ticks to cross`);
});

test("the search really does pause by less than a move window", () => {
  // The proof that re-phasing is being used: somewhere in these plans there
  // must be a gap between two moves that is not a whole number of move
  // windows, which is only reachable by dwelling.
  let rephased = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const p = plan(makeWorld(seed), START.row, START.col, 182, FULL);
    const offGrid = p.schedule.some((e, i) => i > 0 && (e.tick - p.schedule[i - 1].tick) % MOVE_TICKS !== 0);
    if (offGrid || (p.schedule.length && (p.schedule[0].tick - 182) % MOVE_TICKS !== 0)) rephased++;
  }
  assert.ok(rephased > 10, `only ${rephased}/40 plans used a sub-window pause`);
});

test("a bounded horizon still returns something safe", () => {
  for (const seed of [1, 2, 3, 5, 8, 13, 21, 34]) {
    const world = makeWorld(seed);
    const p = plan(world, START.row, START.col, 100, 60, { partial: true });
    assert.equal(p.reachedGoal, false, `seed ${seed} crossed in one second`);
    assert.ok(p.ticks <= 60, `seed ${seed} overran its horizon by ${p.ticks - 60}`);
    const s = execute(world, p.schedule, 100, p.endTick);
    assert.equal(s.deaths, 0, `seed ${seed} died on its own bounded route`);
    assert.equal(s.row, p.endRow, `seed ${seed}: endRow wrong`);
    assert.equal(s.col, p.endCol, `seed ${seed}: endCol wrong`);
  }
});

test("more lookahead is never a worse position", () => {
  for (const seed of [4, 9, 16, 25, 36]) {
    const world = makeWorld(seed);
    let prev = ROWS;
    for (const horizon of [30, 60, 120, 240, 480]) {
      const p = plan(world, START.row, START.col, 100, horizon, { partial: true });
      assert.ok(p.endRow <= prev, `seed ${seed} went backwards at horizon ${horizon}`);
      prev = p.endRow;
    }
  }
});

test("the drawn route follows the schedule", () => {
  const p = plan(makeWorld(9), START.row, START.col, 100, FULL);
  assert.equal(p.cells[0].row, START.row);
  assert.equal(p.cells[0].col, START.col);
  assert.equal(p.cells.length, p.schedule.length + 1, "a cell per move, plus where it started");
  assert.equal(p.cells[p.cells.length - 1].row, GOAL_ROW);
});
