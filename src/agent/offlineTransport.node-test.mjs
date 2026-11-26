// The scripted transport is what Mission Control falls back to when there is no
// key, so it has to produce the same response shape the server does and it has
// to honor the same ceiling.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

import { setEngine } from "./engine.mjs";
import { runMission, traceNumbers } from "./loop.mjs";
import { makeOfflineTransport } from "./offlineTransport.mjs";
import { resetOfflineModel } from "./offlineModel.mjs";
import { MAX_TOOL_CALLS } from "./systemPrompt.mjs";

const require = createRequire(import.meta.url);
setEngine(require("../../mining-physics/pkg-node/mining_physics.js"));

const GOAL = "Find the most profitable asteroid I can reach, mine 500 tons, and bring it home.";

beforeEach(() => resetOfflineModel());

test("a scripted run plans a mission with no server and no key", async () => {
  const transport = makeOfflineTransport({ delayMs: 0 });
  const r = await runMission(GOAL, () => {}, { transport });

  assert.equal(r.ok, true);
  assert.equal(r.plan.target.asteroid_id, "101955");
  assert.ok(r.totals.tool_calls > 0);
  assert.ok(r.totals.cost_usd > 0, "the cost figure should still be computed");
  assert.equal(traceNumbers(r.plan, r.events).filter((x) => x.status === "untraced").length, 0);
});

test("the response carries the fields the UI reads", async () => {
  const transport = makeOfflineTransport({ delayMs: 0 });
  await transport("/api/run", {});
  const res = await transport("/api/agent", { messages: [{ role: "user", content: GOAL }] });

  assert.equal(res.status, 200);
  for (const key of ["run_token", "stop_reason", "content", "usage", "calls_used", "calls_limit"]) {
    assert.ok(key in res.json, `the response is missing ${key}`);
  }
  assert.equal(res.json.calls_limit, MAX_TOOL_CALLS);
  assert.equal(typeof res.json.usage.usd, "number");
});

test("the ceiling is still enforced without the server", async () => {
  const transport = makeOfflineTransport({ delayMs: 0 });
  await transport("/api/run", {});

  let last;
  for (let i = 0; i < 40; i++) {
    last = await transport("/api/agent", { messages: [{ role: "user", content: GOAL }] });
    if (last.status !== 200) break;
  }
  assert.equal(last.status, 429);
  assert.equal(last.json.error, "budget_exhausted");
});

test("calling the factory again starts a clean run", async () => {
  const a = makeOfflineTransport({ delayMs: 0 });
  const first = await runMission(GOAL, () => {}, { transport: a });
  const b = makeOfflineTransport({ delayMs: 0 });
  const second = await runMission(GOAL, () => {}, { transport: b });

  assert.equal(first.totals.tool_calls, second.totals.tool_calls);
  assert.deepEqual(first.plan.economics, second.plan.economics);
});
