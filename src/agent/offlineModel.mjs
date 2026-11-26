// A scripted stand-in for the model.
//
// It is not a model and it does not pretend to be one. It exists so the loop,
// the budget, the tool plumbing and the event stream can be exercised end to end
// with no API key and no spend, and so the three test goals are reproducible.
// It reads the real tool results out of the conversation and builds its final
// plan from them, so the numbers it reports are the engine's, not invented.
//
// Step 5 turns the event logs these runs produce into the recorded runs that
// back the live demo when the network is not cooperating.

let counter = 0;
const nextId = () => `toolu_offline_${++counter}`;

export function resetOfflineModel() {
  counter = 0;
}

const USAGE = { input_tokens: 2400, output_tokens: 320, cache_read_input_tokens: 0, cache_creation_input_tokens: 1800 };
const CACHED = { input_tokens: 600, output_tokens: 280, cache_read_input_tokens: 1800, cache_creation_input_tokens: 0 };

const reply = (content, { first = false, stop = "tool_use" } = {}) => ({
  model: "offline-script",
  stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : stop,
  content,
  usage: first ? USAGE : CACHED,
});

const text = (t) => ({ type: "text", text: t });
const use = (name, input) => ({ type: "tool_use", id: nextId(), name, input });

/** Every tool result so far, parsed, keyed by tool name. */
function resultsByTool(messages) {
  const byId = new Map();
  const out = {};
  for (const m of messages) {
    if (m.role === "assistant" && Array.isArray(m.content)) {
      for (const b of m.content) if (b.type === "tool_use") byId.set(b.id, b.name);
    }
    if (m.role === "user" && Array.isArray(m.content)) {
      for (const b of m.content) {
        if (b.type !== "tool_result") continue;
        const name = byId.get(b.tool_use_id);
        if (!name) continue;
        try {
          (out[name] ??= []).push(JSON.parse(b.content));
        } catch {
          /* a tool result that is not JSON is not something this script uses */
        }
      }
    }
  }
  return out;
}

const SHIP = "ion-drifter";
const TONS = 500;

function planBlock(seen, { target, rejected, risks }) {
  const transfer = (seen.calculate_transfer ?? []).at(-1) ?? {};
  const profit = (seen.estimate_profit ?? []).at(-1) ?? {};
  const plan = {
    target: {
      asteroid_id: target.asteroid_id,
      name: target.name,
      why_this_one: target.why,
    },
    ship_id: SHIP,
    mission: {
      delta_v_km_s: transfer.delta_v_km_s ?? null,
      travel_days: transfer.travel_days ?? null,
      mission_days: profit.mission_days ?? transfer.mission_days ?? null,
      propellant_tons: transfer.propellant_tons ?? null,
      tonnage_tons: TONS,
    },
    economics: {
      revenue_usd: profit.revenue_usd ?? null,
      cost_usd: profit.cost_usd ?? null,
      profit_usd: profit.profit_usd ?? null,
    },
    candidates_considered: rejected,
    risks,
    sources: {
      "mission.delta_v_km_s": "calculate_transfer",
      "mission.travel_days": "calculate_transfer",
      "mission.mission_days": "estimate_profit",
      "mission.propellant_tons": "calculate_transfer",
      "mission.tonnage_tons": "user_goal",
      "economics.revenue_usd": "estimate_profit",
      "economics.cost_usd": "estimate_profit",
      "economics.profit_usd": "estimate_profit",
    },
  };
  return "```json\n" + JSON.stringify(plan, null, 2) + "\n```";
}

/** The three scripted goals. Matched on a keyword in the goal text. */
function script(goal) {
  const g = goal.toLowerCase();
  if (g.includes("10,000") || g.includes("10000") || g.includes("impossible")) return "impossible";
  if (g.includes("cheap")) return "cheapest";
  return "profitable";
}

const STEPS = {
  profitable: [
    () => [text("Starting with the fleet and the catalogue."), use("list_ships", {}), use("search_asteroids", { composition: "water", limit: 6 })],
    (seen) => {
      const ids = (seen.search_asteroids?.[0]?.asteroids ?? []).slice(0, 4).map((a) => a.id);
      return [
        text("Four water bearing candidates. Costing them all in one call rather than one at a time."),
        use("compare_candidates", { asteroid_ids: ids, ship_id: SHIP, target_tons: TONS }),
        use("get_assumptions", {}),
      ];
    },
    (seen) => {
      const best = seen.compare_candidates?.[0]?.best_by_profit ?? "101955";
      return [
        text(`${best} leads on profit. Pulling the detail and the transfer for it.`),
        use("get_asteroid_details", { asteroid_id: best }),
        use("calculate_transfer", { asteroid_id: best, ship_id: SHIP, payload_tons: TONS }),
        use("estimate_mining", { asteroid_id: best, ship_id: SHIP, target_tons: TONS }),
        use("estimate_profit", { asteroid_id: best, ship_id: SHIP, tons: TONS }),
      ];
    },
    (seen) => {
      const best = seen.compare_candidates?.[0]?.best_by_profit ?? "101955";
      return [text("Feasible and profitable. Building the timeline."), use("simulate_mission", { asteroid_id: best, ship_id: SHIP, tons: TONS })];
    },
    (seen) => {
      const rows = seen.compare_candidates?.[0]?.candidates ?? [];
      const best = seen.compare_candidates?.[0]?.best_by_profit;
      const winner = rows.find((r) => r.asteroid_id === best) ?? {};
      const details = (seen.get_asteroid_details ?? []).at(-1) ?? {};
      return [
        text(
          planBlock(seen, {
            target: {
              asteroid_id: best,
              name: winner.name ?? details.name ?? best,
              why: `Highest profit of the candidates costed, with composition from ${details.composition_source ?? "an inference"}.`,
            },
            rejected: rows
              .filter((r) => r.asteroid_id !== best)
              .map((r) => ({
                asteroid_id: r.asteroid_id,
                profit_usd: r.profit_usd,
                rejected_because: r.profit_usd < 0 ? "loses money at this tonnage" : "lower profit than the winner",
              })),
            risks: [
              "Water price is an avoided launch cost, not a market price, so revenue moves with launch costs.",
              "Composition is an inference. Check composition_source before committing capital.",
            ],
          }) +
            "\n\nThis target won on composition, not on proximity. The cheapest asteroid to reach in the catalogue is stony, and stony ore is worth a few hundred dollars a ton against a few hundred thousand for water bearing ore, so a lower delta v could not come close to closing that gap.",
        ),
      ];
    },
  ],
  cheapest: [
    () => [text("Looking for the lowest delta v targets and the fleet."), use("list_ships", {}), use("search_asteroids", { max_delta_v_km_s: 5, limit: 5 })],
    (seen) => {
      const ids = (seen.search_asteroids?.[0]?.asteroids ?? []).slice(0, 3).map((a) => a.id);
      return [text("Costing the three cheapest to reach."), use("compare_candidates", { asteroid_ids: ids, ship_id: SHIP, target_tons: TONS })];
    },
    (seen) => {
      const rows = seen.compare_candidates?.[0]?.candidates ?? [];
      const pick = rows.slice().sort((a, b) => (b.profit_usd ?? 0) - (a.profit_usd ?? 0))[0] ?? {};
      return [
        text("Cheapest to reach is not the same as best. Getting the transfer and the economics for the least bad of them."),
        use("calculate_transfer", { asteroid_id: pick.asteroid_id, ship_id: SHIP, payload_tons: TONS }),
        use("estimate_profit", { asteroid_id: pick.asteroid_id, ship_id: SHIP, tons: TONS }),
      ];
    },
    (seen) => {
      const rows = seen.compare_candidates?.[0]?.candidates ?? [];
      const profit = (seen.estimate_profit ?? []).at(-1) ?? {};
      const pick = rows.slice().sort((a, b) => (b.profit_usd ?? 0) - (a.profit_usd ?? 0))[0] ?? {};
      return [
        text(
          planBlock(seen, {
            target: { asteroid_id: pick.asteroid_id, name: pick.name ?? pick.asteroid_id, why: "Lowest delta v band in the catalogue, as asked." },
            rejected: rows
              .filter((r) => r.asteroid_id !== pick.asteroid_id)
              .map((r) => ({ asteroid_id: r.asteroid_id, profit_usd: r.profit_usd, rejected_because: "higher delta v for no better return" })),
            risks: ["Every target in this delta v band is stony, so the ore is close to worthless and the mission loses money."],
          }) +
            `\n\nYou asked for the cheapest round trip and this is it, but it does not pay. Profit comes out at ${profit.profit_usd ?? "a large negative number"} dollars, because operating cost and ship amortisation do not care how little delta v you spent. If the goal is to make money rather than to save delta v, ask for the most profitable mission instead.`,
        ),
      ];
    },
  ],
  impossible: [
    () => [text("That is a very large haul. Checking what the fleet can actually hold."), use("list_ships", {})],
    (seen) => {
      const ships = seen.list_ships?.[0]?.ships ?? [];
      const biggest = ships.slice().sort((a, b) => b.cargo_capacity_tons - a.cargo_capacity_tons)[0] ?? { id: SHIP };
      return [
        text(`The largest hold in the fleet is ${biggest.id}. Testing the ask against it.`),
        use("check_ship", { asteroid_id: "101955", ship_id: biggest.id, target_tons: 10000 }),
        use("estimate_mining", { asteroid_id: "101955", ship_id: biggest.id, target_tons: 10000 }),
      ];
    },
    (seen) => {
      const ships = seen.list_ships?.[0]?.ships ?? [];
      const biggest = ships.slice().sort((a, b) => b.cargo_capacity_tons - a.cargo_capacity_tons)[0] ?? { id: SHIP, cargo_capacity_tons: 2000 };
      return [
        text("Confirmed as a hard limit, not a tuning problem. Trying the largest hold in the fleet."),
        use("calculate_transfer", { asteroid_id: "101955", ship_id: biggest.id, payload_tons: biggest.cargo_capacity_tons }),
      ];
    },
    (seen) => {
      // Filling the hold runs out of propellant, which is a second and
      // different limit. Step the tonnage down to one the ship can actually
      // bring home rather than reporting a plan with a hole in it.
      const biggest = (seen.list_ships?.[0]?.ships ?? [])
        .slice()
        .sort((a, b) => b.cargo_capacity_tons - a.cargo_capacity_tons)[0] ?? { id: SHIP };
      return [
        text("The hold fits it but the propellant does not. Stepping the haul down to something it can bring home."),
        use("check_ship", { asteroid_id: "101955", ship_id: biggest.id, target_tons: 800 }),
        use("calculate_transfer", { asteroid_id: "101955", ship_id: biggest.id, payload_tons: 800 }),
        use("estimate_profit", { asteroid_id: "101955", ship_id: biggest.id, tons: 800 }),
      ];
    },
    (seen) => {
      const profit = (seen.estimate_profit ?? []).at(-1) ?? {};
      const cap = (seen.list_ships?.[0]?.ships ?? []).slice().sort((a, b) => b.cargo_capacity_tons - a.cargo_capacity_tons)[0]?.cargo_capacity_tons;
      return [
        text(
          "```json\n" +
            JSON.stringify(
              {
                feasible: false,
                requested_tons: 10000,
                blocking_constraint: "cargo_capacity_tons",
                largest_hold_in_fleet_tons: cap ?? null,
                second_constraint: "propellant_capacity_tons",
                closest_achievable: {
                  asteroid_id: "101955",
                  tonnage_tons: profit.tons ?? null,
                  profit_usd: profit.profit_usd ?? null,
                  mission_days: profit.mission_days ?? null,
                },
                sources: {
                  requested_tons: "user_goal",
                  largest_hold_in_fleet_tons: "list_ships",
                  "closest_achievable.tonnage_tons": "estimate_profit",
                  "closest_achievable.profit_usd": "estimate_profit",
                  "closest_achievable.mission_days": "estimate_profit",
                },
              },
              null,
              2,
            ) +
            "\n```\n\nTen thousand tons cannot be done, and it failed twice for two different reasons. No hull in the fleet holds that much, so cargo capacity stops it before anything else does. Filling the largest hold then runs out of propellant, because the return leg carries the ore. The haul I costed above is what the ship can actually bring home, and that one does pay.",
        ),
      ];
    },
  ],
};

/**
 * Drop-in replacement for the real model call, with the same return shape the
 * server expects from the SDK.
 */
export async function offlineCreateMessage({ messages }) {
  const goal = typeof messages[0]?.content === "string" ? messages[0].content : "";
  const steps = STEPS[script(goal)];
  const turn = messages.filter((m) => m.role === "assistant").length;
  const seen = resultsByTool(messages);

  if (turn >= steps.length) {
    return reply([text("Nothing further to add.")], { stop: "end_turn" });
  }
  const content = steps[turn](seen);
  const isFinal = !content.some((b) => b.type === "tool_use");
  return reply(content, { first: turn === 0, stop: isFinal ? "end_turn" : "tool_use" });
}
