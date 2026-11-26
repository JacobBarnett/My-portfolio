# AI Mission Control

## What this is

A portfolio project at jacobbarnett.dev. The user types a goal in plain English
("find the most profitable asteroid I can reach, mine 500 tons, bring it home").
An AI agent plans the mission by calling the Rust/WASM physics engine as tools,
compares options, explains its reasoning, and the mission then plays out in the
existing simulator. A side panel shows every tool call live.

Demo target: AI Tinkerers Orange County, December 9 2026.

## Core design principle

**The AI plans, the physics engine does the math.**

The AI never invents numbers. Every distance, delta v, fuel mass, duration and
profit figure must come from a tool result backed by the Rust engine or real
NASA JPL data. If a number is an assumption (commodity prices, mining rate,
ship specs), it comes from `get_assumptions` so it still has a traceable
source, and the UI labels it as an assumption rather than a measurement.

This principle is a check, not a slogan. The final plan carries a `sources` map
from each field to the tool call that produced it, and the client flags any
number in the plan that cannot be traced to a tool result.

## Secrets

- Never commit `.env` or any API key.
- `ANTHROPIC_API_KEY` is read from the environment on the server side only. It
  never reaches the browser and never appears in the build output.
- The model comes from `ANTHROPIC_MODEL`, default `claude-sonnet-5-5`.

## Rust physics

- Physics functions are pure and deterministic. No clocks, no randomness, no IO.
- Every one has unit tests that run with `cargo test` in `mining-physics`.
- Tool inputs and outputs are JSON strings in and JSON strings out, so one
  generic dispatcher can call any tool by name.
- Field names carry their units: `delta_v_km_s`, `travel_days`, `fuel_tons`,
  `profit_usd`, `payload_tons`.
- Errors are returned as data, never panics:
  `{"error":"insufficient_fuel","needed_tons":120,"available_tons":80}`.
  The agent uses these to change its plan, so the error must say what would fix it.
- Mission delta v comes from JPL NHATS data, not from a formula over close
  approach distance. The engine computes fuel, time, yield, cost and the
  timeline from that delta v. See `docs/physics-notes.md` for why.

## Agent limits

- Maximum 24 tool calls per goal, enforced on the server, not the client.
- Maximum model calls and maximum output tokens per reply are both capped.
- A cost estimate is logged for every run from the token usage the API returns.
- The run budget is keyed to a server issued run token. A client cannot mint a
  new run id to get a fresh budget.
- The server owns the tool definitions and the system prompt. It never accepts
  either from the browser.

## Keep the existing simulator working

`/asteroids` and `/mining` are live portfolio pieces. Do not rewrite working
code unless the new feature needs it. The existing `MissionState` methods stay
as they are so the current simulator keeps running. New agent tools are
additive.

## User facing text

UI copy, the README and the How it works page use NO dashes of any kind. No em
dashes, no en dashes, no hyphens used as punctuation. Rephrase instead.
Hyphens inside names like `mining-physics` are fine.

## Working agreement

Work one step at a time. At the end of each step: run the builds and the tests,
summarize what changed and exactly how to test it, then stop and wait.

## Repo facts worth knowing

- Create React App 5 with React 19, plain JavaScript. There is no TypeScript
  config, so new agent code is `.js` with JSDoc types.
- `npm test` is broken on main and was before this project started. See
  `PLAN.md` step 0.
- WASM is built by hand and committed in two places: `src/wasm/` and
  `public/static-wasm/`. The app loads it at runtime from `/static-wasm/` with a
  dynamic import marked `webpackIgnore`. `npm run build` copies the folder into
  `build/`.
- `api/` holds Vercel functions in two runtimes already: `api/nasa.js` (Node)
  and `api/project-payoff.go` (Go). Adding another Node function needs no config.
- The local checkout that matters is `~/dev/my-portfolio`. The old one on the
  Desktop is unreadable. See `PLAN.md` step 0.
