// Replaying a recorded run.
//
// A recorded run is the event log a real run produced, written by
// `scripts/run-mission.mjs --save`. Replaying it calls no model and no tools: it
// emits the events that were recorded, in order, with pauses between them, so
// the page behaves exactly as it does live. That is the backup when the venue
// network fails, when the key is missing, and when a cap is reached.
//
// The one honest wrinkle: a run recorded from the scripted stand in has no
// human scale pauses in it, because nothing was waiting on a model. Replaying
// those gaps as recorded would flash the whole run past in a few milliseconds,
// which would not show anybody anything. So each event type has a floor, and
// the replay waits for whichever is longer, the recorded gap or the floor. A
// recording made against the real API has gaps longer than every floor, so its
// own timing is what you see.

/** Minimum pause before an event of each type, in milliseconds. */
export const FLOOR_MS = {
  run_started: 150,
  thinking: 900,
  tool_call_started: 140,
  tool_call_finished: 260,
  final_plan: 700,
  limit_reached: 400,
  error: 400,
  stopped: 0,
  done: 200,
};

const DEFAULT_MAX_GAP_MS = 2500;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * How long to pause before an event.
 *
 * @param {number} recordedGapMs the gap in the recording
 * @param {string} type the event type
 * @param {number} pace 1 is recorded speed, 2 is twice as fast
 */
export function gapFor(recordedGapMs, type, pace = 1, maxGapMs = DEFAULT_MAX_GAP_MS) {
  const floor = FLOOR_MS[type] ?? 200;
  const recorded = Number.isFinite(recordedGapMs) && recordedGapMs > 0 ? recordedGapMs : 0;
  return Math.min(Math.max(recorded, floor), maxGapMs) / Math.max(pace, 0.01);
}

/**
 * Play a recording through the same event callback `runMission` uses, and return
 * the same shape it returns, so the page cannot tell the difference except
 * where it is meant to: every event carries `replayed: true`.
 *
 * @param {object} recording one file from src/agent/recordings
 * @param {(event: object) => void} onEvent
 * @param {{ signal?: AbortSignal, pace?: number, sleep?: Function, maxGapMs?: number }} [opts]
 */
export async function replayMission(recording, onEvent = () => {}, opts = {}) {
  const sleep = opts.sleep ?? wait;
  const pace = opts.pace ?? 1;
  const signal = opts.signal;
  const source = recording?.events ?? [];

  const events = [];
  let plan = null;
  let totals = recording?.totals ?? {
    tool_calls: 0,
    turns: 0,
    input_tokens: 0,
    output_tokens: 0,
    cost_usd: 0,
  };
  const running = { tool_calls: 0, turns: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 };

  const emit = (event) => {
    const stamped = { ...event, at: Date.now(), replayed: true };
    events.push(stamped);
    onEvent(stamped);
    return stamped;
  };

  if (source.length === 0) {
    emit({
      type: "error",
      error: "empty_recording",
      detail: { hint: "That recording has no events in it." },
    });
    return { ok: false, replayed: true, events, totals: running, plan: null };
  }

  for (let i = 0; i < source.length; i++) {
    if (signal?.aborted) {
      emit({ type: "stopped", reason: "the operator stopped the replay" });
      return { ok: false, replayed: true, events, totals: running, plan };
    }

    const event = source[i];
    const recordedGap = i === 0 ? 0 : (event.at ?? 0) - (source[i - 1].at ?? 0);
    const pause = gapFor(recordedGap, event.type, pace, opts.maxGapMs);
    if (pause > 0) await sleep(pause);

    // The totals the page shows have to climb as the replay goes, not arrive
    // whole at the end, so they are rebuilt from the events rather than taken
    // from the recording's summary.
    if (event.type === "tool_call_finished") running.tool_calls += 1;
    if (event.type === "thinking") running.turns += 1;
    if (event.totals) {
      running.input_tokens = event.totals.input_tokens ?? running.input_tokens;
      running.output_tokens = event.totals.output_tokens ?? running.output_tokens;
      running.cost_usd = event.totals.cost_usd ?? running.cost_usd;
      running.tool_calls = event.totals.tool_calls ?? running.tool_calls;
      running.turns = event.totals.turns ?? running.turns;
    }

    const emitted = emit({ ...event, totals: { ...running } });
    if (emitted.type === "final_plan") plan = emitted.plan ?? null;
  }

  totals = { ...running };
  const failed = events.some((e) => e.type === "error" || e.type === "limit_reached");
  return { ok: !failed, replayed: true, events, totals, plan };
}

/** The recordings, loaded on demand so they stay out of the main bundle. */
export async function loadRecordings() {
  const mod = await import("./recordings/index.mjs");
  return mod.RECORDINGS;
}

/**
 * The recording that best answers a goal. Keyword matched, which is enough for
 * four presets, and it falls back to the first one rather than to nothing.
 */
export function pickRecording(recordings, goal = "") {
  const g = goal.toLowerCase();
  const hit = recordings.find((r) => (r.match ?? []).some((word) => g.includes(word)));
  return hit ?? recordings[0] ?? null;
}
