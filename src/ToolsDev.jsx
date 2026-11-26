import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { TOOL_DEFINITIONS, runTool } from "./agent/tools.mjs";
import "./ToolsDev.css";

// A sample input per tool, so the page is useful the moment it loads.
const SAMPLES = {
  get_assumptions: {},
  list_ships: {},
  search_asteroids: { max_delta_v_km_s: 7, composition: "water", limit: 5 },
  get_asteroid_details: { asteroid_id: "101955" },
  calculate_transfer: { asteroid_id: "101955", ship_id: "ion-drifter", payload_tons: 500 },
  estimate_mining: { asteroid_id: "101955", ship_id: "ion-drifter", target_tons: 500 },
  estimate_profit: { asteroid_id: "101955", ship_id: "ion-drifter", tons: 500 },
  check_ship: { asteroid_id: "101955", ship_id: "hauler-7", target_tons: 500 },
  compare_candidates: {
    asteroid_ids: ["101955", "162173", "2010-nu71"],
    ship_id: "ion-drifter",
    target_tons: 500,
  },
  simulate_mission: { asteroid_id: "101955", ship_id: "ion-drifter", tons: 500 },
};

const pretty = (v) => JSON.stringify(v, null, 2);

export default function ToolsDev() {
  const [name, setName] = useState(TOOL_DEFINITIONS[0].name);
  const [input, setInput] = useState(pretty(SAMPLES[TOOL_DEFINITIONS[0].name]));
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [parseError, setParseError] = useState(null);

  const tool = useMemo(() => TOOL_DEFINITIONS.find((t) => t.name === name), [name]);

  // Lets the whole tool layer be driven from the browser console too.
  useEffect(() => {
    window.__tools = { runTool, TOOL_DEFINITIONS, SAMPLES };
    return () => {
      delete window.__tools;
    };
  }, []);

  const choose = (next) => {
    setName(next);
    setInput(pretty(SAMPLES[next] ?? {}));
    setResult(null);
    setParseError(null);
  };

  const run = useCallback(async () => {
    let parsed;
    try {
      parsed = input.trim() ? JSON.parse(input) : {};
      setParseError(null);
    } catch (e) {
      setParseError(e.message);
      return;
    }
    setBusy(true);
    try {
      setResult(await runTool(name, parsed));
    } finally {
      setBusy(false);
    }
  }, [name, input]);

  const runAll = useCallback(async () => {
    setBusy(true);
    const rows = [];
    for (const t of TOOL_DEFINITIONS) {
      rows.push(await runTool(t.name, SAMPLES[t.name] ?? {}));
    }
    setBusy(false);
    setResult({
      name: "all tools",
      input: {},
      ms: rows.reduce((s, r) => s + r.ms, 0),
      error: rows.some((r) => r.error) ? "one or more tools returned an error" : null,
      output: Object.fromEntries(rows.map((r) => [r.name, { ms: r.ms, error: r.error, output: r.output }])),
    });
  }, []);

  return (
    <div className="td">
      <header className="td-head">
        <div>
          <h1>Tool bench</h1>
          <p className="td-sub">
            Calls the Rust engine straight from the browser, the same way the agent will.
            Also available in the console as <code>window.__tools</code>.
          </p>
        </div>
        <nav className="td-nav">
          <Link to="/mining">Simulator</Link>
          <Link to="/asteroids">Asteroids</Link>
          <Link to="/">Portfolio</Link>
        </nav>
      </header>

      <div className="td-body">
        <aside className="td-list">
          {TOOL_DEFINITIONS.map((t) => (
            <button
              key={t.name}
              className={`td-tool ${t.name === name ? "on" : ""}`}
              onClick={() => choose(t.name)}
            >
              {t.name}
            </button>
          ))}
          <button className="td-runall" onClick={runAll} disabled={busy}>
            Run every tool once
          </button>
        </aside>

        <main className="td-main">
          <section className="td-panel">
            <h2>{tool.name}</h2>
            <p className="td-desc">{tool.description}</p>
            <label className="td-label" htmlFor="td-input">
              Input JSON
            </label>
            <textarea
              id="td-input"
              className="td-input"
              value={input}
              spellCheck={false}
              onChange={(e) => setInput(e.target.value)}
              rows={8}
            />
            {parseError && <p className="td-err">That is not valid JSON: {parseError}</p>}
            <button className="td-run" onClick={run} disabled={busy}>
              {busy ? "Running" : "Run tool"}
            </button>
          </section>

          <section className="td-panel">
            <h2>
              Output
              {result && (
                <span className={`td-badge ${result.error ? "bad" : "good"}`}>
                  {result.error ? result.error : "ok"} · {result.ms} ms
                </span>
              )}
            </h2>
            <pre className="td-out">
              {result ? pretty(result.output) : "Run a tool to see its JSON."}
            </pre>
          </section>

          <section className="td-panel">
            <h2>Input schema</h2>
            <pre className="td-out small">{pretty(tool.input_schema)}</pre>
          </section>
        </main>
      </div>
    </div>
  );
}
