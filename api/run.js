// Issues a signed run token. The budget lives inside the token and the server
// is the only thing that can advance it, so a client cannot mint itself a fresh
// allowance by inventing a new run id. The daily caps and the policy live in
// src/agent/, which is also what the tests drive.
import { handleRunStart } from "../src/agent/server.mjs";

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

  const { status, json } = await handleRunStart({ ip, env: process.env });
  res.status(status).json(json);
}
