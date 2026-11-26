// Replay. No model, no tools, no network: a recording in, the same event
// stream out. Sleeping is injected so the suite does not actually wait.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { replayMission, gapFor, pickRecording, FLOOR_MS } from "./replay.mjs";
import { traceNumbers } from "./loop.mjs";

const dir = path.join(process.cwd(), "src/agent/recordings");
const load = (name) => JSON.parse(readFileSync(path.join(dir, name + ".json"), "utf8"));

const PROFITABLE = load("profitable");
const IMPOSSIBLE = load("impossible");

/** Records what it was asked to wait for instead of waiting. */
function fakeClock() {
  const waits = [];
  return { waits, sleep: async (ms) => waits.push(ms) };
}

test("every recording on disk is loadable and complete", () => {
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  assert.ok(files.length >= 3, `only found ${files.length} recordings`);
  for (const f of files) {
    const r = load(f.replace(/\.json$/, ""));
    assert.equal(typeof r.goal, "string");
    assert.equal(typeof r.live, "boolean", `${f} must say whether a model was asked`);
    assert.ok(Array.isArray(r.events) && r.events.length > 5, `${f} has too few events`);
    assert.equal(r.events.at(-1).type, "done", `${f} does not end with done`);
    assert.ok(r.events.every((e) => typeof e.at === "number"), `${f} has an event with no time`);
  }
});

test("a replay emits the recorded events in order and marks them replayed", async () => {
  const clock = fakeClock();
  const seen = [];
  const r = await replayMission(PROFITABLE, (e) => seen.push(e), { sleep: clock.sleep });

  assert.equal(r.ok, true);
  assert.equal(r.replayed, true);
  assert.equal(seen.length, PROFITABLE.events.length);
  assert.deepEqual(
    seen.map((e) => e.type),
    PROFITABLE.events.map((e) => e.type),
  );
  assert.ok(seen.every((e) => e.replayed === true), "the page must be able to tell it is a replay");
});

test("a replayed plan is the recorded plan, and it is still fully sourced", async () => {
  const clock = fakeClock();
  const r = await replayMission(PROFITABLE, () => {}, { sleep: clock.sleep });

  assert.deepEqual(r.plan, PROFITABLE.plan);
  const rows = traceNumbers(r.plan, r.events);
  assert.ok(rows.length > 0);
  assert.equal(rows.filter((x) => x.status === "untraced").length, 0);
});

test("the totals climb as the replay runs rather than arriving whole", async () => {
  const snapshots = [];
  await replayMission(PROFITABLE, (e) => snapshots.push(e.totals?.tool_calls ?? 0), {
    sleep: async () => {},
  });

  const final = snapshots.at(-1);
  assert.ok(final > 0, "no tool calls were counted");
  assert.ok(snapshots[1] < final, "the count should start below where it ends");
  for (let i = 1; i < snapshots.length; i++) {
    assert.ok(snapshots[i] >= snapshots[i - 1], "the count went backwards");
  }
});

test("a scripted recording still pauses, because its own gaps are too short to see", async () => {
  const clock = fakeClock();
  await replayMission(PROFITABLE, () => {}, { sleep: clock.sleep });

  assert.ok(clock.waits.length > 5);
  assert.ok(
    clock.waits.every((ms) => ms > 0),
    "every pause should be at least the floor for its event type",
  );
  const total = clock.waits.reduce((a, b) => a + b, 0);
  assert.ok(total > 4000, `the whole replay would take ${total} ms, which is too fast to read`);
});

test("a recorded gap longer than the floor is kept, and a silly one is capped", () => {
  assert.equal(gapFor(0, "thinking"), FLOOR_MS.thinking);
  assert.equal(gapFor(5000, "thinking"), 2500, "a very long pause is capped");
  assert.equal(gapFor(1500, "thinking"), 1500, "a real model pause is kept as recorded");
  assert.equal(gapFor(1200, "thinking", 2), 600, "pace halves the wait");
  assert.equal(gapFor(NaN, "tool_call_finished"), FLOOR_MS.tool_call_finished);
});

test("stopping a replay ends it where it stands", async () => {
  const controller = new AbortController();
  const seen = [];
  const r = await replayMission(
    PROFITABLE,
    (e) => {
      seen.push(e);
      if (e.type === "tool_call_finished") controller.abort();
    },
    { sleep: async () => {}, signal: controller.signal },
  );

  assert.equal(r.ok, false);
  assert.equal(r.events.at(-1).type, "stopped");
  assert.ok(seen.length < PROFITABLE.events.length);
});

test("a recording of a run that hit a limit replays as a failure, not a success", async () => {
  const limited = {
    ...PROFITABLE,
    events: [
      { type: "run_started", at: 1 },
      { type: "limit_reached", error: "budget_exhausted", at: 2 },
    ],
  };
  const r = await replayMission(limited, () => {}, { sleep: async () => {} });
  assert.equal(r.ok, false);
});

test("an empty recording reports itself instead of pretending to run", async () => {
  const r = await replayMission({ events: [] }, () => {}, { sleep: async () => {} });
  assert.equal(r.ok, false);
  assert.equal(r.events[0].error, "empty_recording");
});

test("the impossible goal replays with both of its failures intact", async () => {
  const r = await replayMission(IMPOSSIBLE, () => {}, { sleep: async () => {} });
  const errors = r.events
    .filter((e) => e.type === "tool_call_finished" && e.error)
    .map((e) => e.error);
  assert.ok(errors.includes("cargo_capacity_exceeded"), `saw ${errors}`);
  assert.ok(errors.includes("insufficient_propellant"), `saw ${errors}`);
  assert.equal(r.plan.feasible, false);
});

test("a goal picks the recording that answers it", async () => {
  const { RECORDINGS } = await import("./recordings/index.mjs").catch(() => ({ RECORDINGS: null }));
  // The index imports JSON, which node cannot do without a flag, so fall back
  // to building the same shape from disk when that import is unavailable.
  const list =
    RECORDINGS ??
    [
      { id: "profitable", match: ["most profitable", "profitable", "water"], ...PROFITABLE },
      { id: "cheapest", match: ["cheapest", "cheap"], ...load("cheapest") },
      { id: "impossible", match: ["10,000", "10000", "ten thousand"], ...IMPOSSIBLE },
    ];

  assert.equal(pickRecording(list, "Mine 10,000 tons with the fleet we have.").id, "impossible");
  assert.equal(pickRecording(list, "Plan me the cheapest possible round trip.").id, "cheapest");
  assert.equal(pickRecording(list, "Find the most profitable asteroid").id, "profitable");
  assert.equal(pickRecording(list, "something else entirely").id, "profitable", "falls back");
  assert.equal(pickRecording([], "anything"), null);
});
