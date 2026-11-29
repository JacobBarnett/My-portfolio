// Two frogs, one road.
//
// The player and the AI cross the same traffic from the same seed at the same
// moment. Nothing else about a Frogger is interesting on a portfolio; this is.
//
// The AI is handicapped by how far ahead it is allowed to look, and by nothing
// else. It is never given worse reflexes, a slower cadence or a random chance
// of error, because those are fudge factors and a player can feel them. A
// lookahead horizon is a real property of the search: at four moves it is
// improvising and it will die, at the full horizon it computes a provably
// optimal route before it moves and it cannot be beaten. The difficulty
// setting is the algorithm, not a difficulty setting.

import {
  GOAL_ROW, TICK_HZ, DWELL_TICKS, START,
  makeWorld, initialState, step,
} from "./sim.mjs";
import { plan } from "./solver.mjs";

/** Three seconds of watching the traffic before anyone is allowed to move. */
export const COUNTDOWN_TICKS = 3 * TICK_HZ;

/**
 * The horizon is in ticks of traffic the search may look at, and it is the
 * only thing that separates these three. None of them has worse reflexes, a
 * slower cadence or a dice roll attached.
 */
export const DIFFICULTIES = {
  cautious: {
    key: "cautious",
    label: "Cautious",
    horizon: 45,
    seconds: 45 / TICK_HZ,
    blurb: "Sees three quarters of a second. Improvises, and gets it wrong.",
  },
  sharp: {
    key: "sharp",
    label: "Sharp",
    horizon: 150,
    seconds: 150 / TICK_HZ,
    blurb: "Sees two and a half seconds. Rarely caught out.",
  },
  perfect: {
    key: "perfect",
    label: "Perfect",
    horizon: 2700,
    seconds: 2700 / TICK_HZ,
    blurb: "Solves the whole crossing before it moves. Cannot be killed.",
  },
};

export const DEFAULT_DIFFICULTY = "sharp";

/** Plan for the AI from where it stands, and keep the route for drawing. */
function makePlan(world, frog, atTick, difficulty) {
  const d = DIFFICULTIES[difficulty];
  return plan(world, frog.row, frog.col, atTick, d.horizon, { partial: true });
}

export function createRace(seed, difficulty = DEFAULT_DIFFICULTY) {
  if (!DIFFICULTIES[difficulty]) throw new Error(`unknown difficulty: ${difficulty}`);
  const world = makeWorld(seed);
  return {
    seed,
    difficulty,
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
    const p = makePlan(r.world, r.ai, tick, r.difficulty);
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
