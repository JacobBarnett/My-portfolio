# AI Mission Control: build plan

Read `CLAUDE.md` first. The design principle there governs every decision below.

Demo date: December 9 2026. Written November 25 2026, so there are 14 days.

## What exists today

| Piece | State |
| --- | --- |
| `mining-physics/src/lib.rs` | 82 lines, one `MissionState` struct, 6 methods, 0 tests |
| `src/AMDS.jsx` | 1407 lines, the `/mining` simulator, three.js, loads WASM, phase driven |
| `src/AMD.jsx` | 1303 lines, the `/asteroids` browser, fetches JPL close approach data |
| `api/nasa.js` | Vercel Node function proxying the JPL CAD API |
| `api/project-payoff.go` | Vercel Go function, unrelated, proves mixed runtimes work |
| Asteroid data | 5 hardcoded objects in `AMDS.jsx`, about 60 live rows in `AMD.jsx` |
| Economics | None. No prices, no revenue, no cost, no profit anywhere |

Existing Rust functions: `delta_v`, `fuel_for_delta_v`, `transfer_delta_v`,
`tick`, `mission_score`, `time_to_capacity`.

Missing for the tools we need: travel time, launch windows, mining yield in
tons, revenue, cost, profit, ship feasibility, and a mission timeline.

## Step 0: unblock the repo

**Status: done, 2026-11-25.**

1. **Done.** The Desktop checkout is unreadable. Every file in
   `~/Desktop/my app` carries the macOS `dataless` flag and every read fails
   instantly with `Operation timed out`, including `.git/HEAD`, so git itself
   reports "not a git repository". The content was evicted to iCloud and there
   is no provider left to fetch it from. Work happens in `~/dev/my-portfolio`,
   a fresh clone of `main`, on a path that is not synced. No local work was
   lost: every source file on the Desktop had an mtime at or before the last
   push.
2. **Done.** Rust had no default toolchain, so `cargo` and `rustc` both
   refused to run. Fixed with `rustup default stable` and
   `rustup target add wasm32-unknown-unknown`. `cargo build --release` and
   `cargo test` now work. `wasm-pack` 0.14.0 was already installed.
3. Fix `npm test`, which fails on main for two separate pre-existing reasons.
   First, `react-router-dom` 7.13.1 declares `main: ./dist/main.js`, a file
   that does not exist, and CRA's Jest ignores the `exports` map, so every
   suite that imports `src/App.js` dies at resolution. A `moduleNameMapper`
   entry pointing at `dist/index.js` fixes it. Second, `src/App.test.js` is
   still the stock Create React App test asserting the text "learn react",
   which this portfolio has never contained. Replace it with a real smoke test.
   Agent and tool tests run under `node --test`, not Jest, so they do not
   inherit this problem.
4. Add a documented wasm build script. Today the artifact is committed in two
   places and rebuilt by hand. Add
   `"wasm:build": "wasm-pack build mining-physics --target web --out-dir ../public/static-wasm"`
   plus a copy into `src/wasm/`, so there is one command and no drift.

Files: `package.json`, `src/App.test.js`, a new `jest` block or
`config-overrides`, `docs/physics-notes.md`.

## Step 1: Rust physics as AI tools

**Status: done, 2026-11-25.** 44 cargo tests and 8 node tests pass. The tool
bench is at `/tools`.

New file `mining-physics/src/tools.rs`, one `pub fn` per tool, each taking and
returning a JSON string, plus a single `#[wasm_bindgen] pub fn call_tool(name:
&str, input_json: &str) -> String` dispatcher. `lib.rs` keeps `MissionState`
untouched so the existing simulator does not change behavior.

Tools:

- `get_assumptions` returns every constant with a citation: commodity prices
  per ton, mining rate, ship specs, cost model. Exists so that even an
  assumption is traceable.
- `list_ships` returns the ship catalog. Needed because the agent is told to
  recover from a failure by trying a bigger ship, and today nothing tells it
  what ships exist.
- `search_asteroids(max_delta_v_km_s, min_diameter_m, composition, limit)`
- `get_asteroid_details(id)`
- `calculate_transfer(asteroid_id, ship_id, payload_tons)` returns
  `delta_v_km_s`, `travel_days`, `fuel_tons`, `launch_window`
- `estimate_mining(asteroid_id, target_tons, ship_id)` returns `yield_tons`,
  `mining_days`
- `estimate_profit(asteroid_id, tons, composition)` returns `revenue_usd`,
  `cost_usd`, `profit_usd` with the breakdown
- `check_ship(ship_id, mission)` returns feasible plus the binding constraint
- `simulate_mission(plan)` returns the full timeline
- `compare_candidates(asteroid_ids[], ship_id, target_tons)` returns one row
  per candidate with delta v, days, fuel, profit. See the budget note below.

Physics decisions, all documented in `docs/physics-notes.md`:

- **Delta v comes from JPL, not from a formula.** The existing
  `transfer_delta_v` models a geocentric Hohmann transfer to an altitude equal
  to the asteroid's distance, using Earth's gravitational parameter. For any
  target past a few million km the second term vanishes and the result pins to
  about 3.19 km/s no matter which asteroid you pick. Eros, Psyche and Bennu all
  return the same number to three digits, which would make the agent's core job
  of comparing targets meaningless. The NHATS API returns real mission delta v
  per object, verified: 730 objects at `dv=6, dur=450, stay=8`, each with
  `min_dv.dv` in km/s and `min_dv.dur` in days. `calculate_transfer` takes that
  delta v as an input and computes fuel, mass and time from it.
- **The rocket equation must carry the payload.** `fuel_for_delta_v` uses
  `ship_mass_kg` as the dry mass and ignores cargo, so the return leg with 500
  tons of ore aboard is badly underestimated. The new function takes dry mass
  plus payload.
- **Scale.** The current ship holds 1000 kg, which is one ton, so the example
  goal of 500 tons is impossible for every existing configuration. The ship
  catalog needs realistic capacities, or goals get restated in kg. Flagging
  rather than guessing.
- **Composition is an estimate and must say so.** `AMD.jsx` derives a
  platinum group metal score by looking for "(M)" in the object's name, which
  JPL names do not contain, so it returns the S class default for nearly
  everything. SBDB does carry real diameter, albedo, density and rotation
  period, verified against 433 Eros and 1986 DA, but spectral taxonomy is often
  absent: 1986 DA is a known M type and SBDB returned no spectral field for it.
  So composition is reported as a class when known and as unknown otherwise,
  with the value estimate labeled an assumption.
- The orbital elements drawn in `AMD.jsx` use `Math.random()`. They are
  decoration. Anything the agent reasons about comes from a tool.

Data: extend `api/nasa.js` or add `api/nhats.js` to proxy NHATS and SBDB with a
cache header. Bundle `src/agent/asteroids.json`, about 50 real objects with
real delta v, as the primary source for the demo so that no live call stands
between a keystroke and the stage. Live refresh is a button, not a dependency.

JavaScript layer: `src/agent/tools.js` with one definition per tool (name,
description written for the model including units, `input_schema`) and
`runTool(name, input)` returning the JSON plus elapsed ms.

Tests: `cargo test` per function with sanity checks (heavier payload needs more
fuel, impossible missions return a typed error, profit goes negative when cost
exceeds revenue, every tool rejects malformed JSON without panicking) and a
`node --test` suite that calls every tool once.

Dev surface: a `/tools` dev route with a dropdown per tool and a JSON textarea.

## Step 2: the agent backend

**Status: done, 2026-11-25, except the live API check.** 47 node tests pass. The
three goals run end to end with `npm run mission`. Nothing has been run against
the real Anthropic API yet, because there is no key on this machine: see the
note at the end of this section.

- `api/agent.js`, Vercel Node function, `@anthropic-ai/sdk`. It owns the system
  prompt and the tool definitions. It accepts `{run_token, messages}` only.
- Hardening, because a relay that forwards arbitrary messages to Anthropic on
  Jacob's key is an open proxy: a separate `api/run.js` issues a signed run
  token; the per run budget lives server side keyed to that token so a new
  client id cannot buy a fresh budget; incoming `tool_result` ids must match
  `tool_use` ids the server actually issued; request body size cap; per IP rate
  limit; daily cap from env.
- Prompt caching on the system prompt and tool definitions, which are resent on
  every turn of the loop and are the bulk of the input tokens.
- `src/agent/loop.js`: `runMission(goal, onEvent)` in the browser, emitting
  `thinking`, `tool_call_started`, `tool_call_finished`, `final_plan`,
  `limit_reached`. Tools execute in the browser so they run in the same WASM
  engine the simulator uses, which is the point of the demo.
- `src/agent/systemPrompt.js` with the rules from the brief, plus: the final
  plan JSON carries a `sources` object mapping each numeric field to the id of
  the tool call it came from.
- Every run's event log is written to a file from the first day, so recorded
  runs for step 5 are a side effect rather than new work.

**Budget arithmetic.** The brief says 15 tool calls and also says compare at
least 3 candidates. One search, then details, transfer, mining and profit for
each of 3 candidates, then a ship check and a simulate, is exactly 15. That
leaves zero room for the error recovery the same brief asks for, and the
impossible challenge needs at least one full replan. Two changes: the cap goes
to 24, and `compare_candidates` collapses twelve calls into one, which also
removes ten network round trips from the live demo.

## Step 3: Mission Control UI

**Status: done, 2026-11-25.** Route `/mission-control`. 51 node tests and 6 jest
tests pass. The page runs with no key through scripted mode.

New route `/mission-control`, matching the existing dark panel styling from
`AMDS.css`. Left: goal input, four preset buttons, streamed reasoning. Right:
tool call cards with name, spinner then result, duration, expandable input and
output JSON, errors highlighted. Center or bottom: the mission plan card with
the candidate comparison table, the winner highlighted, risks, and a "Fly this
mission" button.

Click to source is implementable because of the `sources` map from step 2:
every number in the plan card is a button that scrolls its tool card into view
and flashes it. Any number without a source renders with an unverified marker,
which is the design principle made visible.

Running total of tool calls, tokens and estimated cost. A Stop button that
aborts the fetch and the loop.

Files: `src/MissionControl.jsx`, `src/MissionControl.css`,
`src/components/ToolCallCard.jsx`, `src/components/MissionPlanCard.jsx`,
`src/App.js`, `vercel.json`.

### Step 3 notes

**Two run modes, and the honest labelling of the second.** The live mode drives
`/api/run` and `/api/agent`, so it needs a key and it spends money. Scripted
mode drives `src/agent/offlineTransport.mjs`, which answers from the same
scripted stand in the CLI uses, with no model and no network. The tools are the
real wasm either way, so the numbers in a scripted run are still the engine's.
The page says so in the panel whenever scripted mode is on, because a demo that
quietly shows canned output while implying a model is running is the exact
dishonesty this project is built against.

The scripted transport keeps the response shape and the call ceiling, and drops
the signed tokens, the rate limit and the message validation, which exist to
defend a real key that is not present here. The real path still goes through all
of them. A node test asserts the shape and the ceiling so the two cannot drift.

**Click to source.** Every number in the plan card goes through one component
that looks its path up in `traceNumbers`. A number traced to a successful call
renders as a button carrying the tool name, and pressing it scrolls that tool
card into view and flashes it. A number the agent declared as the operator's own
renders with a quiet "yours" tag. A number with no usable source renders amber
with an "unverified" tag, and the card header counts them. There is no code path
that renders a number as plain text with no provenance at all.

Four jest tests cover exactly that, using the real `traceNumbers` rather than a
stand in: a sourced number reports its call id when pressed, a missing source
shows unverified, an operator supplied number is labelled as theirs, and a
number whose tool errored in the run counts as unverified rather than as traced.

**The candidate table comes from the engine, not from the plan.** It renders the
last successful `compare_candidates` result, highlighting `best_by_profit` and
greying the rows that are not feasible with their binding constraint in place of
a profit figure. The composition column carries a measured, inferred or assumed
tag, because class is an inference for most of the catalogue.

**Pricing moved out of the server.** `estimateCostUsd` is now
`src/agent/pricing.mjs`, since the browser needs to price a scripted run and
importing `server.mjs` would pull in `node:crypto` and the Anthropic SDK.
`server.mjs` re-exports it, so nothing that imported it from there changed.

**Fly this mission** writes `{goal, plan, timeline}` to session storage under
`amc.flightPlan` and navigates to `/mining`. The simulator does not read that
key yet. Wiring it is Step 4, which is the next step and the reason the handoff
is written now rather than later.

**Not verified by me.** The wasm loads through a dynamic import of
`/static-wasm/mining_physics.js`, which jsdom cannot do, so no automated test in
this repo proves a tool call succeeds in a browser. Someone has to open
`/mission-control`, pick scripted and watch the tool cards fill. Same open check
as `/mining` from Step 0.

## Step 4: missions play in the simulator

**Status: done, 2026-11-25.** 69 node tests and 13 jest tests pass. Press Fly
this mission in Mission Control and the simulator plays the planned timeline.

`simulate_mission` returns keyframes that match the phases `AMDS.jsx` already
has: `STANDBY`, `TRANSIT`, `APPROACH`, `ANCHORING`, `DRILLING`, `EXTRACTING`,
`RETURNING`, `COMPLETE`. The simulator is already phase driven with a tick
loop, so playing a supplied timeline means driving those phases from
timestamps instead of from button presses. Add a scrubber and 1x, 10x, 100x
speeds, a mission log ticking real numbers, and a closing card comparing
planned against simulated.

Files: `src/AMDS.jsx`, `src/agent/timeline.js`.

### Step 4 notes

**The timeline is the only input.** `src/flight/flightPlan.mjs` holds the whole
playback model and has no React and no three.js in it, so the arithmetic is
testable in node. `stateAt(frames, day)` is the single entry point: give it a
day and it returns the phase, the note, the progress through that phase, the
propellant left and the ore aboard. The simulator drives it from a clock and
from the scrubber, and recomputes nothing. Propellant and ore are interpolated
inside a phase so the gauges move smoothly, and the comment says so, because the
honest figures are the ones at the phase boundaries.

**What the simulator hides in flight mode.** The dashboard's own ship
configuration, delta v analysis and systems gauges are a kilogram scale model
with a thousand kilogram hold, which is a different mission from the one the
agent planned in tons. Showing both at once would put two missions on one
screen, so in flight mode those panels are replaced by the flight deck and the
readouts are the plan's. The manual and auto modes are untouched and still work
exactly as before when no plan has been handed over.

**Planned against flown.** When the playhead reaches the end, the deck shows a
table of seven figures, planned beside flown, from `comparePlanToTimeline`. They
agree, because both come from the same engine call, and the card says that is
why. The point of showing it is the case where they do not: a node test feeds it
a plan whose profit was altered and the row turns red. The tolerance is tight on
purpose, a twentieth of a day and a dollar, with the reasoning in a comment,
because a card that cries wolf teaches people to ignore it.

**The handover is one function, tested from both ends.** `makeHandover` and
`writeFlightPlan` live beside `readFlightPlan`, so Mission Control's write and
the simulator's read are checked against each other rather than against two
copies of the same assumption. The end to end test runs a full scripted mission,
writes the handover exactly as the button does, reads it back, scrubs to the
end, and asserts the agent's plan matches the engine's timeline on every line.
A malformed key, a key holding a phase the simulator cannot play, and a browser
that refuses storage all degrade to no plan rather than to a crash.

**Phase names are shared, not duplicated.** `src/flight/phases.mjs` now owns the
eight phases and their colors, and both the simulator's badge and the deck's
strip read from it.

**Not verified by me.** Nothing in jsdom can mount the simulator, because
three.js needs WebGL and the tools need a wasm fetch. So the ship moving, the
anchor and detach at the right moments and the drill particles are unverified by
test. Plan a mission at `/mission-control`, press Fly this mission, and watch it
at 100x.

## Step 5: limits, demo mode, deploy

**Status: built, 2026-11-25. The deploy itself is Jacob's to run.** 99 node
tests and 16 jest tests pass. Caps, recorded runs and the deploy guide are in.
Nothing has been deployed and no live run has happened, because that needs the
key and the Vercel account.

Daily spending cap and per IP limits with a friendly message. Recorded runs
replayed with realistic timing and no API calls, offered automatically when the
live API fails or a limit is hit. Deploy to the existing Vercel project. Exact
dashboard steps for `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` and the limit vars.
Verify the key is absent from the build by grepping `build/` for `ANTHROPIC`
and `sk-ant`, not for the key value. Check one live run and one recorded run on
the live site.

### Step 5 notes

**Three limits, which are easy to confuse, so they are named apart in the code.**
The per IP rate limit in `budget.mjs` is in memory and is a speed bump against a
script. The per run call budget rides in the signed token and is 24. The daily
caps in `limits.mjs` are dollars, tool calls and runs started per UTC day, and
they are the ones standing between a public URL and a surprising bill. They are
checked before the model is called, not after, and a test asserts the model is
never reached on a capped day.

**The caps are durable when a store is configured, and say so when it is not.**
`store.mjs` uses a Redis compatible REST store when `KV_REST_API_URL` and
`KV_REST_API_TOKEN` are present, through two commands and plain fetch, with no
SDK. Without them it counts in memory, which resets with every cold start. The
page does not hide the difference: the top bar reads "today" when the count is
durable and "today, this instance" when it is not. A store that goes down falls
back to memory and logs why rather than taking the demo down, and the degraded
store stops reporting itself as durable.

**The replay hole from Step 2 is closed, as far as it can be.** A signed token
is stateless, so an old token from the same run stays valid until it expires.
The store now records how far each run actually got, and a token claiming fewer
calls than that is refused with `stale_run_token`. Without a durable store this
is still per instance, which is better than nothing and is not claimed to be
more.

**Recorded runs are the real event logs, not a mock.** `npm run record` writes
the three demo runs to `src/agent/recordings/` with stable filenames, and
`replay.mjs` emits those events through the same callback the live loop uses, so
the page behaves identically. Every replayed event carries `replayed: true` and
the page shows a banner naming the recording and the date it was made.

One honest wrinkle, documented in the module: a run recorded from the scripted
stand in has no human scale pauses in it, because nothing was waiting on a
model, so replaying its own gaps would flash the whole run past in milliseconds.
Each event type therefore has a floor and the replay waits for whichever is
longer, the recorded gap or the floor. A recording made against the real API has
gaps longer than every floor, so its own timing is what plays. There is a test
for both halves of that.

**The three recordings in the repo were made against the scripted stand in,**
because there is still no key on this machine. Their `live` field is false and
the banner says so in amber. `npm run record -- --live` overwrites the same three
filenames with real runs and nothing else changes.

**The fallback is offered, not substituted.** When a live run cannot happen for
any of ten reasons, the problem panel explains it in plain words and offers two
buttons: play the recorded run, or run it scripted. It never quietly serves a
recording while implying a model ran, because that is the one thing this whole
project is built against. Two jest tests drive the real loop against a failing
server and assert the offer appears.

**Recordings are lazy loaded.** The index is reached through a dynamic import,
so the 60 KB of event logs land in their own 8 KB chunk instead of in the main
bundle.

**Fixed while nearby.** `api/nasa.js` hardcoded `date-max=2026-12-31`, which
would have silently emptied the `/asteroids` page three weeks after the demo. It
is now a rolling window around today, with a cache header.

**What is left, and it needs Jacob.** The deploy, the environment variables, the
optional store, one live run and one recorded run on the live site, and the live
recording. `docs/deploy.md` has the dashboard steps, the variable table and five
checks to run against the deployed site, including setting `DAILY_USD_CAP` to a
thousandth of a dollar to prove the cap refuses a run and offers the recording.

## Step 6: polish and rehearse

How it works page with the diagram and the one line principle. Rewrite
`README.md`, which is still untouched Create React App boilerplate. Error
handling pass for missing key, network failure, WASM load failure and tool
errors. `DEMO_SCRIPT.md` with the five minute runthrough and the recorded run
backup.

## Risks

1. Fourteen days for six steps on a machine this slow. Steps 1 to 3 are the
   demo. Step 4 has a credible fallback already written into the brief. Steps 5
   and 6 are where to cut if time runs out, except for recorded runs, which is
   why step 2 captures event logs from the start.
2. ~~`api/nasa.js` hardcodes `date-max=2026-12-31`.~~ Fixed in Step 5: the
   window now rolls around today, so the `/asteroids` page does not quietly
   empty three weeks after the demo.
3. Streaming from a Vercel Node function through the CRA dev proxy is fiddly.
   The live feel comes from tool cards appearing between turns, so the first
   version does not stream and streaming is a step 6 nicety.
4. The brief specifies `.ts` files. This repo is plain JavaScript with no
   TypeScript configured, and migrating CRA to TypeScript two weeks before a
   demo is not a good trade. New code is `.js` with JSDoc types.

## Step 2 notes

**What the browser may send.** `/api/agent` accepts only `{run_token, messages}`,
and `messages` must be the shape the loop produces: a goal string first, then
alternating assistant content and tool results, where every `tool_result`
answers a `tool_use` id present in the submitted history. Free text after the
first turn is refused outright. That is what keeps the endpoint from working as
a general purpose Claude relay on Jacob's key. The system prompt and the tool
definitions are added by the server and a client that sends its own is ignored,
which is covered by a test.

**The budget is in the token, not in the client.** `/api/run` mints an HMAC
signed token holding the run id, the call count and a 15 minute expiry. Each
turn returns a new token with the count advanced by the number of tool calls the
model asked for. A client cannot edit the count without the secret and cannot
mint itself a fresh allowance. The one hole left is replay: an old token from the
same run is still valid until it expires. Closing that needs durable storage,
which is Step 5's daily cap, and the short lifetime limits the damage until then.
The per IP rate limit is in memory and therefore per serverless instance, so it
is a speed bump rather than a quota, and it is labelled that way in the code.

**Provenance has three states, not two.** The first run of the checker found
that some numbers in a plan legitimately cannot come from a tool: the 500 ton
target is the operator's own figure. So a number is `tool` when it traces to a
call that succeeded, `stated` when the model declares it came from the request,
and `untraced` when there is no source or the named tool never ran or failed.
Only `untraced` is a problem, and the CLI exits non zero on one.

**The scripted model.** `src/agent/offlineModel.mjs` is a stand in, not a model.
It exists so the loop, the budget and the event stream can be exercised with no
key and no spend, and it builds its plan out of the real tool results in the
conversation, so the numbers it reports are the engine's. Writing it was worth
it for a second reason: the provenance checker caught the script claiming a
figure from a tool it had not called, and caught it costing a 2000 ton haul that
fits the hold but not the propellant. Those are exactly the two failure modes
the design is meant to make impossible to hide, and they showed up in my own
code first.

**Not yet verified against the real API.** There is no `ANTHROPIC_API_KEY` on
this machine, so the live path has never executed. Specifically unverified: that
`claude-sonnet-5-5` accepts the request as built, the `fallbacks: "default"`
parameter with the `server-side-fallback-2026-07-01` beta, whether the model
reliably emits the `sources` map, and the real token and cost figures. The cost
model is priced from the published Sonnet 5.5 rates and is arithmetic, not a
measurement. Run `npm run mission -- --live` once the key is in place.

**Model choice.** The default is `claude-sonnet-5-5` from `ANTHROPIC_MODEL`, as
specified. Forced `tool_choice` is not available on this model, so the prompt
names the tools it wants instead, and thinking cannot be disabled, so the loop
passes assistant content back unchanged including thinking blocks. There is a
test asserting that, because stripping them is the obvious tidy up and it would
silently cost the model its reasoning.
