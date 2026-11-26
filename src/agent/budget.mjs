// Run budget, enforced on the server.
//
// A client cannot be trusted with its own call count, and a plain run id that
// the client picks is worth nothing: generate a new one and you have a new
// budget. So the budget travels inside a token the server signs, and the server
// hands back a fresh token with the count incremented on every turn. A stale
// token is still replayable until it expires, which is why the lifetime is
// short and why Step 5 adds a durable daily cap on top of this.

import { createHmac, randomUUID, timingSafeEqual, createHash } from "node:crypto";

export const TOKEN_TTL_MS = 15 * 60 * 1000;

function secret(env) {
  if (env.AGENT_SIGNING_SECRET) return env.AGENT_SIGNING_SECRET;
  // Derived rather than equal to the key, so a leaked token cannot be walked
  // back to the credential.
  if (env.ANTHROPIC_API_KEY) {
    return createHash("sha256").update(`run-token:${env.ANTHROPIC_API_KEY}`).digest("hex");
  }
  return null;
}

const b64 = (s) => Buffer.from(s, "utf8").toString("base64url");
const unb64 = (s) => Buffer.from(s, "base64url").toString("utf8");

function sign(payload, key) {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

/** @returns {{ token: string, runId: string }} */
export function mintRunToken(env, now = Date.now()) {
  const key = secret(env);
  if (!key) throw new Error("no signing secret available");
  const runId = randomUUID();
  const body = b64(JSON.stringify({ rid: runId, calls: 0, exp: now + TOKEN_TTL_MS }));
  return { token: `${body}.${sign(body, key)}`, runId };
}

/**
 * @returns {{ ok: true, runId: string, calls: number, exp: number }
 *   | { ok: false, reason: string }}
 */
export function verifyRunToken(token, env, now = Date.now()) {
  const key = secret(env);
  if (!key) return { ok: false, reason: "no_signing_secret" };
  if (typeof token !== "string" || !token.includes(".")) {
    return { ok: false, reason: "malformed_token" };
  }
  const [body, mac] = token.split(".", 2);
  const expected = sign(body, key);
  const a = Buffer.from(mac ?? "", "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, reason: "bad_signature" };
  }
  let claims;
  try {
    claims = JSON.parse(unb64(body));
  } catch {
    return { ok: false, reason: "malformed_token" };
  }
  if (typeof claims.exp !== "number" || claims.exp < now) {
    return { ok: false, reason: "token_expired" };
  }
  if (typeof claims.calls !== "number" || claims.calls < 0) {
    return { ok: false, reason: "malformed_token" };
  }
  return { ok: true, runId: claims.rid, calls: claims.calls, exp: claims.exp };
}

/** Reissue the same run with the call count advanced. */
export function advanceRunToken(claims, env, spent = 1) {
  const key = secret(env);
  if (!key) throw new Error("no signing secret available");
  const body = b64(
    JSON.stringify({ rid: claims.runId, calls: claims.calls + spent, exp: claims.exp }),
  );
  return `${body}.${sign(body, key)}`;
}

// Per IP rate limiting. In memory, so it resets whenever the serverless instance
// is recycled and is not shared between instances. It is a speed bump against
// casual abuse, not a quota. The real cap lands in Step 5 with durable storage.
const hits = new Map();

export function rateLimit(ip, { windowMs = 60_000, max = 30 } = {}, now = Date.now()) {
  const key = ip || "unknown";
  const start = now - windowMs;
  const recent = (hits.get(key) ?? []).filter((t) => t > start);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return { ok: recent.length <= max, count: recent.length, max };
}

export function resetRateLimits() {
  hits.clear();
}
