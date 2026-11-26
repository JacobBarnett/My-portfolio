import { useState } from "react";

const pretty = (v) => {
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
};

/**
 * One tool call: what the agent asked for, what the engine answered, how long it
 * took. The input and the output are both here because the whole claim of the
 * demo is that the numbers came from somewhere you can look at.
 */
export default function ToolCallCard({ call, flashing, cardRef }) {
  const [open, setOpen] = useState(false);
  const running = call.state === "running";
  const failed = Boolean(call.error);

  return (
    <div
      ref={cardRef}
      className={
        "mc-tool" +
        (running ? " mc-tool-running" : "") +
        (failed ? " mc-tool-failed" : "") +
        (flashing ? " mc-tool-flash" : "")
      }
    >
      <button className="mc-tool-head" onClick={() => setOpen((v) => !v)}>
        <span className="mc-tool-index">{String(call.index).padStart(2, "0")}</span>
        <span className="mc-tool-name">{call.name}</span>
        <span className="mc-tool-state">
          {running ? (
            <span className="mc-spinner" aria-label="running" />
          ) : failed ? (
            <span className="mc-tool-error-tag">{call.error}</span>
          ) : (
            <span className="mc-tool-ok">ok</span>
          )}
        </span>
        <span className="mc-tool-ms">{running ? "" : call.ms + " ms"}</span>
        <span className="mc-tool-caret">{open ? "hide" : "show"}</span>
      </button>

      <div className="mc-tool-summary">{summarize(call)}</div>

      {open && (
        <div className="mc-tool-body">
          <div className="mc-tool-label">input</div>
          <pre className="mc-json">{pretty(call.input)}</pre>
          <div className="mc-tool-label">output</div>
          <pre className="mc-json">{running ? "waiting on the engine" : pretty(call.output)}</pre>
        </div>
      )}
    </div>
  );
}

/** One readable line per call, so the panel is skimmable while it streams. */
function summarize(call) {
  const i = call.input ?? {};
  const o = call.output ?? {};
  if (call.state === "running") return "calling the engine";
  if (call.error) return o.hint ?? "the engine refused this one";

  switch (call.name) {
    case "search_asteroids":
      return (o.returned ?? o.asteroids?.length ?? 0) + " returned of " + (o.matched ?? "?") + " matched, sorted by " + (o.sorted_by ?? "profit");
    case "list_ships":
      return (o.ships ?? []).map((s) => s.id).join(", ");
    case "get_asteroid_details":
      return [o.fullname, o.composition_class, o.diameter_m ? o.diameter_m + " m across" : null]
        .filter(Boolean)
        .join("  ");
    case "calculate_transfer":
      return [
        o.delta_v_km_s != null ? o.delta_v_km_s + " km/s" : null,
        o.propellant_tons != null ? o.propellant_tons + " t propellant" : null,
        o.travel_days != null ? o.travel_days + " days each way" : null,
      ]
        .filter(Boolean)
        .join("   ");
    case "estimate_mining":
      return [o.yield_tons != null ? o.yield_tons + " t" : null, o.mining_days != null ? "in " + o.mining_days + " days" : null]
        .filter(Boolean)
        .join(" ");
    case "estimate_profit":
      return o.profit_usd != null ? "profit " + money(o.profit_usd) : "costed";
    case "check_ship":
      return o.feasible === false
        ? "not feasible, limited by " + o.binding_constraint
        : "feasible, nearest limit is " + (o.binding_constraint ?? "none");
    case "compare_candidates":
      return (o.candidates?.length ?? 0) + " candidates costed, best by profit " + (o.best_by_profit ?? "none");
    case "simulate_mission":
      return (o.timeline?.length ?? 0) + " phases over " + (o.totals?.mission_days ?? "?") + " days";
    case "get_assumptions":
      return "every price and constant, each with a source";
    default:
      return i && Object.keys(i).length ? JSON.stringify(i).slice(0, 90) : "done";
  }
}

const money = (n) =>
  n == null ? "n/a" : (n < 0 ? "minus $" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");
