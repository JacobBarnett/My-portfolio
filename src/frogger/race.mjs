// Two frogs, one road.
//
// The player and the AI cross the same traffic from the same seed at the same
// moment. Nothing else about a Frogger is interesting on a portfolio; this is.
//
// A difficulty turns two knobs and no others: how much traffic is on the road,
// and how far ahead the opponent is allowed to look.
//
// The opponent is never given worse reflexes, a slower cadence or a random
// chance of error, because those are fudge factors and a player can feel them.
// A lookahead horizon is a real property of the search: at one second it is
// improvising and it will die, at the full horizon it computes a
// provably optimal route before it moves and it cannot be beaten. So the
// opponent half of a difficulty really is the algorithm.
//
// The road half is honest about being a difficulty. Easy mode that only nerfs
// the opponent is not easy -- you still have to cross the same traffic -- so
// the lanes get slower and emptier as well.

import {
  GOAL_ROW, TICK_HZ, DWELL_TICKS, START,
  ROADS, makeWorld, initialState, step,
} from "./sim.mjs";
import { plan } from "./solver.mjs";

/** Three seconds of watching the traffic before anyone is allowed to move. */
export const COUNTDOWN_TICKS = 3 * TICK_HZ;

/**
 * `horizon` is how many ticks of traffic the search may look at. `road` is one
 * of the tunings in sim.mjs and decides what is coming at both of you.
 */
export const DIFFICULTIES = {
  easy: {
    key: "easy",
    label: "Easy",
    road: ROADS.easy,
    horizon: 60,
    seconds: 60 / TICK_HZ,
    traffic: "Two short cars a lane, none of them quick",
    blurb:
      "Light traffic at a walking pace, and wide gaps to stand in. The opponent "
      + "sees one second ahead, improvises, and gets it wrong about three times "
      + "a crossing.",
  },
  medium: {
    key: "medium",
    label: "Medium",
    road: ROADS.medium,
    horizon: 120,
    seconds: 120 / TICK_HZ,
    traffic: "Three cars a lane at a real pace",
    blurb:
      "Busier lanes moving at a pace you have to read rather than walk through. "
      + "The opponent sees two seconds ahead, which is enough to be caught out "
      + "a couple of times a crossing but not often enough to be safe to race.",
  },
  hard: {
    key: "hard",
    label: "Hard",
    road: ROADS.hard,
    horizon: 2700,
    seconds: 2700 / TICK_HZ,
    traffic: "Three cars a lane, fast, and tight gaps",
    blurb:
      "Fast, dense traffic with barely a frog's width of standing room. The "
      + "opponent solves the whole crossing before it moves and cannot be killed.",
  },
};

export const DEFAULT_DIFFICULTY = "medium";

/** Plan for the AI from where it stands, and keep the route for drawing. */
function makePlan(world, frog, atTick, horizon) {
  return plan(world, frog.row, frog.col, atTick, horizon, { partial: true });
}

/**
 * `opts` lets the road and the horizon be set apart from the difficulty they
 * normally arrive together in. Nothing in the game uses it; it is there so the
 * claim that more lookahead crosses faster can be tested on one fixed road,
 * which is the only way that comparison means anything once a difficulty
 * changes the traffic too.
 */
export function createRace(seed, difficulty = DEFAULT_DIFFICULTY, opts = {}) {
  if (!DIFFICULTIES[difficulty]) throw new Error(`unknown difficulty: ${difficulty}`);
  const d = DIFFICULTIES[difficulty];
  const road = opts.road ?? d.road;
  const horizon = opts.horizon ?? d.horizon;
  const world = makeWorld(seed, road);
  return {
    seed,
    difficulty,
    horizon,
    world,
    tick: 0,
    countdown: COUNTDOWN_TICKS,
    racing: false,
    player: initialState(world),
    ai: initialState(world),
    aiPlan: null,
    aiIssued: 0,
    aiNeedsPlan: true,
    aiNextPlanAt: 0,
    aiRoute: [],
    aiRouteAtStart: [],
    aiReplans: 0,
    aiExpanded: 0,
    winner: null,
    finished: { player: null, ai: null },
  };
}

export function stepRace(race, input = null) {
  // Once it is decided, it is decided. The clock stops too, so the finishing
  // time on screen stays the finishing time.
  if (race.winner) return race;

  const tick = race.tick + 1;
  const r = { ...race, tick };
  r.countdown = Math.max(0, COUNTDOWN_TICKS - tick);
  r.racing = tick > COUNTDOWN_TICKS;

  if (!r.racing) {
    // Traffic runs during the countdown so there is something to read, but
    // neither frog may move and early presses are dropped rather than queued.
    r.player = step(r.player, null);
    r.ai = step(r.ai, null);
    return r;
  }

  if (r.ai.alive && r.aiNeedsPlan && tick >= r.aiNextPlanAt) {
    const p = makePlan(r.world, r.ai, tick, r.horizon);
    r.aiPlan = p;
    r.aiIssued = 0;
    r.aiNeedsPlan = false;
    r.aiReplans = r.aiReplans + 1;
    r.aiExpanded = p.expanded;
    r.aiRoute = p.cells;
    if (!r.aiRouteAtStart.length) r.aiRouteAtStart = p.cells;
    // Never think twice in the same dwell. Without this a plan that can only
    // stand still replans on every one of sixty ticks a second.
    r.aiNextPlanAt = tick + DWELL_TICKS;
  }

  let aiMove = null;
  if (r.aiPlan) {
    const due = r.aiPlan.schedule[r.aiIssued];
    if (due && due.tick <= tick) {
      // A move whose moment has passed is a move the frog could not make, so
      // the plan built on it is void.
      if (due.tick === tick) {
        aiMove = due.move;
        r.aiIssued = r.aiIssued + 1;
      } else {
        r.aiNeedsPlan = true;
      }
      // Receding horizon: a plan that stopped short of the bank was only ever
      // the best guess inside the horizon, so act on one move of it and then
      // think again. A plan that reaches the bank was proved against the exact
      // traffic that is coming, and is worth committing to.
      if (!r.aiPlan.reachedGoal) r.aiNeedsPlan = true;
    }
    if (!r.aiPlan.reachedGoal && r.aiIssued >= r.aiPlan.schedule.length) r.aiNeedsPlan = true;
  }

  const wasAlive = r.ai.alive;
  r.player = step(r.player, input);
  r.ai = step(r.ai, aiMove);

  if (wasAlive && !r.ai.alive) {
    // The route was drawn from a frog that is no longer standing there.
    r.aiPlan = null;
    r.aiRoute = [];
    r.aiNeedsPlan = true;
    r.aiNextPlanAt = r.ai.respawnAt ?? tick;
  }

  const finished = { ...r.finished };
  if (finished.player === null && r.player.won) finished.player = tick;
  if (finished.ai === null && r.ai.won) finished.ai = tick;
  r.finished = finished;

  if (finished.player !== null && finished.ai !== null) {
    r.winner = finished.player === finished.ai ? "tie" : finished.player < finished.ai ? "player" : "ai";
  } else if (finished.player !== null) {
    r.winner = "player";
  } else if (finished.ai !== null) {
    r.winner = "ai";
  }

  return r;
}

/** How far each frog has come, as a fraction. For the progress bars. */
export function progress(race) {
  const span = START.row - GOAL_ROW;
  return {
    player: (START.row - race.player.best) / span,
    ai: (START.row - race.ai.best) / span,
  };
}
