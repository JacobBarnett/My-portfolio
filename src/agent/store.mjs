// Counters that outlive a serverless instance.
//
// The per IP limit in budget.mjs lives in memory, which means it resets every
// time Vercel spins up a new instance. That is a speed bump, not a quota, and a
// daily spending cap built the same way would be worth very little. So this
// module talks to a Redis compatible REST store when one is configured, and
// degrades to memory when one is not.
//
// Nothing here knows what it is counting. The policy is in limits.mjs.

const memory = new Map();

/** Visible for tests. Never called in production. */
export function resetMemoryStore() {
  memory.clear();
}

function memoryStore() {
  return {
    kind: "memory",
    durable: false,
    async bump(key, by, ttlSeconds) {
      const now = Date.now();
      const row = memory.get(key);
      const live = row && row.expires > now ? row : { value: 0, expires: now + ttlSeconds * 1000 };
      live.value += by;
      memory.set(key, live);
      return live.value;
    },
    async read(key) {
      const row = memory.get(key);
      return row && row.expires > Date.now() ? row.value : 0;
    },
  };
}

/**
 * Upstash, which is what Vercel KV is underneath. Plain REST over fetch rather
 * than an SDK, because the whole surface used here is two commands.
 */
function restStore(url, token, fetchImpl) {
  const base = url.replace(/\/+$/, "");
  const fallback = memoryStore();
  let degraded = false;

  const command = async (path) => {
    const res = await fetchImpl(`${base}/${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(`store responded ${res.status}`);
    const body = await res.json();
    return body?.result;
  };

  return {
    kind: "rest",
    get durable() {
      return !degraded;
    },
    async bump(key, by, ttlSeconds) {
      try {
        const total = await command(`incrbyfloat/${encodeURIComponent(key)}/${by}`);
        // Refreshing the window on every write is fine: the keys are date
        // stamped, so the only thing the expiry does is stop them piling up.
        await command(`expire/${encodeURIComponent(key)}/${ttlSeconds}`);
        degraded = false;
        return Number(total);
      } catch (e) {
        // A store that is down must not take the demo down with it. The cap
        // falls back to per instance counting and the server logs why.
        degraded = true;
        console.error("counter store unavailable, falling back to memory:", e.message);
        return fallback.bump(key, by, ttlSeconds);
      }
    },
    async read(key) {
      try {
        const v = await command(`get/${encodeURIComponent(key)}`);
        degraded = false;
        return v == null ? 0 : Number(v);
      } catch (e) {
        degraded = true;
        console.error("counter store unavailable, falling back to memory:", e.message);
        return fallback.read(key);
      }
    },
  };
}

/**
 * Pick a store from the environment. Vercel KV sets the KV_ names; a bare
 * Upstash database sets the UPSTASH_ ones. Neither present means memory, which
 * is correct for local work and is reported honestly by `durable`.
 */
export function createStore(env = {}, fetchImpl = globalThis.fetch) {
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token && typeof fetchImpl === "function") {
    return restStore(url, token, fetchImpl);
  }
  return memoryStore();
}
