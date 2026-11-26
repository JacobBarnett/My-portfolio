import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { runMission, traceNumbers } from "./agent/loop.mjs";
import { makeOfflineTransport } from "./agent/offlineTransport.mjs";
import { replayMission, loadRecordings, pickRecording } from "./agent/replay.mjs";
import { MAX_TOOL_CALLS } from "./agent/systemPrompt.mjs";
import { FLIGHT_KEY, makeHandover, writeFlightPlan } from "./flight/flightPlan.mjs";
import ToolCallCard from "./components/ToolCallCard";
import MissionPlanCard from "./components/MissionPlanCard";
import "./MissionControl.css";

const PRESETS = [
  {
    label: "Most profitable",
    goal: "Find the most profitable asteroid I can reach, mine 500 tons, and bring it home.",
  },
  {
    label: "Cheapest trip",
    goal: "Plan me the cheapest possible round trip.",
  },
  {
    label: "Ten thousand tons",
    goal: "Mine 10,000 tons with the fleet we have.",
  },
  {
    label: "Water targets",
    goal: "Compare the water rich targets and tell me which one pays best, 500 tons.",
  },
];

// Where a plan waits for the simulator to pick it up. The key and the reader
// both live in src/flight/flightPlan.mjs so the two ends cannot drift.
export { FLIGHT_KEY };

export default function MissionControl() {
  const navigate = useNavigate();

  const [goal, setGoal] = useState(PRESETS[0].goal);
  const [mode, setMode] = useState("live");
  const [running, setRunning] = useState(false);
  const [events, setEvents] = useState([]);
  const [totals, setTotals] = useState({ tool_calls: 0, turns: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 });
  const [outcome, setOutcome] = useState(null);
  const [flashId, setFlashId] = useState(null);
  const [recording, setRecording] = useState(null);

  const abortRef = useRef(null);
  const cardRefs = useRef(new Map());
  const reasoningRef = useRef(null);

  // Tool calls, in the order they were issued, each one started then finished.
  const calls = useMemo(() => {
    const byId = new Map();
    let n = 0;
    for (const e of events) {
      if (e.type === "tool_call_started") {
        byId.set(e.id, { id: e.id, index: ++n, name: e.name, input: e.input, state: "running" });
      } else if (e.type === "tool_call_finished") {
        const prev = byId.get(e.id) ?? { id: e.id, index: ++n, name: e.name, input: e.input };
        byId.set(e.id, { ...prev, state: "done", output: e.output, ms: e.ms, error: e.error });
      }
    }
    return [...byId.values()];
  }, [events]);

  const reasoning = useMemo(
    () => events.filter((e) => e.type === "thinking").map((e) => stripFences(e.text)).filter(Boolean),
    [events],
  );

  const problem = useMemo(
    () => events.find((e) => e.type === "error" || e.type === "limit_reached") ?? null,
    [events],
  );

  const plan = outcome?.plan ?? null;
  const finalEvent = useMemo(() => events.find((e) => e.type === "final_plan") ?? null, [events]);
  const rows = useMemo(
    () => (plan ? traceNumbers(plan, events) : []),
    [plan, events],
  );
  const comparison = useMemo(
    () => [...calls].reverse().find((c) => c.name === "compare_candidates" && !c.error) ?? null,
    [calls],
  );

  // Keep the reasoning column following the stream.
  useEffect(() => {
    const el = reasoningRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [reasoning.length]);

  const start = useCallback(
    async (text, modeOverride) => {
      const theGoal = (text ?? goal).trim();
      const how = modeOverride ?? mode;
      if (!theGoal || running) return;
      if (modeOverride) setMode(modeOverride);

      const controller = new AbortController();
      abortRef.current = controller;
      cardRefs.current = new Map();
      setEvents([]);
      setOutcome(null);
      setFlashId(null);
      setRecording(null);
      setTotals({ tool_calls: 0, turns: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 });
      setRunning(true);

      const onEvent = (event) => {
        setEvents((prev) => [...prev, event]);
        if (event.totals) setTotals(event.totals);
      };

      let result;
      if (how === "recorded") {
        // A replay touches no model and no tools. It emits the events a real
        // run produced, so the page behaves the same and says plainly that it
        // is a recording.
        const recordings = await loadRecordings();
        const pick = pickRecording(recordings, theGoal);
        setRecording(pick);
        result = pick
          ? await replayMission(pick, onEvent, { signal: controller.signal })
          : {
              ok: false,
              events: [],
              totals: { tool_calls: 0, turns: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 },
              plan: null,
            };
      } else {
        const opts = { signal: controller.signal };
        if (how === "scripted") opts.transport = makeOfflineTransport();
        result = await runMission(theGoal, onEvent, opts);
      }

      setTotals(result.totals);
      setOutcome(result);
      setRunning(false);
      abortRef.current = null;
    },
    [goal, running, mode],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const trace = useCallback((callId) => {
    if (!callId) return;
    const el = cardRefs.current.get(callId);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlashId(callId);
    window.setTimeout(() => setFlashId((cur) => (cur === callId ? null : cur)), 1600);
  }, []);

  const fly = useCallback(() => {
    const sim = [...calls].reverse().find((c) => c.name === "simulate_mission" && !c.error);
    writeFlightPlan(
      window.sessionStorage,
      makeHandover({ goal, plan, timeline: sim?.output ?? null }),
    );
    navigate("/mining");
  }, [calls, goal, plan, navigate]);

  const canFly = Boolean(plan && plan.feasible !== false);

  return (
    <div className="mc-root">
      <header className="mc-topbar">
        <div className="mc-topbar-left">
          <Link to="/" className="mc-btn-back">
            back
          </Link>
          <div className="mc-title-group">
            <span className={"mc-dot" + (running ? " mc-dot-live" : "")} />
            <h1>Mission Control</h1>
          </div>
          <span className="mc-subtitle">
            An agent plans the mission. The engine supplies every number.
          </span>
        </div>

        <div className="mc-topbar-right">
          <Meter label="tool calls" value={totals.tool_calls + " of " + MAX_TOOL_CALLS} />
          <Meter label="turns" value={totals.turns} />
          <Meter
            label="tokens"
            value={(totals.input_tokens + totals.output_tokens).toLocaleString("en-US")}
          />
          <Meter label="this run" value={"$" + totals.cost_usd.toFixed(4)} />
          {totals.today && (
            <Meter
              label={totals.today.durable ? "today" : "today, this instance"}
              value={"$" + Number(totals.today.usd ?? 0).toFixed(2)}
            />
          )}
          <Link to="/tools" className="mc-btn-back">
            tool bench
          </Link>
        </div>
      </header>

      <div className="mc-grid">
        <section className="mc-col mc-col-left">
          <div className="mc-panel">
            <div className="mc-panel-head">Goal</div>
            <textarea
              className="mc-goal"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              rows={3}
              spellCheck={false}
              placeholder="Say what you want in plain English"
            />
            <div className="mc-presets">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  className={"mc-preset" + (goal === p.goal ? " mc-preset-on" : "")}
                  onClick={() => {
                    setGoal(p.goal);
                    start(p.goal);
                  }}
                  disabled={running}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="mc-controls">
              {running ? (
                <button className="mc-run mc-stop" onClick={stop}>
                  Stop
                </button>
              ) : (
                <button className="mc-run" onClick={() => start()} disabled={!goal.trim()}>
                  Plan this mission
                </button>
              )}

              <div className="mc-modes" role="group" aria-label="run mode">
                <button
                  className={"mc-mode" + (mode === "live" ? " mc-mode-on" : "")}
                  onClick={() => setMode("live")}
                  disabled={running}
                >
                  live model
                </button>
                <button
                  className={"mc-mode" + (mode === "scripted" ? " mc-mode-on" : "")}
                  onClick={() => setMode("scripted")}
                  disabled={running}
                >
                  scripted
                </button>
                <button
                  className={"mc-mode" + (mode === "recorded" ? " mc-mode-on" : "")}
                  onClick={() => setMode("recorded")}
                  disabled={running}
                >
                  recorded
                </button>
              </div>
            </div>

            {mode === "scripted" && (
              <p className="mc-note">
                Scripted mode replays a fixed set of decisions with no model and no API call. The
                tools are the real ones, so the numbers are still the engine's.
              </p>
            )}

            {mode === "recorded" && (
              <p className="mc-note">
                Recorded mode plays back the event log of a run that already happened. Nothing is
                called and nothing is computed. It works with no key, no network and no budget left.
              </p>
            )}
          </div>

          <div className="mc-panel mc-panel-grow">
            <div className="mc-panel-head">Reasoning</div>
            <div className="mc-reasoning" ref={reasoningRef}>
              {reasoning.length === 0 && !running && (
                <p className="mc-empty">Nothing yet. Pick a goal above.</p>
              )}
              {reasoning.map((t, i) => (
                <p key={i} className="mc-said">
                  {t}
                </p>
              ))}
              {running && <p className="mc-said mc-said-live">thinking</p>}
            </div>
          </div>

          {problem && (
            <div className="mc-panel mc-problem">
              <div className="mc-panel-head">{problem.type === "limit_reached" ? "Limit" : "Problem"}</div>
              <div className="mc-problem-code">{problem.error}</div>
              <p className="mc-note">{explain(problem, mode)}</p>
              {RECOVERABLE.has(problem.error) && (
                <div className="mc-offer">
                  <button
                    className="mc-run mc-run-small"
                    onClick={() => start(goal, "recorded")}
                  >
                    Play the recorded run instead
                  </button>
                  <button
                    className="mc-run mc-run-small mc-run-quiet"
                    onClick={() => start(goal, "scripted")}
                  >
                    Run it scripted
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="mc-col mc-col-center">
          {recording && (
            <div className="mc-replay-banner">
              <strong>Recorded run.</strong> {recording.title}, played back from a log. No model and
              no tools were called.
              {recording.live === false && (
                <span className="mc-replay-scripted">
                  {" "}
                  This one was recorded from the scripted stand in, not from the model.
                </span>
              )}
              {recording.recorded_at && (
                <span className="mc-replay-when">
                  {" "}
                  Recorded {recording.recorded_at.slice(0, 10)}.
                </span>
              )}
            </div>
          )}

          <MissionPlanCard
            plan={plan}
            rows={rows}
            text={finalEvent?.text}
            comparison={comparison}
            onTrace={trace}
          />

          {canFly && (
            <button className="mc-fly" onClick={fly}>
              Fly this mission
            </button>
          )}

          {plan && (
            <div className="mc-provenance">
              {rows.filter((r) => r.status === "tool").length} of {rows.length} numbers trace to a
              tool call
              {rows.some((r) => r.status === "stated") &&
                ", " + rows.filter((r) => r.status === "stated").length + " came from your request"}
              {rows.some((r) => r.status === "untraced") && (
                <span className="mc-provenance-bad">
                  , {rows.filter((r) => r.status === "untraced").length} unverified
                </span>
              )}
            </div>
          )}
        </section>

        <section className="mc-col mc-col-right">
          <div className="mc-panel mc-panel-grow">
            <div className="mc-panel-head">
              Tool calls
              <span className="mc-panel-count">{calls.length}</span>
            </div>
            <div className="mc-tools">
              {calls.length === 0 && (
                <p className="mc-empty">
                  Every call the agent makes to the physics engine shows up here, with its input and
                  its answer.
                </p>
              )}
              {calls.map((c) => (
                <ToolCallCard
                  key={c.id}
                  call={c}
                  flashing={flashId === c.id}
                  cardRef={(el) => {
                    if (el) cardRefs.current.set(c.id, el);
                    else cardRefs.current.delete(c.id);
                  }}
                />
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function Meter({ label, value }) {
  return (
    <div className="mc-meter">
      <div className="mc-meter-value">{value}</div>
      <div className="mc-meter-label">{label}</div>
    </div>
  );
}

/** The failures a recorded run can stand in for. */
const RECOVERABLE = new Set([
  "missing_api_key",
  "daily_cap_reached",
  "rate_limited",
  "budget_exhausted",
  "stale_run_token",
  "model_call_failed",
  "run_start_failed",
  "bad_response",
  "max_turns",
  "request_failed",
]);

function explain(problem, mode) {
  switch (problem.error) {
    case "daily_cap_reached": {
      const d = problem.detail ?? {};
      const which =
        d.limit === "usd"
          ? "its dollar budget"
          : d.limit === "runs"
            ? "the number of runs it allows"
            : "its tool calls";
      return "The live demo has used " + which + " for today. A recorded run shows the same thing.";
    }
    case "stale_run_token":
      return "That run had already gone further than this turn claimed, so the server stopped it. Start a new run.";
    case "missing_api_key":
      return "The server has no model key configured, so there is nothing to ask. Scripted mode runs without one.";
    case "budget_exhausted":
      return "The run hit its ceiling of " + MAX_TOOL_CALLS + " tool calls. That ceiling is enforced on the server.";
    case "rate_limited":
      return "Too many runs from this address in a short window. Wait a moment and try again.";
    case "max_turns":
      return "The agent kept going without producing a plan, so the loop stopped it.";
    case "refusal":
      return "The model declined to answer this one.";
    case "bad_response":
      return "Nothing answered at /api/run. The serverless functions do not run under npm start, so use vercel dev for the live path, or run scripted here.";
    case "model_call_failed":
      return problem.detail?.hint ?? "The model call failed upstream.";
    default:
      return (
        problem.detail?.hint ??
        (mode === "live"
          ? "The run stopped. Scripted mode works without a key if you want to see the flow."
          : "The run stopped.")
      );
  }
}

const stripFences = (t) => (typeof t === "string" ? t.replace(/```[\s\S]*?```/g, "").trim() : "");
