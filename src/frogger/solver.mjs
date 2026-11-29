// Finding the quickest way across.
//
// The usual way to write a Frogger bot is to look at the next lane and jump
// when it looks clear. That is greedy, and the lane after it kills you. This
// does something stronger: because traffic is a closed-form function of the
// tick, the whole board is knowable at every future moment, so the search
// space is (row, column, time) and the answer is a complete timetable worked
// out before the frog takes a step.
//
// Two details matter more than the search itself.
//
// Cost is measured in ticks, not in moves. Those are not the same thing and
// the difference is the whole race: a route that crosses in fewer hops but
// stands about waiting for them is slower than one that takes more.
//
// And the frog may pause for a third of a move window. Without that it can
// only ever act on a fixed grid, so it only ever meets the traffic at one
// phase and a gap that opens between two grid points may as well not exist.
// On seed 6 that was the difference between crossing in 9.5 seconds and 31,
// from the same kerb, three ticks apart. Being able to shuffle onto a better
// phase is not a refinement; it is what makes some boards playable at all.

import { COLS, ROWS, GOAL_ROW, MOVE_TICKS, DWELL_TICKS, blocked, hopKills } from "./sim.mjs";

const DIRS = [
  ["up", -1, 0],
  ["left", 0, -1],
  ["right", 0, 1],
  ["down", 1, 0],
];

/** Move windows measured in dwells. Three, and it has to divide exactly. */
const MOVE_STEPS = MOVE_TICKS / DWELL_TICKS;

class Heap {
  constructor() {
    this.a = [];
  }
  get size() {
    return this.a.length;
  }
  push(item) {
    const a = this.a;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Plan the quickest crossing from where the frog is standing.
 *
 * `horizonTicks` is how far ahead the search may look, which is the only
 * handicap the AI is ever given. With `partial`, running out of horizon is not
 * a failure: the best position found inside it comes back instead, so a
 * short-sighted AI can act on a view that stops short of the bank and then
 * think again from wherever it lands.
 *
 * Returns a timetable of `{ tick, move }` in absolute ticks, which is the same
 * shape a recorded human run has. A move listed at tick T is delivered on the
 * step that lands on T, and the frog holds that cell for a move window.
 */
export function plan(world, startRow, startCol, startTick = 0, horizonTicks = 2700, opts = {}) {
  const { partial = false } = opts;
  const span = Math.floor(horizonTicks / DWELL_TICKS);

  const key = (r, c, ti) => (ti * 16 + r) * 16 + c;
  const seen = new Set();
  const info = new Map();
  const from = new Map();
  const open = new Heap();

  // At least one move window per row still to climb. Never an overestimate,
  // which is what makes the first route A* completes the quickest one.
  const h = (row) => (row - GOAL_ROW) * MOVE_TICKS;

  const s0 = key(startRow, startCol, 0);
  seen.add(s0);
  info.set(s0, { row: startRow, col: startCol, ti: 0 });
  open.push({ row: startRow, col: startCol, ti: 0, f: h(startRow), id: s0 });

  // The furthest the frog can get inside the horizon. Nearer the bank wins; on
  // a tie, getting there sooner wins. Every node generated is within the
  // horizon and the search only stops early on reaching the bank, so this ends
  // up being the genuine best — which is what makes a longer horizon provably
  // never play worse than a shorter one.
  let best = { row: startRow, col: startCol, ti: 0, id: s0 };
  let expanded = 0;

  const build = (node, reachedGoal) => {
    const chain = [];
    let id = node.id;
    while (from.has(id)) {
      const [prev, move] = from.get(id);
      if (move) chain.push([prev, move]);
      id = prev;
    }
    chain.reverse();

    const schedule = chain.map(([prev, move]) => ({
      tick: startTick + info.get(prev).ti * DWELL_TICKS,
      move,
    }));
    const cells = [{ row: startRow, col: startCol }];
    for (const [, move] of chain) {
      const d = DIRS.find((x) => x[0] === move);
      const last = cells[cells.length - 1];
      cells.push({ row: last.row + d[1], col: last.col + d[2] });
    }

    return {
      schedule,
      cells,
      ticks: node.ti * DWELL_TICKS,
      endTick: startTick + node.ti * DWELL_TICKS,
      endRow: node.row,
      endCol: node.col,
      reachedGoal,
      expanded,
    };
  };

  const relax = (cur, row, col, ti, move) => {
    if (ti > span) return;
    const id = key(row, col, ti);
    if (seen.has(id)) return;
    seen.add(id);
    info.set(id, { row, col, ti });
    from.set(id, [cur.id, move]);
    open.push({ row, col, ti, f: ti * DWELL_TICKS + h(row), id });
    if (row < best.row || (row === best.row && ti < best.ti)) best = { row, col, ti, id };
  };

  while (open.size) {
    const cur = open.pop();
    expanded++;

    if (cur.row === GOAL_ROW) return build(cur, true);
    if (cur.ti >= span) continue;

    const tick = startTick + cur.ti * DWELL_TICKS;

    // Standing still for a third of a window. Cheap, and the only way onto a
    // phase of the traffic the move grid would otherwise never visit.
    if (!hopKills(world, cur.row, cur.col, cur.row, cur.col, tick, DWELL_TICKS)) {
      relax(cur, cur.row, cur.col, cur.ti + 1, null);
    }

    for (const [move, dr, dc] of DIRS) {
      const row = cur.row + dr;
      const col = cur.col + dc;
      if (row < 0 || row >= ROWS || col < 0 || col >= COLS) continue;
      if (hopKills(world, cur.row, cur.col, row, col, tick, MOVE_TICKS)) continue;
      relax(cur, row, col, cur.ti + MOVE_STEPS, move);
    }
  }

  if (!partial) {
    return {
      schedule: [], cells: [{ row: startRow, col: startCol }],
      ticks: 0, endTick: startTick, endRow: startRow, endCol: startCol,
      reachedGoal: false, expanded,
    };
  }
  return build(best, false);
}

/**
 * Ticks until traffic reaches each cell, capped at `horizon`, with -1 for a
 * cell that is occupied right now.
 *
 * Worth drawing because it is not an illustration of the search: it is the
 * search's own input. Tinting the board by this shows the player exactly what
 * the solver is looking at.
 */
export function dangerMap(world, tick, horizon = MOVE_TICKS * 8) {
  const out = [];
  for (let row = 0; row < ROWS; row++) {
    const cells = new Array(COLS).fill(Infinity);
    if (world.lanes[row]?.kind === "road") {
      for (let col = 0; col < COLS; col++) {
        if (blocked(world, row, col, tick)) {
          cells[col] = -1;
          continue;
        }
        for (let t = 1; t <= horizon; t++) {
          if (blocked(world, row, col, tick + t)) {
            cells[col] = t;
            break;
          }
        }
      }
    }
    out.push(cells);
  }
  return out;
}
