// The server side of the agent. Importable so the CLI and the tests can drive it
// without HTTP; `api/agent.js` is a thin Vercel adapter over handleAgentRequest.
//
// The server owns the system prompt and the tool definitions. It never accepts
// either from the browser, because a relay that forwards whatever it is given to
// Anthropic on our key is an open proxy with extra steps.

import Anthropic from "@anthropic-ai/sdk";

import { TOOL_DEFINITIONS } from "./tools.mjs";
import { SYSTEM_PROMPT, MAX_TOOL_CALLS } from "./systemPrompt.mjs";
import { mintRunToken, verifyRunToken, advanceRunToken, rateLimit } from "./budget.mjs";
import { estimateCostUsd } from "./pricing.mjs";
import { createStore } from "./store.mjs";
import {
  checkDailyCaps,
  chargeTurn,
  checkRunReplay,
  recordRunProgress,
  dailySpend,
  startRun,
} from "./limits.mjs";

export { estimateCostUsd };

export const DEFAULT_MODEL = "claude-sonnet-5-5";
export const MAX_OUTPUT_TOKENS = 4096;
export const MAX_BODY_BYTES = 256 * 1024;
export const MAX_MESSAGES = 60;
export const MAX_GOAL_CHARS = 2000;

const fail = (status, error, extra = {}) => ({ status, json: { error, ...extra } });

/**
 * Start a run.
 *
 * Importable for the same reason the turn handler is: `api/run.js` is an
 * adapter, and the daily run cap is policy worth testing without HTTP.
 */
export async function handleRunStart({
  ip,
  env = process.env,
  now = Date.now(),
  store = createStore(env),
}) {
  const limit = rateLimit(`run:${ip}`, { windowMs: 60_000, max: 10 }, now);
  if (!limit.ok) {
    return fail(429, "rate_limited", {
      hint: "Too many runs started from this address in the last minute.",
    });
  }

  if (!env.ANTHROPIC_API_KEY && !env.AGENT_SIGNING_SECRET) {
    return fail(500, "missing_api_key", {
      hint: "ANTHROPIC_API_KEY is not set on the server, so no live run can be started. Recorded runs still work.",
      recorded_runs_available: true,
    });
  }

  // Both caps are checked before a token is minted, so a capped day cannot even
  // begin a run.
  const capped = (await checkDailyCaps(store, env, now)) ?? (await startRun(store, env, now));
  if (capped) return { status: 429, json: capped };

  try {
    const { token, runId } = mintRunToken(env, now);
    const today = await dailySpend(store, now);
    return {
      status: 200,
      json: {
        run_token: token,
        run_id: runId,
        calls_limit: MAX_TOOL_CALLS,
        today: {
          usd: Math.round(today.usd * 1e4) / 1e4,
          calls: today.calls,
          runs: today.runs,
          durable: today.durable,
        },
      },
    };
  } catch (e) {
    return fail(500, "run_start_failed", { detail: e?.message ?? String(e) });
  }
}

/**
 * Messages must be the shape our own loop produces and nothing else: a goal
 * string, then alternating assistant content and tool results. This is what
 * stops the endpoint being used as a general purpose Claude relay.
 */
export function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return "messages must be a non empty array";
  }
  if (messages.length > MAX_MESSAGES) {
    return `too many messages, limit is ${MAX_MESSAGES}`;
  }
  const first = messages[0];
  if (first.role !== "user" || typeof first.content !== "string") {
    return "the first message must be a user message whose content is the goal string";
  }
  if (first.content.length > MAX_GOAL_CHARS) {
    return `the goal is too long, limit is ${MAX_GOAL_CHARS} characters`;
  }

  let issued = new Set();
  for (let i = 1; i < messages.length; i++) {
    const m = messages[i];
    if (m.role === "assistant") {
      if (!Array.isArray(m.content)) return `message ${i} must carry a content array`;
      issued = new Set(
        m.content.filter((b) => b?.type === "tool_use").map((b) => b.id),
      );
      continue;
    }
    if (m.role !== "user") return `message ${i} has an unexpected role`;
    if (!Array.isArray(m.content) || m.content.length === 0) {
      return `message ${i} must carry a content array of tool results`;
    }
    for (const block of m.content) {
      if (block?.type !== "tool_result") {
        return `message ${i} may only contain tool_result blocks`;
      }
      if (!issued.has(block.tool_use_id)) {
        return `message ${i} answers a tool call this server never issued`;
      }
    }
    continue;
  }
  return null;
}

/** The real model call. Swapped out in tests and in the CLI's offline mode. */
async function callAnthropic({ model, system, messages, env }) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  return client.beta.messages.create({
    model,
    max_tokens: MAX_OUTPUT_TOKENS,
    // Server side fallback, so a safety decline is retried on a stronger model
    // inside the same call rather than ending the run.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system,
    tools: TOOL_DEFINITIONS,
    messages,
  });
}

/**
 * One turn of the agent. Returns what the browser needs to run the tools and
 * come back: the model's content blocks, a fresh run token, and the spend.
 *
 * @param {object} opts
 * @param {{run_token?: string, messages?: unknown}} opts.body
 * @param {string} [opts.ip]
 * @param {Record<string,string|undefined>} [opts.env]
 * @param {Function} [opts.createMessage] injected for tests and offline runs
 */
export async function handleAgentRequest({
  body,
  ip,
  env = process.env,
  createMessage = callAnthropic,
  now = Date.now(),
  store = createStore(env),
}) {
  if (!env.ANTHROPIC_API_KEY && createMessage === callAnthropic) {
    return fail(500, "missing_api_key", {
      hint: "ANTHROPIC_API_KEY is not set on the server. Add it in the hosting dashboard, or in .env for local use.",
    });
  }

  const limit = rateLimit(ip, undefined, now);
  if (!limit.ok) {
    return fail(429, "rate_limited", {
      hint: `More than ${limit.max} requests in a minute from this address. Wait a moment and try again.`,
    });
  }

  if (!body || typeof body !== "object") {
    return fail(400, "invalid_body", { hint: "Send a JSON object." });
  }
  if (Buffer.byteLength(JSON.stringify(body), "utf8") > MAX_BODY_BYTES) {
    return fail(413, "body_too_large", {
      hint: `The request body is over ${Math.round(MAX_BODY_BYTES / 1024)} KB.`,
    });
  }

  const claims = verifyRunToken(body.run_token, env, now);
  if (!claims.ok) {
    return fail(401, claims.reason, {
      hint: "Start a run at /api/run to get a run token, then send it with every turn.",
    });
  }

  const problem = validateMessages(body.messages);
  if (problem) return fail(400, "invalid_messages", { detail: problem });

  if (claims.calls >= MAX_TOOL_CALLS) {
    return fail(429, "budget_exhausted", {
      calls_used: claims.calls,
      limit: MAX_TOOL_CALLS,
      hint: "This run has spent its tool call budget. Start a new run.",
    });
  }

  // A token is stateless, so an old one from this run is still signed and still
  // unexpired. The store knows how far the run actually got.
  const replayed = await checkRunReplay(store, claims);
  if (replayed) return { status: 409, json: replayed };

  // The day's budget is checked before the model is called, not after, because
  // the point of a cap is to stop the spend rather than to notice it.
  const capped = await checkDailyCaps(store, env, now);
  if (capped) return { status: 429, json: capped };

  // tools then system then messages is the render order, so the breakpoint goes
  // on the system block: it caches the tool definitions with it and leaves the
  // growing message history outside the cached prefix.
  const system = [
    { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
  ];
  const model = env.ANTHROPIC_MODEL || DEFAULT_MODEL;

  let response;
  try {
    response = await createMessage({ model, system, messages: body.messages, env });
  } catch (e) {
    const status = typeof e?.status === "number" ? e.status : 502;
    return fail(status === 401 ? 500 : status, "model_call_failed", {
      detail: e?.message ?? String(e),
      hint:
        status === 429
          ? "The model is rate limited. Wait and retry."
          : "The model could not be reached. No numbers in this run should be trusted.",
    });
  }

  const content = Array.isArray(response?.content) ? response.content : [];
  const toolUses = content.filter((b) => b.type === "tool_use");
  const spend = estimateCostUsd(response?.usage);

  // Refusals come back as a normal 200, so they have to be checked explicitly.
  if (response?.stop_reason === "refusal") {
    // A refusal still burned tokens, so it still counts against the day.
    await chargeTurn(store, { calls: 0, usd: spend.usd }, now);
    return {
      status: 200,
      json: {
        run_token: advanceRunToken(claims, env, 0),
        stop_reason: "refusal",
        refusal: response.stop_details ?? null,
        content,
        usage: spend,
        calls_used: claims.calls,
        calls_limit: MAX_TOOL_CALLS,
      },
    };
  }

  const spent = toolUses.length;
  const overBudget = claims.calls + spent > MAX_TOOL_CALLS;

  await chargeTurn(store, { calls: spent, usd: spend.usd }, now);
  await recordRunProgress(store, claims.runId, claims.calls + spent);
  const today = await dailySpend(store, now);

  return {
    status: 200,
    json: {
      run_token: advanceRunToken(claims, env, spent),
      model: response?.model ?? model,
      stop_reason: response?.stop_reason ?? null,
      content,
      usage: spend,
      calls_used: claims.calls + spent,
      calls_limit: MAX_TOOL_CALLS,
      budget_exceeded: overBudget,
      // Shown in the UI so the spend is visible while the demo runs rather
      // than discovered afterwards on a bill.
      today: { usd: Math.round(today.usd * 1e4) / 1e4, calls: today.calls, durable: today.durable },
    },
  };
}
