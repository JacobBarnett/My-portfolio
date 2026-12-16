// The game world, as arithmetic.
//
// Nothing in here knows about React or three.js, so the rules and the solver
// can be tested under `node --test`. The renderer only reads this.
//
// The one design decision everything else rests on: traffic is never stored
// and never stepped. A car's position is a closed-form function of the tick,
// so `blocked(world, row, col, tick)` can be asked about the future as cheaply
// as about now. That is what lets the solver plan a whole route before moving,
// and it is also why a replay needs nothing but a seed and a list of inputs.

export const COLS = 9;
export const ROWS = 13;

export const TICK_HZ = 60;
export const TICK_MS = 1000 / TICK_HZ;

/** Ticks between accepted moves. Also the solver's time quantum. */
export const MOVE_TICKS = 9;

export const START = { row: ROWS - 1, col: (COLS - 1) / 2 };
export const GOAL_ROW = 0;

/** Rows you are always safe on: the start kerb, the median, the goal bank. */
export const SAFE_ROWS = new Set([0, 6, ROWS - 1]);

/**
 * How much of each end of a car is drawn but not lethal, in cells.
 *
 * A car's logical length is a whole number of cells, and it is drawn a little
 * shorter than that because a vehicle that exactly fills its cell leaves no
 * visible gap between bumpers. This makes the lethal span match the drawn one
 * instead of the logical one, so a frog that is level with the overhang of a
 * bumper and nothing else lives. It is the one piece of leniency in the game,
 * it is the same for every difficulty, and it is deliberately small enough
 * that nobody can plan around it -- the point is that a graze no longer reads
 * as a bug.
 *
 * Every consumer goes through `blocked`, the solver included, so this cannot
 * put the two of them on different roads.
 */
export const FORGIVE = 0.09;

/**
 * Half the frog's lethal width, in cells, measured from the centre of its cell.
 *
 * The frog stands in the middle of its cell and is drawn about a third of one
 * wide: the body ovoids reach 0.168 either side of centre and the splayed hind
 * feet about 0.17. For a long time its hitbox was the whole cell anyway, which
 * is where "it clipped me and the car was not on me" came from -- a bumper
 * crossing the far edge of your square killed you from a third of a cell away,
 * with clear road visible between the two.
 *
 * So the lethal box is the drawn silhouette, rounded up a little so the box is
 * never smaller than the frog you can see. Rounded up rather than down on
 * purpose: being killed by a car that is not touching you reads as a bug,
 * surviving a car that is not touching you reads as a near miss.
 *
 * This is leniency in the player's favour and the solver's equally, because
 * both ask `blocked`. The gap allocator still reserves a full cell for the
 * frog, so every board stays at least as crossable as it was.
 */
export const FROG_HALF = 0.2;

/**
 * How much traffic each difficulty puts on the road.
 *
 * This is separate from how far ahead the opponent is allowed to look; both
 * knobs are turned together by `DIFFICULTIES` in race.mjs. `cars` is how many
 * vehicles a lane starts out wanting, `lens` is the inclusive range of their
 * lengths in cells, `speed` is the range a lane's pace is drawn from in cells
 * per second, and `margin` is the extra standing room added on top of the
 * arithmetic floor for a gap (see `minGap` below).
 *
 * Speed is the knob that matters most, and not for the reason it looks like.
 * Every road ends up with roughly the same share of itself under a car,
 * because the gap allocator below always spends the full width of the board
 * however many cars it is given. What changes is how long a frog standing in
 * a gap has before that gap closes: 0.7 seconds on easy against 0.4 on hard.
 * Difficulty here is reaction time, not congestion.
 */
export const ROADS = {
  easy: { key: "easy", cars: 2, lens: [1, 1], speed: [1.0, 2.5], margin: 1.0 },
  medium: { key: "medium", cars: 3, lens: [1, 2], speed: [1.3, 3.5], margin: 0.8 },
  hard: { key: "hard", cars: 3, lens: [1, 2], speed: [1.6, 4.6], margin: 0.55 },
};

export const DEFAULT_ROAD = ROADS.medium;

// mulberry32. Small, fast, and identical in every browser, which is the only
// property that matters here: the player and the solver must see one world.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Build a world from a seed. Lanes are ordered top to bottom, so index 0 is
 * the goal bank and index ROWS-1 is where you start.
 */
export function makeWorld(seed = 1, road = DEFAULT_ROAD) {
  const rand = rng(seed);
  const lanes = [];

  for (let row = 0; row < ROWS; row++) {
    if (SAFE_ROWS.has(row)) {
      lanes.push({ row, kind: "safe", dir: 0, speed: 0, cars: [] });
      continue;
    }

    const dir = row % 2 === 0 ? 1 : -1;
    // Cells per second. The slow end stays crossable on foot, the fast end is
    // meant to be frightening. How far apart those ends are is the difficulty.
    const speed = road.speed[0] + rand() * (road.speed[1] - road.speed[0]);

    // A lane is only passable if some gap is wide enough to stand in, and
    // "wide enough" is not one cell. The frog fills a whole cell and is stuck
    // there for MOVE_TICKS, during which the car behind it closes the distance
    // it covers in that time. So the floor is the frog, plus the car's travel
    // over one move, plus a margin that keeps it a gap rather than a frame-
    // perfect trick. Gaps are allocated first and the cars get what is left,
    // which is the opposite of how I wrote this the first time and the reason
    // two thirds of seeds came out impossible.
    const minGap = 1 + (speed * MOVE_TICKS) / TICK_HZ + road.margin;

    let count = road.cars;
    let lens = [];
    for (;;) {
      lens = Array.from({ length: count }, () =>
        road.lens[0] + Math.floor(rand() * (road.lens[1] - road.lens[0] + 1)));
      const used = lens.reduce((a, b) => a + b, 0);
      if (used + count * minGap <= COLS) break;
      count -= 1;
      if (count === 1) {
        lens = [1];
        break;
      }
    }

    const used = lens.reduce((a, b) => a + b, 0);
    // Share the leftover width out as gaps. Each gap starts at the floor and
    // the surplus is split by random weights, so lanes look irregular without
    // any gap ever dropping below the floor.
    const surplus = Math.max(0, COLS - used - count * minGap);
    const weights = Array.from({ length: count }, () => 0.35 + rand());
    const wsum = weights.reduce((a, b) => a + b, 0);
    const gaps = weights.map((w) => minGap + (surplus * w) / wsum);

    const cars = [];
    let cursor = rand() * COLS;
    for (let i = 0; i < count; i++) {
      cars.push({ len: lens[i], offset: ((cursor % COLS) + COLS) % COLS });
      cursor += lens[i] + gaps[i];
    }

    lanes.push({ row, kind: "road", dir, speed, cars, minGap });
  }

  return { seed, road, cols: COLS, rows: ROWS, lanes };
}

/** Left edge of a car, in cell space, at a given tick. Always in [0, COLS). */
function carStart(lane, car, tick) {
  const travelled = (lane.dir * lane.speed * tick) / TICK_HZ;
  return (((car.offset + travelled) % COLS) + COLS) % COLS;
}

/**
 * Is a cell occupied by traffic at this tick?
 *
 * A car's lethal span is the half-open interval [start+FORGIVE, start+len-
 * FORGIVE), which wraps at the board edge, so the wrapped case has to be
 * tested as two intervals. The frog's is [centre-FROG_HALF, centre+FROG_HALF)
 * about the middle of its cell, not the whole cell, and the two spans have to
 * actually overlap. Both are the drawn thing rather than the logical one.
 */
export function blocked(world, row, col, tick) {
  const lane = world.lanes[row];
  if (!lane || lane.kind !== "road") return false;
  const fs = col + 0.5 - FROG_HALF;
  const fe = col + 0.5 + FROG_HALF;
  for (const car of lane.cars) {
    const s = carStart(lane, car, tick) + FORGIVE;
    const e = s + car.len - 2 * FORGIVE;
    if (fe > s && fs < e) return true;
    if (e > COLS && fs < e - COLS) return true;
  }
  return false;
}

/** Every car's drawable extent at a tick. For the renderer only. */
export function carsAt(world, row, tick) {
  const lane = world.lanes[row];
  if (!lane || lane.kind !== "road") return [];
  return lane.cars.map((car) => ({ x: carStart(lane, car, tick), len: car.len }));
}

export const MOVES = {
  up: { dr: -1, dc: 0 },
  down: { dr: 1, dc: 0 },
  left: { dr: 0, dc: -1 },
  right: { dr: 0, dc: 1 },
};

/**
 * The finest pause a frog can take: a twentieth of a second.
 *
 * There is no "wait" action, because pressing nothing is already waiting and
 * it must not cost a whole move window. That distinction is not cosmetic. A
 * frog that can only act on a fixed grid of move windows only ever meets the
 * traffic at one phase, so gaps that open between two grid points are
 * invisible to it however carefully it plays. On one seed that made the
 * difference between a 9.5-second crossing and a 31-second one, from the same
 * kerb, three ticks apart. Being able to pause by less than a move window is
 * what lets a frog — and the search — slide onto a better phase.
 */
export const DWELL_TICKS = 3;

/**
 * Would occupying `toRow,toCol` for the next move window kill you?
 *
 * `step` moves the frog on the instant the input lands and then tests the cell
 * it arrived in, so from the tick of the hop until the next one the frog is in
 * the destination and nowhere else. This tests exactly that, one tick at a
 * time, because checking only the arrival tick is the classic mistake: at these
 * speeds a car crosses a whole cell between two samples and the frog tunnels
 * straight through it.
 *
 * The window runs one tick past the move so the arrival tick of the following
 * hop is covered too. That is deliberately a tick stricter than `step` is, and
 * stricter is the safe direction to be wrong in: it can cost the solver a route
 * it could have taken, never a frog.
 */
export function hopKills(world, fromRow, fromCol, toRow, toCol, tick, window = MOVE_TICKS) {
  if (toRow < 0 || toRow >= ROWS || toCol < 0 || toCol >= COLS) return true;
  for (let t = 0; t <= window; t++) {
    if (blocked(world, toRow, toCol, tick + t)) return true;
  }
  return false;
}

export function initialState(world) {
  return {
    world,
    tick: 0,
    row: START.row,
    col: START.col,
    nextMoveAt: 0,
    alive: true,
    won: false,
    deaths: 0,
    best: START.row,
    inputs: [],
  };
}

/**
 * Advance one tick. `input` is a key of MOVES or null.
 *
 * Returns a new state; the caller keeps no reference to the old one. Inputs are
 * recorded as [tick, move] pairs, which with the seed is the entire replay.
 */
export function step(state, input) {
  if (state.won) return state;

  const s = { ...state, tick: state.tick + 1 };

  if (!s.alive) {
    // A short pause on death, then back to the kerb with the run's score kept.
    if (s.tick >= s.respawnAt) {
      s.alive = true;
      s.row = START.row;
      s.col = START.col;
      s.nextMoveAt = s.tick;
      delete s.respawnAt;
    }
    return s;
  }

  if (input && MOVES[input] && s.tick >= s.nextMoveAt) {
    const { dr, dc } = MOVES[input];
    const toRow = s.row + dr;
    const toCol = s.col + dc;
    s.inputs = [...s.inputs, [s.tick, input]];

    if (toRow < 0 || toRow >= ROWS || toCol < 0 || toCol >= COLS) {
      return s; // Walked into the wall. Nothing happens, not even the cooldown.
    }
    s.row = toRow;
    s.col = toCol;
    s.nextMoveAt = s.tick + MOVE_TICKS;
    s.best = Math.min(s.best, s.row);
    if (s.row === GOAL_ROW) {
      s.won = true;
      return s;
    }
  }

  if (blocked(s.world, s.row, s.col, s.tick)) {
    s.alive = false;
    s.deaths += 1;
    s.respawnAt = s.tick + Math.round(TICK_HZ * 0.9);
  }

  return s;
}

/**
 * Replay a recorded run. The same seed and inputs must give the same ending.
 *
 * `step` stamps an input with the tick it took effect on, which is one past the
 * tick the caller was holding when it passed the input in. So the lookup here
 * is for the tick about to happen, not the one just finished. Getting that
 * backwards replays every input one tick late, which is survivable often enough
 * that it looks like it works until a run ends differently.
 *
 * The road matters as much as the seed: the same seed on two difficulties is
 * two different roads, so a replay handed the wrong one diverges immediately.
 */
export function replay(seed, inputs, maxTicks = TICK_HZ * 180, road = DEFAULT_ROAD) {
  const byTick = new Map(inputs.map(([t, m]) => [t, m]));
  let s = initialState(makeWorld(seed, road));
  while (s.tick < maxTicks && !s.won) s = step(s, byTick.get(s.tick + 1) ?? null);
  return s;
}
