// Loop tests. The tools are real and run in the nodejs wasm build; only the
// model is scripted, so nothing here costs anything.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

import { setEngine } from "./engine.mjs";
import { runMission, extractPlan, traceNumbers } from "./loop.mjs";
import { handleAgentRequest } from "./server.mjs";
import { mintRunToken, verifyRunToken, advanceRunToken, resetRateLimits } from "./budget.mjs";
import { offlineCreateMessage, resetOfflineModel } from "./offlineModel.mjs";
import { MAX_TOOL_CALLS } from "./systemPrompt.mjs";

const require = createRequire(import.meta.url);
setEngine(require("../../mining-physics/pkg-node/mining_physics.js"));

const ENV = { AGENT_SIGNING_SECRET: "loop-test-secret" };

/** Drives the real server handler in process, with the scripted model. */
function makeTransport(overrides = {}) {
  const sent = [];
  const transport = async (path, body) => {
    sent.push({ path, body });
    if (path === "/api/run") {
      const { token, runId } = mintRunToken(ENV);
      return { status: 200, json: { run_token: token, run_id: runId, calls_limit: MAX_TOOL_CALLS } };
    }
    return handleAgentRequest({
      body,
      ip: "test",
      env: ENV,
      createMessage: offlineCreateMessage,
      ...overrides,
    });
  };
  return { transport, sent };
}

beforeEach(() => {
  resetRateLimits();
  resetOfflineModel();
});

const GOALS = {
  profitable: "Find the most profitable asteroid I can reach, mine 500 tons, and bring it home.",
  cheapest: "Plan me the cheapest possible round trip.",
  impossible: "Mine 10,000 tons with the fleet we have.",
};

test("a profitable goal produces a plan whose every number is sourced", async () => {
  const { transport } = makeTransport();
  const r = await runMission(GOALS.profitable, () => {}, { transport });

  assert.equal(r.ok, true);
  assert.ok(r.plan, "no plan was returned");
  assert.equal(r.plan.ship_id, "ion-drifter");
  assert.equal(r.plan.target.asteroid_id, "101955");
  assert.ok(r.plan.economics.profit_usd > 0);

  const rows = traceNumbers(r.plan, r.events);
  const unsourced = rows.filter((x) => x.status === "untraced");
  assert.equal(unsourced.length, 0, `unsourced numbers: ${JSON.stringify(unsourced)}`);
  assert.ok(rows.filter((x) => x.status === "tool").length >= 6);
});

test("the plan numbers equal what the tools actually returned", async () => {
  const { transport } = makeTransport();
  const r = await runMission(GOALS.profitable, () => {}, { transport });

  const profitCall = r.events.find(
    (e) => e.type === "tool_call_finished" && e.name === "estimate_profit",
  );
  assert.equal(r.plan.economics.profit_usd, profitCall.output.profit_usd);
  assert.equal(r.plan.economics.revenue_usd, profitCall.output.revenue_usd);

  const transfer = r.events.find(
    (e) => e.type === "tool_call_finished" && e.name === "calculate_transfer",
  );
  assert.equal(r.plan.mission.delta_v_km_s, transfer.output.delta_v_km_s);
  assert.equal(r.plan.mission.propellant_tons, transfer.output.propellant_tons);
});

test("the cheapest goal is honest that the cheapest target loses money", async () => {
  const { transport } = makeTransport();
  const r = await runMission(GOALS.cheapest, () => {}, { transport });
  assert.equal(r.ok, true);
  assert.ok(r.plan.economics.profit_usd < 0, "expected the cheap target to lose money");
  assert.equal(traceNumbers(r.plan, r.events).filter((x) => x.status === "untraced").length, 0);
});

test("an impossible goal recovers twice and reports both limits", async () => {
  const { transport } = makeTransport();
  const r = await runMission(GOALS.impossible, () => {}, { transport });

  const errors = r.events
    .filter((e) => e.type === "tool_call_finished" && e.error)
    .map((e) => e.error);
  assert.ok(errors.includes("cargo_capacity_exceeded"), `errors seen: ${errors}`);
  assert.ok(errors.includes("insufficient_propellant"), `errors seen: ${errors}`);

  assert.equal(r.plan.feasible, false);
  assert.ok(r.plan.closest_achievable.tonnage_tons > 0);
  assert.ok(r.plan.closest_achievable.profit_usd > 0, "the fallback haul should still pay");
  assert.equal(traceNumbers(r.plan, r.events).filter((x) => x.status === "untraced").length, 0);
});

test("a tool error does not end the run", async () => {
  const { transport } = makeTransport();
  const r = await runMission(GOALS.impossible, () => {}, { transport });
  const firstError = r.events.findIndex((e) => e.type === "tool_call_finished" && e.error);
  const laterOk = r.events
    .slice(firstError + 1)
    .some((e) => e.type === "tool_call_finished" && !e.error);
  assert.ok(firstError >= 0 && laterOk, "the run should keep working after a tool error");
});

test("assistant content is sent back unchanged, thinking blocks included", async () => {
  // Stripping blocks to tidy the history loses the model's reasoning and, on
  // this model family, invalidates everything after it.
  const withThinking = async (args) => {
    const turns = args.messages.filter((m) => m.role === "assistant").length;
    if (turns === 0) {
      return {
        stop_reason: "tool_use",
        content: [
          { type: "thinking", thinking: "weighing the candidates", signature: "sig-abc" },
          { type: "text", text: "Checking the fleet." },
          { type: "tool_use", id: "t1", name: "list_ships", input: {} },
        ],
        usage: {},
      };
    }
    return { stop_reason: "end_turn", content: [{ type: "text", text: "no plan" }], usage: {} };
  };

  const { transport, sent } = makeTransport({ createMessage: withThinking });
  await runMission("anything", () => {}, { transport });

  const lastBody = sent.filter((s) => s.path === "/api/agent").at(-1).body;
  const assistant = lastBody.messages.find((m) => m.role === "assistant");
  assert.deepEqual(assistant.content, [
    { type: "thinking", thinking: "weighing the candidates", signature: "sig-abc" },
    { type: "text", text: "Checking the fleet." },
    { type: "tool_use", id: "t1", name: "list_ships", input: {} },
  ]);
});

test("all results for one turn go back in a single user message", async () => {
  const { transport, sent } = makeTransport();
  await runMission(GOALS.profitable, () => {}, { transport });

  const bodies = sent.filter((s) => s.path === "/api/agent");
  const multi = bodies
    .flatMap((b) => b.body.messages)
    .filter((m) => m.role === "user" && Array.isArray(m.content));
  assert.ok(multi.length > 0, "no tool result messages were sent");
  // The second turn of the profitable script answers two calls at once.
  assert.ok(
    multi.some((m) => m.content.length > 1),
    "parallel tool calls should come back in one message",
  );
  for (const m of multi) {
    assert.ok(m.content.every((b) => b.type === "tool_result"));
  }
});

test("every event carries a type and a timestamp", async () => {
  const seen = [];
  const { transport } = makeTransport();
  await runMission(GOALS.profitable, (e) => seen.push(e), { transport });

  assert.ok(seen.length > 8);
  for (const e of seen) {
    assert.equal(typeof e.type, "string");
    assert.equal(typeof e.at, "number");
  }
  const types = new Set(seen.map((e) => e.type));
  for (const expected of ["run_started", "thinking", "tool_call_started", "tool_call_finished", "final_plan", "done"]) {
    assert.ok(types.has(expected), `no ${expected} event was emitted`);
  }
});

test("a started and a finished event pair up for every call", async () => {
  const { transport } = makeTransport();
  const r = await runMission(GOALS.profitable, () => {}, { transport });
  const started = r.events.filter((e) => e.type === "tool_call_started").map((e) => e.id);
  const finished = r.events.filter((e) => e.type === "tool_call_finished").map((e) => e.id);
  assert.deepEqual(started, finished);
  assert.equal(new Set(started).size, started.length, "ids should be unique");
});

test("stopping the run aborts it between tool calls", async () => {
  const controller = new AbortController();
  const { transport } = makeTransport();
  const r = await runMission(
    GOALS.profitable,
    (e) => {
      if (e.type === "tool_call_finished") controller.abort();
    },
    { transport, signal: controller.signal },
  );
  assert.equal(r.ok, false);
  assert.equal(r.events.at(-1).type, "stopped");
});

test("an exhausted budget ends the run with limit_reached, not an error", async () => {
  const transport = async (path, body) => {
    if (path === "/api/run") {
      const { token } = mintRunToken(ENV);
      const spent = advanceRunToken(verifyRunToken(token, ENV), ENV, MAX_TOOL_CALLS);
      return { status: 200, json: { run_token: spent, run_id: "r", calls_limit: MAX_TOOL_CALLS } };
    }
    return handleAgentRequest({ body, ip: "test", env: ENV, createMessage: offlineCreateMessage });
  };
  const r = await runMission(GOALS.profitable, () => {}, { transport });
  assert.equal(r.ok, false);
  assert.equal(r.events.at(-1).type, "limit_reached");
  assert.equal(r.events.at(-1).error, "budget_exhausted");
});

test("a failure to start the run is reported and costs nothing", async () => {
  const transport = async () => ({ status: 500, json: { error: "missing_api_key" } });
  const r = await runMission(GOALS.profitable, () => {}, { transport });
  assert.equal(r.ok, false);
  assert.equal(r.events[0].type, "error");
  assert.equal(r.totals.tool_calls, 0);
});

test("the run never exceeds the tool call budget", async () => {
  const { transport } = makeTransport();
  for (const goal of Object.values(GOALS)) {
    resetOfflineModel();
    const r = await runMission(goal, () => {}, { transport });
    assert.ok(
      r.totals.tool_calls <= MAX_TOOL_CALLS,
      `${goal} used ${r.totals.tool_calls} calls`,
    );
  }
});

test("cost and token totals accumulate across turns", async () => {
  const { transport } = makeTransport();
  const r = await runMission(GOALS.profitable, () => {}, { transport });
  assert.ok(r.totals.turns > 1);
  assert.ok(r.totals.input_tokens > 0);
  assert.ok(r.totals.output_tokens > 0);
  assert.ok(r.totals.cost_usd > 0);
});

test("extractPlan survives text with no JSON and text with broken JSON", () => {
  assert.equal(extractPlan("just prose"), null);
  assert.equal(extractPlan("```json\n{not json}\n```"), null);
  assert.equal(extractPlan(undefined), null);
  assert.deepEqual(extractPlan('```json\n{"a":1}\n```'), { a: 1 });
});

test("a number whose source names a tool that never ran counts as unsourced", () => {
  const plan = { economics: { profit_usd: 5 }, sources: { "economics.profit_usd": "estimate_profit" } };
  const rows = traceNumbers(plan, []);
  assert.equal(rows[0].status, "untraced");
});

test("a number whose source names a tool that errored counts as unsourced", () => {
  const plan = { economics: { profit_usd: 5 }, sources: { "economics.profit_usd": "estimate_profit" } };
  const events = [
    { type: "tool_call_finished", id: "t1", name: "estimate_profit", error: "insufficient_propellant" },
  ];
  assert.equal(traceNumbers(plan, events)[0].status, "untraced");
});
