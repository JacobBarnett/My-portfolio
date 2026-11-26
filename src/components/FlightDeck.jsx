import { PHASE_SEQUENCE } from "../flight/phases.mjs";

/**
 * The flight plan surface inside the simulator: what the agent planned, where
 * the playhead is, and at the end, whether the mission that played matches the
 * mission that was promised.
 *
 * All of the numbers here come from the handover, which came from the engine.
 * This component does arithmetic on none of them.
 */
export default function FlightDeck({
  flight,
  state,
  playing,
  speed,
  comparison,
  details,
  onToggle,
  onScrub,
  onSpeed,
  onRestart,
  onExit,
}) {
  const plan = flight.plan ?? {};
  const totals = flight.sim?.totals ?? {};
  const total = state.total_days || 1;

  return (
    <div className="amds-fp">
      <div className="amds-fp-head">
        <span className="amds-section-label">Flight Plan</span>
        <button className="amds-fp-exit" onClick={onExit}>
          leave flight plan
        </button>
      </div>

      {flight.goal && <div className="amds-fp-goal">{flight.goal}</div>}

      <div className="amds-fp-target">
        {flight.sim?.name ?? plan.target?.name ?? plan.target?.asteroid_id}
        <span className="amds-fp-ship">{plan.ship_id ?? flight.sim?.ship_id}</span>
      </div>

      {/* phase strip, each segment as wide as the phase is long */}
      <div className="amds-fp-strip">
        {flight.frames.map((f, i) => (
          <div
            key={f.phase + i}
            className={"amds-fp-seg" + (i === state.index ? " amds-fp-seg-on" : "")}
            title={f.phase + ", " + f.duration_days + " days"}
            style={{
              flexGrow: Math.max(f.duration_days ?? 0, total * 0.012),
              background: segColor(f.phase, i <= state.index),
            }}
          />
        ))}
      </div>

      <input
        type="range"
        className="amds-slider amds-fp-scrub"
        min={0}
        max={total}
        step={total / 2000}
        value={state.day}
        onChange={(e) => onScrub(parseFloat(e.target.value))}
        aria-label="mission day"
      />

      <div className="amds-fp-now">
        <div>
          <span className="amds-fp-phase" style={{ color: segColor(state.phase, true) }}>
            {state.phase}
          </span>
          <span className="amds-fp-note">{state.note}</span>
        </div>
        <div className="amds-fp-day">
          day {Math.round(state.day)} of {Math.round(total)}
        </div>
      </div>

      <div className="amds-fp-controls">
        <button className="amds-fp-play" onClick={onToggle}>
          {playing ? "pause" : state.done ? "replay" : "play"}
        </button>
        <button className="amds-fp-btn" onClick={onRestart}>
          restart
        </button>
        <div className="amds-fp-speeds">
          {[1, 10, 100].map((s) => (
            <button
              key={s}
              className={"amds-fp-speed" + (speed === s ? " amds-fp-speed-on" : "")}
              onClick={() => onSpeed(s)}
            >
              {s}x
            </button>
          ))}
        </div>
      </div>
      <div className="amds-fp-speed-note">
        One second of playback is {speed} {speed === 1 ? "day" : "days"} of mission time.
      </div>

      <div className="amds-fp-readout">
        <Readout label="Ore aboard" value={tons(state.cargo_tons)} of={tons(totals.tons)} />
        <Readout
          label="Propellant left"
          value={tons(state.propellant_tons)}
          of={tons(totals.propellant_tons)}
        />
        <Readout label="Delta v" value={(totals.delta_v_km_s ?? "?") + " km/s"} />
        <Readout label="Planned profit" value={money(totals.profit_usd)} />
      </div>

      {details && (
        <div className="amds-fp-details">
          <div className="amds-fp-details-row">
            <span>class</span>
            <span>
              {details.composition_class}
              <em>{sourceWord(details.composition_source)}</em>
            </span>
          </div>
          <div className="amds-fp-details-row">
            <span>diameter</span>
            <span>{details.diameter_m ? details.diameter_m + " m" : "unknown"}</span>
          </div>
          <div className="amds-fp-details-row">
            <span>delta v source</span>
            <span>{details.delta_v_source ?? "unknown"}</span>
          </div>
        </div>
      )}

      {state.done && comparison && (
        <div className={"amds-fp-compare" + (comparison.allMatch ? "" : " amds-fp-compare-bad")}>
          <div className="amds-fp-compare-head">
            {comparison.allMatch
              ? "Flown as planned"
              : comparison.mismatches === 1
                ? "One figure did not match the plan"
                : comparison.mismatches + " figures did not match the plan"}
          </div>
          <table>
            <thead>
              <tr>
                <th />
                <th className="amds-fp-r">planned</th>
                <th className="amds-fp-r">flown</th>
              </tr>
            </thead>
            <tbody>
              {comparison.rows.map((r) => (
                <tr key={r.label} className={r.match ? "" : "amds-fp-row-bad"}>
                  <td>{r.label}</td>
                  <td className="amds-fp-r">{show(r.planned, r.unit)}</td>
                  <td className="amds-fp-r">{show(r.simulated, r.unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="amds-fp-compare-note">
            {comparison.allMatch
              ? "The plan and the flight come from the same engine call, so these agree. The table is here so that the one time they do not, you see it."
              : "The flight did not match the plan. Trust the flown column: it is what the timeline actually contains."}
          </p>
        </div>
      )}
    </div>
  );
}

function Readout({ label, value, of }) {
  return (
    <div className="amds-fp-readout-item">
      <div className="amds-fp-readout-label">{label}</div>
      <div className="amds-fp-readout-value">
        {value}
        {of && <span className="amds-fp-readout-of">of {of}</span>}
      </div>
    </div>
  );
}

const segColor = (phase, reached) => {
  const c = PHASE_SEQUENCE[phase] ?? "#8892a4";
  return reached ? c : "rgba(255,255,255,0.08)";
};

const tons = (v) =>
  v == null ? "n/a" : (Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-US") : round1(v)) + " t";

const money = (v) =>
  v == null
    ? "n/a"
    : (v < 0 ? "minus $" : "$") + Math.abs(Math.round(v)).toLocaleString("en-US");

const round1 = (v) => Math.round(v * 10) / 10;

const show = (v, unit) => {
  if (v == null) return "not stated";
  if (unit === "usd") return money(v);
  if (unit === "tons") return tons(v);
  return v + " " + unit;
};

const sourceWord = (s) =>
  s === "spectral_taxonomy" ? "measured" : s === "albedo_inference" ? "inferred" : "assumed";
