// Token pricing, in its own module so the browser can price a run without
// importing the server, which pulls in node:crypto and the Anthropic SDK.

// Claude Sonnet 5.5, USD per token. Cache writes are 1.25x input.
export const PRICING = {
  input: 2 / 1e6,
  output: 10 / 1e6,
  cache_write: 2.5 / 1e6,
  cache_read: 0.1 / 1e6,
};

export function estimateCostUsd(usage = {}) {
  const u = {
    input: usage?.input_tokens ?? 0,
    output: usage?.output_tokens ?? 0,
    cache_write: usage?.cache_creation_input_tokens ?? 0,
    cache_read: usage?.cache_read_input_tokens ?? 0,
  };
  const usd =
    u.input * PRICING.input +
    u.output * PRICING.output +
    u.cache_write * PRICING.cache_write +
    u.cache_read * PRICING.cache_read;
  return { ...u, usd: Math.round(usd * 1e6) / 1e6 };
}
