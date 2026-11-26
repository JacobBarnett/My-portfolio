// Runs under `node --test`, not under Jest, because it loads the nodejs wasm
// build directly. Named with a dash so Create React App's Jest glob skips it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

import { setEngine } from "./engine.mjs";
import { TOOL_DEFINITIONS, TOOL_NAMES, runTool } from "./tools.mjs";

const require = createRequire(import.meta.url);
setEngine(require("../../mining-physics/pkg-node/mining_physics.js"));

// One sample input per tool, so "every tool runs once" is a real assertion
// rather than a loop over the easy ones.
const SAMPLES = {
  get_assumptions: {},
  list_ships: {},
  search_asteroids: { max_delta_v_km_s: 7, composition: "water", limit: 5 },
  get_asteroid_details: { asteroid_id: "101955" },
  calculate_transfer: { asteroid_id: "101955", ship_id: "ion-drifter", payload_tons: 500 },
  estimate_mining: { asteroid_id: "101955", ship_id: "ion-drifter", target_tons: 500 },
  estimate_profit: { asteroid_id: "101955", ship_id: "ion-drifter", tons: 500 },
  check_ship: { asteroid_id: "101955", ship_id: "ion-drifter", target_tons: 500 },
  compare_candidates: {
    asteroid_ids: ["101955", "162173", "2010-nu71"],
    ship_id: "ion-drifter",
    target_tons: 500,
  },
  simulate_mission: { asteroid_id: "101955", ship_id: "ion-drifter", tons: 500 },
};

test("the engine reports the same tools the definitions declare", async () => {
  const { engineToolNames } = await import("./engine.mjs");
  const fromEngine = await engineToolNames();
  assert.deepEqual([...fromEngine].sort(), [...TOOL_NAMES].sort());
});

test("every tool has a model facing description and a schema", () => {
  assert.equal(TOOL_DEFINITIONS.length, 10);
  for (const t of TOOL_DEFINITIONS) {
    assert.ok(t.name, "a tool has no name");
    assert.ok(t.description.length > 120, `${t.name} description is too thin for the model`);
    assert.equal(t.input_schema.type, "object", `${t.name} schema is not an object`);
    for (const req of t.input_schema.required ?? []) {
      assert.ok(t.input_schema.properties[req], `${t.name} requires ${req} but does not define it`);
    }
  }
});

test("every tool runs once with sample input and returns no error", async () => {
  for (const name of TOOL_NAMES) {
    const r = await runTool(name, SAMPLES[name]);
    assert.equal(r.error, null, `${name} errored: ${JSON.stringify(r.output)}`);
    assert.equal(r.name, name);
    assert.equal(typeof r.output, "object");
    assert.ok(r.ms >= 0, `${name} reported no duration`);
  }
});

test("an unknown tool name comes back as data, not a throw", async () => {
  const r = await runTool("open_the_pod_bay_doors", {});
  assert.equal(r.error, "unknown_tool");
  assert.deepEqual(r.output.available, TOOL_NAMES);
});

test("a tool error is reported on the result rather than thrown", async () => {
  const r = await runTool("calculate_transfer", {
    asteroid_id: "101955",
    ship_id: "hauler-7",
    payload_tons: 500,
  });
  assert.equal(r.error, "insufficient_propellant");
  assert.ok(r.output.needed_tons > r.output.available_tons);
  assert.ok(r.output.hint.length > 0);
});

test("missing required input is a typed error", async () => {
  const r = await runTool("estimate_profit", { ship_id: "ion-drifter", tons: 10 });
  assert.equal(r.error, "missing_field");
  assert.equal(r.output.field, "asteroid_id");
});

test("compare_candidates matches estimate_profit row by row", async () => {
  const cmp = await runTool("compare_candidates", SAMPLES.compare_candidates);
  assert.equal(cmp.error, null);
  for (const row of cmp.output.candidates) {
    const one = await runTool("estimate_profit", {
      asteroid_id: row.asteroid_id,
      ship_id: "ion-drifter",
      tons: 500,
    });
    assert.equal(row.profit_usd, one.output.profit_usd, `${row.asteroid_id} disagreed`);
  }
});

test("the simulated timeline is playable and adds up", async () => {
  const r = await runTool("simulate_mission", SAMPLES.simulate_mission);
  const total = r.output.timeline.reduce((s, f) => s + f.duration_days, 0);
  assert.ok(Math.abs(total - r.output.totals.mission_days) < 0.05);
  assert.equal(r.output.timeline.at(-1).phase, "COMPLETE");
  assert.equal(r.output.timeline.at(-1).cargo_tons, 500);
});
