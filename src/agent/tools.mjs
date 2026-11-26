// The tool definitions the model sees, and the dispatcher that runs them.
//
// Descriptions are written for the model, not for us: they say when to reach for
// the tool and what the units are, because the model cannot see the Rust. Every
// numeric field name carries its unit, which is also how the UI knows a value is
// a number worth tracing back to its tool call.

import { loadEngine } from "./engine.mjs";

const ASTEROID_ID = {
  type: "string",
  description:
    "Asteroid id, JPL designation, or name, as returned by search_asteroids. For example 101955, 2010-nu71, or Bennu.",
};
const SHIP_ID = {
  type: "string",
  description: "Ship id from list_ships, for example ion-drifter.",
};

export const TOOL_DEFINITIONS = [
  {
    name: "get_assumptions",
    description:
      "Every constant the engine uses that is not a measurement: commodity prices per ton, propellant and operations costs, the delta v split, and how composition is inferred. Each one carries its source and a confidence. Call this before quoting any price or cost so you can say where the number came from, and call it when the user asks why something is worth what it is worth.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_ships",
    description:
      "The available ships with dry mass in tons, propellant and cargo capacity in tons, exhaust velocity in m/s, extraction rate in kg/s, capital cost in USD, and design life in missions. Call this early. You cannot plan a mission without a ship id, and when a mission fails for propellant or cargo reasons this is how you find a ship that can do it.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "search_asteroids",
    description:
      "Find candidate targets, sorted by delta v, cheapest first. Use this first for any goal that does not already name a target. The dataset holds only objects with real JPL NHATS trajectory data, so a famous asteroid can be missing because no published mission delta v exists for it. Returns delta v in km/s, round trip days, diameter in m, composition class, and the source of that class.",
    input_schema: {
      type: "object",
      properties: {
        max_delta_v_km_s: {
          type: "number",
          description: "Only objects reachable within this total round trip delta v, in km/s. The dataset spans about 3.5 to 11.9.",
        },
        min_diameter_m: { type: "number", description: "Only objects at least this wide, in metres." },
        composition: {
          type: "string",
          description:
            "water for water bearing carbonaceous bodies, metal for metallic ones, stony for ordinary chondrites, or a single class letter such as C, B, S or M.",
        },
        limit: { type: "integer", description: "How many to return, 1 to 50. Defaults to 10." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_asteroid_details",
    description:
      "Everything known about one object: delta v in km/s, round trip days, diameter in m and where that diameter came from, albedo, density, rotation period, published spectral class, estimated mass in tons, and the composition fractions. Use it when you need the composition of a specific target or when the user asks about one object. Always report composition_source, because composition is an inference and sometimes it is only an assumption.",
    input_schema: {
      type: "object",
      properties: { asteroid_id: ASTEROID_ID },
      required: ["asteroid_id"],
      additionalProperties: false,
    },
  },
  {
    name: "calculate_transfer",
    description:
      "Delta v, travel time and propellant for a round trip to one asteroid with a given payload. Delta v comes from JPL, and the engine applies the rocket equation twice, once outbound empty and once home loaded, which is why the return leg costs more. Returns delta v in km/s, travel_days one way, mission_days total, and propellant in tons split by leg. If the ship cannot carry enough propellant this returns an insufficient_propellant error with how much was needed, which is a signal to try a lower tonnage, a closer target, or a ship with a higher exhaust velocity.",
    input_schema: {
      type: "object",
      properties: {
        asteroid_id: ASTEROID_ID,
        ship_id: SHIP_ID,
        payload_tons: {
          type: "number",
          description: "Ore carried home, in tons. Use 0 for an empty survey run.",
        },
      },
      required: ["asteroid_id", "ship_id"],
      additionalProperties: false,
    },
  },
  {
    name: "estimate_mining",
    description:
      "How long it takes to extract a tonnage target, in days, given the ship's extraction rate, plus what fraction of the object that tonnage represents. Use it to check that a tonnage goal is reachable at all and whether it extends the mission beyond the stay time already inside the published trajectory.",
    input_schema: {
      type: "object",
      properties: {
        asteroid_id: ASTEROID_ID,
        ship_id: SHIP_ID,
        target_tons: { type: "number", description: "Tonnage target, in tons. Must be positive." },
      },
      required: ["asteroid_id", "ship_id", "target_tons"],
      additionalProperties: false,
    },
  },
  {
    name: "estimate_profit",
    description:
      "Revenue, cost and profit in USD for one mission, with both sides broken down. Revenue comes from the composition fractions and the commodity prices. Cost is propellant, operations per day, and the ship amortised over its design life. This runs the transfer and the mining internally, so you do not need to call those first, and the numbers will match if you do.",
    input_schema: {
      type: "object",
      properties: {
        asteroid_id: ASTEROID_ID,
        ship_id: SHIP_ID,
        tons: { type: "number", description: "Ore delivered, in tons. Must be positive." },
      },
      required: ["asteroid_id", "ship_id", "tons"],
      additionalProperties: false,
    },
  },
  {
    name: "check_ship",
    description:
      "Whether one ship can fly one mission, and if not, which single limit stops it: cargo_capacity_tons or propellant_capacity_tons. Unlike the other tools this reports infeasibility as data rather than as an error, so use it to test an idea before committing to it, and to explain to the user exactly what the blocker is.",
    input_schema: {
      type: "object",
      properties: {
        asteroid_id: ASTEROID_ID,
        ship_id: SHIP_ID,
        target_tons: { type: "number", description: "Tonnage target, in tons." },
      },
      required: ["asteroid_id", "ship_id", "target_tons"],
      additionalProperties: false,
    },
  },
  {
    name: "compare_candidates",
    description:
      "Cost and profit several asteroids at once with the same ship and tonnage, and get back one row each plus the most profitable id. Prefer this over calling the single asteroid tools in a loop: it is one call instead of many and it uses the same engine, so the rows match what the single tools would say. This is the right way to satisfy a request to compare targets.",
    input_schema: {
      type: "object",
      properties: {
        asteroid_ids: {
          type: "array",
          items: { type: "string" },
          description: "Between 1 and 12 asteroid ids.",
        },
        ship_id: SHIP_ID,
        target_tons: { type: "number", description: "Tonnage target applied to every candidate, in tons." },
      },
      required: ["asteroid_ids", "ship_id", "target_tons"],
      additionalProperties: false,
    },
  },
  {
    name: "simulate_mission",
    description:
      "The full mission timeline the visualiser plays: one keyframe per phase from STANDBY through TRANSIT, APPROACH, ANCHORING, DRILLING, EXTRACTING and RETURNING to COMPLETE, each with start and end day, propellant remaining and cargo aboard, plus the mission totals. Call this last, once you have chosen a target, a ship and a tonnage, so the user can fly the plan.",
    input_schema: {
      type: "object",
      properties: {
        asteroid_id: ASTEROID_ID,
        ship_id: SHIP_ID,
        tons: { type: "number", description: "Ore delivered, in tons." },
      },
      required: ["asteroid_id", "ship_id", "tons"],
      additionalProperties: false,
    },
  },
];

export const TOOL_NAMES = TOOL_DEFINITIONS.map((t) => t.name);

/** @param {string} name */
export function isKnownTool(name) {
  return TOOL_NAMES.includes(name);
}

/**
 * Run one tool and report how long it took.
 *
 * Never throws for a tool level problem. A bad name, bad input or an infeasible
 * mission all come back as `output.error`, because the agent is meant to read
 * the error and replan.
 *
 * @param {string} name
 * @param {object} input
 * @returns {Promise<{name: string, input: object, output: object, ms: number, error: string | null}>}
 */
export async function runTool(name, input = {}) {
  const started = Date.now();
  const done = (output) => ({
    name,
    input,
    output,
    ms: Date.now() - started,
    error: output && typeof output === "object" ? (output.error ?? null) : null,
  });

  if (!isKnownTool(name)) {
    return done({
      error: "unknown_tool",
      requested: name,
      available: TOOL_NAMES,
      hint: "Call one of the listed tools.",
    });
  }

  let engine;
  try {
    engine = await loadEngine();
  } catch (e) {
    return done({
      error: "engine_unavailable",
      detail: e.message,
      hint: "The physics engine could not be loaded, so no number can be trusted. Tell the user rather than estimating.",
    });
  }

  try {
    const raw = engine.call_tool(name, JSON.stringify(input ?? {}));
    return done(JSON.parse(raw));
  } catch (e) {
    return done({
      error: "engine_call_failed",
      detail: String(e?.message ?? e),
      hint: "The engine could not complete this call. Try different inputs or a different tool.",
    });
  }
}
