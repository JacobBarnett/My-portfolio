# Deploying AI Mission Control

Written for whoever is putting this on the internet, which for now is Jacob.

The site is a Create React App build plus three serverless functions in `api/`.
It already deploys to Vercel. Nothing here changes the build; what changes is
that two of the functions now need secrets and limits.

## What runs where

| Piece | Where it runs | Needs a secret |
| --- | --- | --- |
| The page, the simulator, the wasm tools | The browser | No |
| `api/run.js` | Vercel Node function | Yes, to sign run tokens |
| `api/agent.js` | Vercel Node function | Yes, the model key |
| `api/nasa.js` | Vercel Node function | No |
| `api/project-payoff.go` | Vercel Go function | No |

The model key never reaches the browser. The tools run in the browser, the model
call does not.

## Environment variables

Set these in the Vercel dashboard at **Project, Settings, Environment Variables**.
Add each one to Production, Preview and Development unless the notes say
otherwise.

| Name | Required | Example | What it does |
| --- | --- | --- | --- |
| `ANTHROPIC_API_KEY` | Yes for live runs | `sk-ant-...` | The model key. Without it the page still works: recorded and scripted runs need no key. |
| `ANTHROPIC_MODEL` | No | `claude-sonnet-5-5` | Which model to ask. This is the default. |
| `AGENT_SIGNING_SECRET` | No but recommended | any long random string | Signs run tokens. When absent the secret is derived from the API key, which works but means rotating the key invalidates every run in flight. Generate one with `openssl rand -hex 32`. |
| `DAILY_USD_CAP` | No | `5` | Dollars of model spend per UTC day. Default 5. |
| `DAILY_CALL_CAP` | No | `600` | Tool calls per UTC day. Default 600. |
| `DAILY_RUN_CAP` | No | `120` | Runs started per UTC day. Default 120. |
| `KV_REST_API_URL` | No | set by the integration | Makes the daily caps durable. See below. |
| `KV_REST_API_TOKEN` | No | set by the integration | Same. |

After changing any of these, redeploy. Vercel does not apply new environment
variables to an existing deployment.

## Making the caps durable

Without a store, the daily caps count inside one serverless instance. Vercel
starts and stops instances freely, so the caps become a speed bump rather than a
limit, and a determined visitor could run up a bill. The page reports this
honestly: the top bar says "today, this instance" instead of "today".

To fix it, attach a Redis compatible store:

1. In the Vercel dashboard, open **Storage**, then **Create Database**, then
   pick a Redis offering (Upstash powers the one branded Vercel KV).
2. Connect it to this project. Vercel writes `KV_REST_API_URL` and
   `KV_REST_API_TOKEN` into the project's environment for you.
3. Redeploy.

No code change and no SDK: `src/agent/store.mjs` uses two REST commands. A bare
Upstash database works too, through `UPSTASH_REDIS_REST_URL` and
`UPSTASH_REDIS_REST_TOKEN`.

If the store goes down mid demo, the counters fall back to memory and the server
logs why. It does not take the page down.

## Deploying

```
cd ~/dev/my-portfolio
npm run wasm:build          # only if the Rust changed
git push                    # Vercel builds the pushed branch
```

The build script copies the wasm into `build/static-wasm/`. If `/mining` or
`/mission-control` loads but every tool call fails, that copy is the first thing
to check.

## Checks to run against the live site

1. **The key is not in the bundle.** This runs locally against the same build
   output Vercel publishes:

   ```
   CI=true npm run build
   grep -rl "ANTHROPIC\|sk-ant" build/
   ```

   The grep must find nothing. Grep for those strings, not for the key value: a
   build that embedded the key under a different name would still be caught, and
   nobody has to paste a secret into a terminal to check.

2. **One live run.** Open `/mission-control`, leave the mode on live model,
   press the first preset. Expect tool cards to fill, a plan with every number
   sourced, and a cost in the top bar. Then open the browser network tab and
   confirm `/api/agent` carries no key in the request.

3. **One recorded run.** Switch the mode to recorded and press the same preset.
   Expect the blue banner saying it is a recording, the same tool cards, and no
   network request to `/api/agent` at all.

4. **A capped day.** Temporarily set `DAILY_USD_CAP` to `0.001`, redeploy, and
   press a preset. Expect the page to refuse the live run, name the cap and
   offer the recorded run. Put the cap back afterwards.

5. **The simulator handoff.** From a finished plan, press Fly this mission and
   confirm `/mining` plays it.

## Recording runs

The three recordings in `src/agent/recordings/` were made against the scripted
stand in, because the machine that built them had no key. They are labelled that
way in the page. Once the key is in place, record the real thing:

```
npm run record -- --live
```

That overwrites the same three filenames with real runs, costs a few cents, and
needs no other change. Commit the result.

## What is deliberately not here

No streaming. The live feel comes from tool cards appearing between turns, and
streaming a Vercel Node function through the dev proxy is fiddly enough that it
was not worth the demo risk.

No authentication. The protections are the signed run token, the per run call
budget, the per IP rate limit, the body size cap and the daily caps. That is
sized for a portfolio demo, not for a service.
