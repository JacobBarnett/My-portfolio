// Caps and counters. No key and no spend: the store and the model are injected.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { createStore, resetMemoryStore } from "./store.mjs";
import {
  caps,
  dayKey,
  dailySpend,
  checkDailyCaps,
  chargeTurn,
  startRun,
  checkRunReplay,
  recordRunProgress,
  DEFAULT_DAILY_USD,
  DEFAULT_DAILY_CALLS,
} from "./limits.mjs";
import { handleAgentRequest, handleRunStart } from "./server.mjs";
import { mintRunToken, verifyRunToken, resetRateLimits } from "./budget.mjs";

const ENV = { AGENT_SIGNING_SECRET: "limits-secret", ANTHROPIC_API_KEY: "sk-ant-test" };
const GOAL = "Find the most profitable asteroid and mine 500 tons.";

beforeEach(() => {
  resetMemoryStore();
  resetRateLimits();
});

const reply = (usage = {}) => async () => ({
  model: "test-model",
  stop_reason: "end_turn",
  content: [{ type: "text", text: "done" }],
  usage,
});

// --------------------------------------------------------------- the store

test("with nothing configured the store is memory and says it is not durable", () => {
  const store = createStore({});
  assert.equal(store.kind, "memory");
  assert.equal(store.durable, false);
});

test("a memory counter adds up and reads back", async () => {
  const store = createStore({});
  assert.equal(await store.read("k"), 0);
  assert.equal(await store.bump("k", 2.5, 60), 2.5);
  assert.equal(await store.bump("k", 1.5, 60), 4);
  assert.equal(await store.read("k"), 4);
});

test("a configured REST store is used and reports as durable", async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, auth: init.headers.authorization });
    return { ok: true, json: async () => ({ result: "7" }) };
  };
  const store = createStore(
    { KV_REST_API_URL: "https://example.upstash.io/", KV_REST_API_TOKEN: "t0ken" },
    fetchImpl,
  );
  assert.equal(store.kind, "rest");
  assert.equal(await store.bump("amc:day:x:usd", 0.5, 120), 7);
  assert.equal(store.durable, true);
  assert.match(seen[0].url, /^https:\/\/example\.upstash\.io\/incrbyfloat\//);
  assert.match(seen[1].url, /\/expire\//);
  assert.equal(seen[0].auth, "Bearer t0ken");
});

test("a store that is down falls back to memory rather than taking the demo down", async () => {
  const store = createStore(
    { UPSTASH_REDIS_REST_URL: "https://down.example", UPSTASH_REDIS_REST_TOKEN: "t" },
    async () => ({ ok: false, status: 500, json: async () => ({}) }),
  );
  assert.equal(await store.bump("k", 3, 60), 3);
  assert.equal(await store.bump("k", 1, 60), 4);
  assert.equal(store.durable, false, "a degraded store must not claim to be durable");
});

// ---------------------------------------------------------------- the caps

test("the caps come from the environment and fall back to sane numbers", () => {
  assert.deepEqual(caps({ DAILY_CALL_CAP: "50", DAILY_USD_CAP: "2", DAILY_RUN_CAP: "9" }), {
    calls: 50,
    usd: 2,
    runs: 9,
  });
  const fallback = caps({ DAILY_USD_CAP: "not a number" });
  assert.equal(fallback.usd, DEFAULT_DAILY_USD);
  assert.equal(fallback.calls, DEFAULT_DAILY_CALLS);
  assert.equal(caps({ DAILY_USD_CAP: "-5" }).usd, DEFAULT_DAILY_USD, "a negative cap is not a cap");
});

test("the day is UTC so the window does not move with the viewer", () => {
  assert.equal(dayKey(Date.UTC(2026, 11, 9, 23, 30)), "2026-12-09");
  assert.equal(dayKey(Date.UTC(2026, 11, 10, 0, 30)), "2026-12-10");
});

test("spend accumulates and a new day starts clean", async () => {
  const store = createStore({});
  const demo = Date.UTC(2026, 11, 9, 12);
  await chargeTurn(store, { calls: 9, usd: 0.21 }, demo);
  await chargeTurn(store, { calls: 5, usd: 0.07 }, demo);

  const today = await dailySpend(store, demo);
  assert.equal(today.calls, 14);
  assert.ok(Math.abs(today.usd - 0.28) < 1e-9);

  const tomorrow = await dailySpend(store, Date.UTC(2026, 11, 10, 12));
  assert.equal(tomorrow.calls, 0);
  assert.equal(tomorrow.usd, 0);
});

test("the dollar cap stops the day and offers a recorded run", async () => {
  const store = createStore({});
  const env = { ...ENV, DAILY_USD_CAP: "0.5" };
  assert.equal(await checkDailyCaps(store, env), null);

  await chargeTurn(store, { usd: 0.6 });
  const capped = await checkDailyCaps(store, env);
  assert.equal(capped.error, "daily_cap_reached");
  assert.equal(capped.limit, "usd");
  assert.equal(capped.recorded_runs_available, true);
  assert.match(capped.hint, /recorded run/);
});

test("the call cap stops the day too", async () => {
  const store = createStore({});
  const env = { ...ENV, DAILY_CALL_CAP: "10" };
  await chargeTurn(store, { calls: 10 });
  const capped = await checkDailyCaps(store, env);
  assert.equal(capped.limit, "calls");
});

test("the run cap counts starts, and the one that trips it is refused", async () => {
  const store = createStore({});
  const env = { ...ENV, DAILY_RUN_CAP: "2" };
  assert.equal(await startRun(store, env), null);
  assert.equal(await startRun(store, env), null);
  const third = await startRun(store, env);
  assert.equal(third.limit, "runs");
  assert.equal(third.cap_runs, 2);
});

// ------------------------------------------------------- the replay hole

test("a token from earlier in the same run is recognised as a replay", async () => {
  const store = createStore({});
  await recordRunProgress(store, "run-1", 9);

  assert.equal(await checkRunReplay(store, { runId: "run-1", calls: 9 }), null);
  const stale = await checkRunReplay(store, { runId: "run-1", calls: 4 });
  assert.equal(stale.error, "stale_run_token");
  assert.equal(stale.seen_calls, 9);
});

test("progress only ever moves forward", async () => {
  const store = createStore({});
  await recordRunProgress(store, "run-2", 5);
  await recordRunProgress(store, "run-2", 3);
  assert.equal(await checkRunReplay(store, { runId: "run-2", calls: 5 }), null);
});

// ----------------------------------------------------- through the handler

test("a run cannot start on a capped day, and the message points at recordings", async () => {
  const store = createStore({});
  await chargeTurn(store, { usd: 9 });
  const res = await handleRunStart({ ip: "1.1.1.1", env: { ...ENV, DAILY_USD_CAP: "1" }, store });
  assert.equal(res.status, 429);
  assert.equal(res.json.error, "daily_cap_reached");
  assert.equal(res.json.recorded_runs_available, true);
});

test("a started run reports the day's spend so the UI can show it", async () => {
  const store = createStore({});
  const res = await handleRunStart({ ip: "1.1.1.2", env: ENV, store });
  assert.equal(res.status, 200);
  assert.equal(res.json.today.runs, 1);
  assert.equal(res.json.today.durable, false, "memory counting must be reported honestly");
});

test("with no key a run start says so and still offers recordings", async () => {
  const res = await handleRunStart({ ip: "1.1.1.3", env: {}, store: createStore({}) });
  assert.equal(res.status, 500);
  assert.equal(res.json.error, "missing_api_key");
  assert.equal(res.json.recorded_runs_available, true);
});

test("a turn is charged to the day and the day is reported back", async () => {
  const store = createStore({});
  const { token } = mintRunToken(ENV);
  const res = await handleAgentRequest({
    body: { run_token: token, messages: [{ role: "user", content: GOAL }] },
    ip: "2.2.2.2",
    env: ENV,
    store,
    createMessage: reply({ input_tokens: 1000, output_tokens: 500 }),
  });

  assert.equal(res.status, 200);
  assert.ok(res.json.today.usd > 0, "the turn should have cost something");
  const today = await dailySpend(store, Date.now());
  assert.ok(Math.abs(today.usd - res.json.today.usd) < 1e-9);
});

test("the model is never called once the day is capped", async () => {
  const store = createStore({});
  await chargeTurn(store, { usd: 5 });
  let called = false;
  const { token } = mintRunToken(ENV);
  const res = await handleAgentRequest({
    body: { run_token: token, messages: [{ role: "user", content: GOAL }] },
    ip: "3.3.3.3",
    env: { ...ENV, DAILY_USD_CAP: "1" },
    store,
    createMessage: async () => {
      called = true;
      return { content: [], usage: {} };
    },
  });

  assert.equal(res.status, 429);
  assert.equal(res.json.error, "daily_cap_reached");
  assert.equal(called, false, "a capped day must not reach the model");
});

test("a replayed token is refused by the handler", async () => {
  const store = createStore({});
  const { token } = mintRunToken(ENV);
  const claims = verifyRunToken(token, ENV);
  await recordRunProgress(store, claims.runId, 6);

  const res = await handleAgentRequest({
    body: { run_token: token, messages: [{ role: "user", content: GOAL }] },
    ip: "4.4.4.4",
    env: ENV,
    store,
    createMessage: reply(),
  });
  assert.equal(res.status, 409);
  assert.equal(res.json.error, "stale_run_token");
});

test("a refusal still costs the day, because it still cost tokens", async () => {
  const store = createStore({});
  const { token } = mintRunToken(ENV);
  await handleAgentRequest({
    body: { run_token: token, messages: [{ role: "user", content: GOAL }] },
    ip: "5.5.5.5",
    env: ENV,
    store,
    createMessage: async () => ({
      stop_reason: "refusal",
      stop_details: { type: "refusal", category: "cyber" },
      content: [],
      usage: { input_tokens: 800, output_tokens: 20 },
    }),
  });
  const today = await dailySpend(store, Date.now());
  assert.ok(today.usd > 0, "a refusal was free, which it is not");
});
