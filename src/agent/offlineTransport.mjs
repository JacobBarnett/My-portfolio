// A transport that answers the loop from the scripted stand in instead of the
// server, so Mission Control works with no API key and no spend.
//
// It is not a model and the page says so wherever it is used. It exists for two
// reasons: the UI has to be buildable and testable without a key, and a live
// demo needs something to fall back to when the venue network is hostile.
//
// It deliberately keeps the parts of the server that the UI depends on: the
// response shape, the call counting, the budget ceiling and the cost figures.
// It does not keep the parts that exist to defend a real key, because there is
// no key here to defend. Signed tokens, rate limiting and message validation
// all live in `server.mjs` and the real path still goes through them.

import { offlineCreateMessage, resetOfflineModel } from "./offlineModel.mjs";
import { estimateCostUsd } from "./pricing.mjs";
import { MAX_TOOL_CALLS } from "./systemPrompt.mjs";

/** One scripted run. Call it again for a new run. */
export function makeOfflineTransport({ delayMs = 450 } = {}) {
  let calls = 0;
  resetOfflineModel();

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  return async function offlineTransport(path, body) {
    if (path === "/api/run") {
      calls = 0;
      resetOfflineModel();
      return {
        status: 200,
        json: {
          run_token: "scripted",
          run_id: "scripted-" + Date.now(),
          calls_limit: MAX_TOOL_CALLS,
        },
      };
    }

    if (calls >= MAX_TOOL_CALLS) {
      return {
        status: 429,
        json: { error: "budget_exhausted", calls_used: calls, limit: MAX_TOOL_CALLS },
      };
    }

    // A pause, so the panel streams rather than appearing all at once. The real
    // path is slower than this.
    if (delayMs) await wait(delayMs);

    const response = await offlineCreateMessage({ messages: body.messages ?? [] });
    const content = Array.isArray(response.content) ? response.content : [];
    const spent = content.filter((b) => b.type === "tool_use").length;
    calls += spent;

    return {
      status: 200,
      json: {
        run_token: "scripted",
        model: response.model,
        stop_reason: response.stop_reason ?? null,
        content,
        usage: estimateCostUsd(response.usage),
        calls_used: calls,
        calls_limit: MAX_TOOL_CALLS,
        budget_exceeded: calls > MAX_TOOL_CALLS,
      },
    };
  };
}
