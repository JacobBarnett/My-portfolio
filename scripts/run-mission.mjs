// Run one goal end to end and print the event log and the spend.
//
//   node scripts/run-mission.mjs                        # all three test goals, offline
//   node scripts/run-mission.mjs --live "mine 500 tons" # real model, needs a key
//   node scripts/run-mission.mjs --save runs            # write event logs as JSON
//
// Offline is the default and uses the scripted stand in, so it costs nothing.
// The tools are real either way: they run in the same wasm the browser loads.

import { createRequire } from "node:module";
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const require = createRequire(import.meta.url);

// Load .env if present, so a local key works without exporting it.
const envFile = path.join(root, ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const { setEngine } = await import(path.join(root, "src/agent/engine.mjs"));
setEngine(require(path.join(root, "mining-physics/pkg-node/mining_physics.js")));

const { runMission, traceNumbers } = await import(path.join(root, "src/agent/loop.mjs"));
const { handleAgentRequest } = await import(path.join(root, "src/agent/server.mjs"));
const { mintRunToken } = await import(path.join(root, "src/agent/budget.mjs"));
const { offlineCreateMessage, resetOfflineModel } = await import(
  path.join(root, "src/agent/offlineModel.mjs")
);

const args = process.argv.slice(2);
const live = args.includes("--live");
const saveAt = args.includes("--save") ? args[args.indexOf("--save") + 1] : null;
const goals = args.filter((a) => !a.startsWith("--") && a !== saveAt);

const GOALS = goals.length
  ? goals
  : [
      "Find the most profitable asteroid I can reach, mine 500 tons, and bring it home.",
      "Plan me the cheapest possible round trip.",
      "Mine 10,000 tons with the fleet we have.",
    ];

if (live && !process.env.ANTHROPIC_API_KEY) {
  console.error("--live needs ANTHROPIC_API_KEY. Put it in .env or export it.");
  process.exit(1);
}
if (!live && !process.env.AGENT_SIGNING_SECRET) {
  process.env.AGENT_SIGNING_SECRET = "offline-dev-secret";
}

// Drive the real handler in process, so there is no server to start.
const transport = async (pathName, body) => {
  if (pathName === "/api/run") {
    const { token, runId } = mintRunToken(process.env);
    return { status: 200, json: { run_token: token, run_id: runId, calls_limit: 24 } };
  }
  return handleAgentRequest({
    body,
    ip: "cli",
    env: process.env,
    ...(live ? {} : { createMessage: offlineCreateMessage }),
  });
};

const money = (n) => (n == null ? "n/a" : "$" + Number(n).toLocaleString("en-US"));
const pad = (s, n) => String(s).padEnd(n);
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 48);

// The three demo goals save under stable names, because the browser imports
// those names statically and a recorded live run has to be able to replace a
// recorded scripted one without anybody editing an index.
const RECORDING_NAMES = [
  [["10,000", "10000"], "impossible"],
  [["cheapest", "cheap"], "cheapest"],
  [["most profitable", "profitable"], "profitable"],
];

const recordingName = (goal) => {
  const g = goal.toLowerCase();
  for (const [words, name] of RECORDING_NAMES) {
    if (words.some((w) => g.includes(w))) return name;
  }
  return slugify(goal);
};

let failures = 0;

for (const goal of GOALS) {
  resetOfflineModel();
  console.log("\n" + "=".repeat(94));
  console.log("GOAL  " + goal);
  console.log(
    "MODE  " +
      (live
        ? "live, " + (process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5")
        : "offline scripted model, real wasm tools"),
  );
  console.log("=".repeat(94));

  const t0 = Date.now();
  const result = await runMission(
    goal,
    (e) => {
      if (e.type === "thinking") {
        console.log("\n  " + e.text.split("\n")[0]);
      } else if (e.type === "tool_call_started") {
        console.log("    -> " + pad(e.name, 22) + " " + JSON.stringify(e.input).slice(0, 78));
      } else if (e.type === "tool_call_finished") {
        const tag = e.error ? "ERROR " + e.error : "ok";
        console.log("       " + pad("", 22) + " " + pad(tag, 30) + " " + e.ms + " ms");
      } else if (e.type === "limit_reached" || e.type === "error") {
        console.log(
          "\n  [" + e.type + "] " + e.error + " " + JSON.stringify(e.detail ?? {}).slice(0, 160),
        );
      }
    },
    { transport },
  );

  const { totals, plan, events } = result;
  console.log(
    "\n  turns " +
      totals.turns +
      "   tool calls " +
      totals.tool_calls +
      "   tokens in " +
      totals.input_tokens +
      " out " +
      totals.output_tokens +
      "   estimated cost $" +
      totals.cost_usd.toFixed(4) +
      "   wall " +
      (Date.now() - t0) +
      " ms",
  );

  if (plan) {
    const rows = traceNumbers(plan, events);
    const untraced = rows.filter((r) => r.status === "untraced");
    const stated = rows.filter((r) => r.status === "stated");
    console.log("\n  PLAN");
    if (plan.feasible === false) {
      console.log(
        "    not feasible: " +
          plan.blocking_constraint +
          " then " +
          plan.second_constraint +
          ", largest hold in the fleet " +
          plan.largest_hold_in_fleet_tons +
          " tons",
      );
      console.log(
        "    closest achievable: " +
          plan.closest_achievable?.tonnage_tons +
          " t for profit " +
          money(plan.closest_achievable?.profit_usd),
      );
    } else {
      console.log(
        "    target " + plan.target?.asteroid_id + " (" + plan.target?.name + ")  ship " + plan.ship_id,
      );
      console.log(
        "    delta v " +
          plan.mission?.delta_v_km_s +
          " km/s   mission " +
          plan.mission?.mission_days +
          " days   propellant " +
          plan.mission?.propellant_tons +
          " t",
      );
      console.log(
        "    revenue " +
          money(plan.economics?.revenue_usd) +
          "   cost " +
          money(plan.economics?.cost_usd) +
          "   profit " +
          money(plan.economics?.profit_usd),
      );
    }
    console.log(
      "\n  PROVENANCE  " +
        rows.filter((r) => r.status === "tool").length +
        " of " +
        rows.length +
        " numbers traced to a tool call, " +
        stated.length +
        " stated as the operator's own, " +
        untraced.length +
        " unsourced",
    );
    for (const r of stated) console.log("    stated    " + r.path + " = " + r.value);
    for (const r of untraced) console.log("    UNSOURCED " + r.path + " = " + r.value + "  (claimed: " + r.tool + ")");
    if (untraced.length) failures++;
  } else if (result.ok) {
    console.log("\n  no JSON plan found in the final answer");
    failures++;
  }

  if (saveAt) {
    mkdirSync(saveAt, { recursive: true });
    const file = path.join(saveAt, recordingName(goal) + ".json");
    writeFileSync(
      file,
      JSON.stringify(
        {
          goal,
          // Whether a model was actually asked. The page says which, because a
          // recording of the scripted stand in is not a recording of the model.
          live,
          recorded_at: new Date().toISOString(),
          model: live ? process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5" : "scripted stand in",
          totals,
          plan,
          events,
        },
        null,
        1,
      ) + "\n",
    );
    console.log("\n  saved " + file);
  }
}

console.log("");
process.exit(failures ? 1 : 0);
