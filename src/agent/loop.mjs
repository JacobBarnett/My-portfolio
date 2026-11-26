// The agent loop, which runs in the browser so that tool calls execute in the
// same wasm engine the simulator uses.
//
// The browser holds the conversation and the tool results. The server holds the
// key, the system prompt, the tool definitions and the budget. One turn per
// round trip: send the history, get back content blocks, run any tool calls,
// append the results, repeat.

import { runTool } from "./tools.mjs";

export const MAX_TURNS = 16;

/** Default transport: the Vercel functions. */
async function httpTransport(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  let json;
  try {
    json = await res.json();
  } catch {
    json = { error: "bad_response", hint: `The server returned ${res.status}.` };
  }
  return { status: res.status, json };
}

const textOf = (content) =>
  content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();

/**
 * Plan one mission.
 *
 * Emits events as it goes rather than returning only at the end, because the
 * tool call panel is the point of the demo: thinking, tool_call_started,
 * tool_call_finished, final_plan, limit_reached, error, done.
 *
 * @param {string} goal
 * @param {(event: object) => void} onEvent
 * @param {{ transport?: Function, signal?: AbortSignal, maxTurns?: number }} [opts]
 */
export async function runMission(goal, onEvent = () => {}, opts = {}) {
  const transport = opts.transport ?? httpTransport;
  const maxTurns = opts.maxTurns ?? MAX_TURNS;
  const signal = opts.signal;

  const events = [];
  const emit = (event) => {
    const stamped = { ...event, at: Date.now() };
    events.push(stamped);
    onEvent(stamped);
    return stamped;
  };

  const totals = { tool_calls: 0, turns: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 };
  const aborted = () => signal?.aborted;

  const start = await transport("/api/run", {});
  if (start.status !== 200) {
    emit({ type: "error", error: start.json?.error ?? "run_start_failed", detail: start.json });
    return { ok: false, events, totals, plan: null };
  }
  let runToken = start.json.run_token;
  emit({
    type: "run_started",
    run_id: start.json.run_id,
    calls_limit: start.json.calls_limit,
    today: start.json.today ?? null,
  });

  const messages = [{ role: "user", content: goal }];
  let plan = null;

  for (let turn = 0; turn < maxTurns; turn++) {
    if (aborted()) {
      emit({ type: "stopped", reason: "the operator stopped the run" });
      return { ok: false, events, totals, plan };
    }

    totals.turns++;
    const res = await transport("/api/agent", { run_token: runToken, messages });

    if (res.status !== 200) {
      const code = res.json?.error ?? "request_failed";
      if (code === "budget_exhausted" || code === "rate_limited") {
        emit({ type: "limit_reached", error: code, detail: res.json });
      } else {
        emit({ type: "error", error: code, detail: res.json });
      }
      return { ok: false, events, totals, plan };
    }

    const data = res.json;
    runToken = data.run_token ?? runToken;
    if (data.usage) {
      totals.input_tokens += (data.usage.input ?? 0) + (data.usage.cache_read ?? 0) + (data.usage.cache_write ?? 0);
      totals.output_tokens += data.usage.output ?? 0;
      totals.cost_usd = Math.round((totals.cost_usd + (data.usage.usd ?? 0)) * 1e6) / 1e6;
    }
    totals.tool_calls = data.calls_used ?? totals.tool_calls;
    // What the whole demo has spent today, so a cap is visible before it bites.
    if (data.today) totals.today = data.today;

    if (data.stop_reason === "refusal") {
      emit({ type: "error", error: "refusal", detail: data.refusal });
      return { ok: false, events, totals, plan };
    }

    const content = Array.isArray(data.content) ? data.content : [];
    const say = textOf(content);
    if (say) emit({ type: "thinking", text: say });

    const toolUses = content.filter((b) => b.type === "tool_use");

    if (toolUses.length === 0) {
      plan = extractPlan(say);
      emit({ type: "final_plan", plan, text: say, totals: { ...totals } });
      emit({ type: "done", totals: { ...totals } });
      return { ok: true, events, totals, plan };
    }

    if (data.budget_exceeded) {
      emit({
        type: "limit_reached",
        error: "budget_exhausted",
        detail: { calls_used: data.calls_used, limit: data.calls_limit },
      });
      return { ok: false, events, totals, plan };
    }

    // The whole content array goes back unchanged, thinking blocks included.
    // Stripping them to keep the history tidy silently discards the model's
    // reasoning and, on this model family, invalidates what follows.
    messages.push({ role: "assistant", content });

    const results = [];
    for (const call of toolUses) {
      if (aborted()) {
        emit({ type: "stopped", reason: "the operator stopped the run" });
        return { ok: false, events, totals, plan };
      }
      emit({ type: "tool_call_started", id: call.id, name: call.name, input: call.input });
      const r = await runTool(call.name, call.input ?? {});
      emit({
        type: "tool_call_finished",
        id: call.id,
        name: call.name,
        input: call.input,
        output: r.output,
        ms: r.ms,
        error: r.error,
      });
      results.push({
        type: "tool_result",
        tool_use_id: call.id,
        content: JSON.stringify(r.output),
        ...(r.error ? { is_error: true } : {}),
      });
    }

    // Every result for a turn goes back in one user message. Splitting them
    // teaches the model to stop making parallel calls.
    messages.push({ role: "user", content: results });
  }

  emit({ type: "limit_reached", error: "max_turns", detail: { max_turns: maxTurns } });
  return { ok: false, events, totals, plan };
}

/** Pull the fenced JSON plan out of the final text. Never throws. */
export function extractPlan(text) {
  if (typeof text !== "string") return null;
  const fenced = text.match(/```json\s*([\s\S]*?)```/i) ?? text.match(/```\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : null;
  if (!candidate) return null;
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

/**
 * Which tool call produced a number in the plan. This is what makes a figure in
 * the UI clickable, and what exposes a figure the model did not source.
 *
 * Three outcomes, because not every number in a plan can come from a tool. A
 * tonnage the operator asked for is the operator's number, and saying so is
 * honest. What is never acceptable is a figure with no stated origin at all.
 *
 *   tool      traced to a tool call that succeeded in this run
 *   stated    declared as coming from the operator's own request
 *   untraced  no source given, or it names a tool that never ran or that failed
 *
 * @returns {{ path: string, value: number, tool: string | null, call_id: string | null,
 *   status: "tool" | "stated" | "untraced", traced: boolean }[]}
 */
export const STATED_SOURCES = new Set(["user_goal", "user_request", "operator", "the goal"]);

export function traceNumbers(plan, events) {
  if (!plan || typeof plan !== "object") return [];
  const sources = plan.sources ?? {};
  const finished = events.filter((e) => e.type === "tool_call_finished");
  const rows = [];

  const walk = (node, prefix) => {
    for (const [key, value] of Object.entries(node ?? {})) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (key === "sources") continue;
      if (typeof value === "number") {
        const named = sources[path] ?? null;
        const parts = named ? named.split("+").map((s) => s.trim()) : [];
        const stated = parts.length > 0 && parts.every((x) => STATED_SOURCES.has(x));
        const call = parts.length
          ? finished.find((e) => parts.includes(e.name) && !e.error)
          : null;
        const status = call ? "tool" : stated ? "stated" : "untraced";
        rows.push({ path, value, tool: named, call_id: call?.id ?? null, status, traced: status === "tool" });
      } else if (value && typeof value === "object" && !Array.isArray(value)) {
        walk(value, path);
      }
    }
  };
  walk(plan, "");
  return rows;
}
