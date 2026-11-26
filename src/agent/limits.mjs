// What the demo is allowed to spend, and on what.
//
// Three separate things, which are easy to confuse:
//
//   per IP rate limit   in budget.mjs, in memory, a speed bump against a script
//   per run call budget  in the signed token, 24 calls, enforced every turn
//   daily caps           here, durable when a store is configured
//
// The daily caps are the ones that stand between a public URL and a surprising
// bill, so they are counted in a store that survives a cold start, and the
// numbers come from the environment rather than from the code.

const DAY_TTL_SECONDS = 48 * 60 * 60;

export const DEFAULT_DAILY_CALLS = 600;
export const DEFAULT_DAILY_USD = 5;
export const DEFAULT_DAILY_RUNS = 120;

/** UTC, so the window does not move with the viewer. */
export function dayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function caps(env = {}) {
  return {
    calls: positive(env.DAILY_CALL_CAP, DEFAULT_DAILY_CALLS),
    usd: positive(env.DAILY_USD_CAP, DEFAULT_DAILY_USD),
    runs: positive(env.DAILY_RUN_CAP, DEFAULT_DAILY_RUNS),
  };
}

function positive(raw, fallback) {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const callsKey = (day) => `amc:day:${day}:calls`;
const usdKey = (day) => `amc:day:${day}:usd`;
const runsKey = (day) => `amc:day:${day}:runs`;
const runKey = (runId) => `amc:run:${runId}:calls`;

/** What today has cost so far. */
export async function dailySpend(store, now = Date.now()) {
  const day = dayKey(now);
  const [calls, usd, runs] = await Promise.all([
    store.read(callsKey(day)),
    store.read(usdKey(day)),
    store.read(runsKey(day)),
  ]);
  return { day, calls, usd, runs, durable: store.durable };
}

/**
 * Is there room for another turn today? Returns null when there is, and a
 * failure body when there is not.
 *
 * The message is written for whoever is looking at the screen, not for a log,
 * because the thing they can do about it is watch a recorded run.
 */
export async function checkDailyCaps(store, env, now = Date.now()) {
  const limit = caps(env);
  const spend = await dailySpend(store, now);

  if (spend.usd >= limit.usd) {
    return {
      error: "daily_cap_reached",
      limit: "usd",
      spent_usd: round(spend.usd),
      cap_usd: limit.usd,
      hint: "The live demo has spent its budget for today. A recorded run shows the same thing without calling the model.",
      recorded_runs_available: true,
    };
  }
  if (spend.calls >= limit.calls) {
    return {
      error: "daily_cap_reached",
      limit: "calls",
      spent_calls: spend.calls,
      cap_calls: limit.calls,
      hint: "The live demo has used its tool calls for today. A recorded run shows the same thing without calling the model.",
      recorded_runs_available: true,
    };
  }
  return null;
}

/** A new run counts against the day before it is allowed to start. */
export async function startRun(store, env, now = Date.now()) {
  const limit = caps(env);
  const day = dayKey(now);
  const runs = await store.bump(runsKey(day), 1, DAY_TTL_SECONDS);
  if (runs > limit.runs) {
    return {
      error: "daily_cap_reached",
      limit: "runs",
      started_runs: runs - 1,
      cap_runs: limit.runs,
      hint: "The live demo has started as many runs as it allows today. A recorded run shows the same thing without calling the model.",
      recorded_runs_available: true,
    };
  }
  return null;
}

/** Charge a finished turn to today. */
export async function chargeTurn(store, { calls = 0, usd = 0 }, now = Date.now()) {
  const day = dayKey(now);
  await Promise.all([
    calls ? store.bump(callsKey(day), calls, DAY_TTL_SECONDS) : null,
    usd ? store.bump(usdKey(day), usd, DAY_TTL_SECONDS) : null,
  ]);
}

/**
 * The replay hole the signed token cannot close on its own.
 *
 * A token is stateless, so an old one from the same run stays valid until it
 * expires, and a client could keep resending the turn that had two calls left
 * on it. Recording the highest count a run has reached makes a lower count
 * recognisable as a replay. Without a durable store this is still per instance,
 * which is better than nothing and is not claimed to be more.
 */
export async function checkRunReplay(store, claims) {
  if (!claims?.runId) return null;
  const seen = await store.read(runKey(claims.runId));
  if (seen > claims.calls) {
    return {
      error: "stale_run_token",
      hint: "That run has already gone further than this token says. Start a new run.",
      seen_calls: seen,
      token_calls: claims.calls,
    };
  }
  return null;
}

export async function recordRunProgress(store, runId, calls) {
  if (!runId) return;
  const key = runKey(runId);
  const seen = await store.read(key);
  if (calls > seen) await store.bump(key, calls - seen, 60 * 60);
}

const round = (v) => Math.round(v * 1e4) / 1e4;
