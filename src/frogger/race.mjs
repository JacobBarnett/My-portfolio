// Two frogs, one road.
//
// The player and the AI cross the same traffic from the same seed at the same
// moment. Nothing else about a Frogger is interesting on a portfolio; this is.
//
// A difficulty turns one knob and no others: how far ahead the opponent is
// allowed to look. The road underneath is the same on all three.
//
// It used to change the traffic as well, and that was the wrong game. Easy
// made the crossing easy, so the thing you were being shown -- a search with
// less lookahead playing worse -- was buried under lanes that had also gone
// quiet. Pinning the road means the three settings differ in exactly one
// place, and the difference you feel is the opponent.
//
// The opponent is never given worse reflexes, a slower cadence or a random
// chance of error, because those are fudge factors and a player can feel them.
// A lookahead horizon is a real property of the search: at one second it is
// improvising and it will die, at the full horizon it computes a provably
// optimal route before it moves and it cannot be beaten. So a difficulty here
// really is the algorithm, and now it is nothing but the algorithm.

import {
  GOAL_ROW, TICK_HZ, DWELL_TICKS, START,
  ROADS, makeWorld, initialState, step,
} from "./sim.mjs";
import { plan } from "./solver.mjs";

/** Three seconds of watching the traffic before anyone is allowed to move. */
export const COUNTDOWN_TICKS = 3 * TICK_HZ;

/**
 * `horizon` is how many ticks of traffic the search may look at, and it is the
 * only thing a difficulty sets. `road` is pinned to the one tuning for all
 * three, so the traffic you cross on Easy is the traffic you cross on Hard.
 */
export const RACE_ROAD = ROADS.medium;

export const DIFFICULTIES = {
  easy: {
    key: "easy",
    label: "Easy",
    road: RACE_ROAD,
    horizon: 60,
    seconds: 60 / TICK_HZ,
    traffic: "One second of lookahead",
    blurb:
      "The opponent can see one second of traffic and no further, so it walks "
      + "into gaps that are already closing, dies four or five times a "
      + "crossing and takes twenty seconds about it. The road is the same road "
      + "you get on Hard.",
  },
  medium: {
    key: "medium",
    label: "Medium",
    road: RACE_ROAD,
    horizon: 130,
    seconds: 130 / TICK_HZ,
    traffic: "Just over two seconds of lookahead",
    blurb:
      "Two seconds of lookahead and a little more. Enough to pick a decent gap, "
      + "not enough to see the lane after it, so it still gets caught out twice "
      + "a crossing and takes half again as long as it needs to. Beatable, but "
      + "it will not hand you the race.",
  },
  hard: {
    key: "hard",
    label: "Hard",
    road: RACE_ROAD,
    horizon: 2700,
    seconds: 2700 / TICK_HZ,
    traffic: "The whole crossing, solved first",
    blurb:
      "The opponent searches the entire crossing before it takes a step, and "
      + "the route it finds is provably the fastest one the traffic allows. It "
      + "cannot be killed and it cannot be beaten, only tied.",
  },
};

export const DEFAULT_DIFFICULTY = "medium";

/** Plan for the AI from where it stands, and keep the route for drawing. */
function makePlan(world, frog, atTick, horizon) {
  return plan(world, frog.row, frog.col, atTick, horizon, { partial: true });
}

/**
 * `opts` can still override the road, which is how the sim's other tunings get
 * exercised in tests. The game itself never passes one: all three difficulties
 * run RACE_ROAD.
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
