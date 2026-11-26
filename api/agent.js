// Vercel function. All of the logic is in src/agent/server.mjs so the CLI and
// the tests can drive it without HTTP.
import { handleAgentRequest } from "../src/agent/server.mjs";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ error: "method_not_allowed", hint: "Use POST." });
    return;
  }
  const ip =
    (req.headers["x-forwarded-for"] ?? "").toString().split(",")[0].trim() ||
    req.socket?.remoteAddress ||
    "unknown";

  const { status, json } = await handleAgentRequest({ body: req.body, ip });
  res.status(status).json(json);
}
