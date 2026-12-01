// A design bench for Atlas Motion's motor catalogue.
//
// Atlas describes Vector as a platform that "translates program requirements
// into a motion system design, simulates performance, and connects directly
// to prototyping and production". This page is the first two of those three,
// built on their published specifications.
//
// It leads with the validation rather than the interactive part on purpose.
// Anybody can ship a calculator; the question a reader should have is whether
// its numbers mean anything, so the answer is the first thing on the page.

import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { MOTORS, PUBLISHED_RUN, variant } from "./atlas/catalog.mjs";
import { validatePublishedRun } from "./atlas/validate.mjs";
import { design } from "./atlas/designer.mjs";
import { sweepThrottle } from "./atlas/bench.mjs";
import { propByLabel } from "./atlas/shelf.mjs";
import { adiabaticRise, riseAt, thermalBudget, timeConstant } from "./atlas/thermal.mjs";
import { SERIES, SweepChart, ThermalChart } from "./atlas/ui/Charts.jsx";
import LiveRun from "./atlas/ui/LiveRun.jsx";
import "./AtlasBench.css";

const pct = (v) => `${(v * 100).toFixed(1)}%`;
const int = (v) => Math.round(v).toLocaleString();

/* ─────────────────────────────── building blocks ───────────────────────── */

function Stat({ value, unit, label, detail, tone = "" }) {
  return (
    <div className={`ab-stat ${tone}`}>
      <div className="ab-stat-v">
        {value}
        {unit && <span className="ab-stat-u">{unit}</span>}
      </div>
      <div className="ab-stat-l">{label}</div>
      <p className="ab-stat-d">{detail}</p>
    </div>
  );
}

function Assumptions({ items, label = "What this rests on" }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="ab-assume">
      <button type="button" className="ab-assume-b" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? "−" : "+"} {label} ({items.length})
      </button>
      {open && (
        <ul className="ab-assume-l">
          {items.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ───────────────────────────────── the page ────────────────────────────── */

export default function AtlasBench() {
  const [thrust, setThrust] = useState(300);
  const [cells, setCells] = useState(4);
  const [ambient, setAmbient] = useState(25);
  const [hA, setHA] = useState(0.25);
  const [pick, setPick] = useState(0);
  const [showTable, setShowTable] = useState(false);

  const check = useMemo(() => validatePublishedRun(), []);

  // The tab is part of the page. Restored on the way out so the rest of the
  // site keeps its own title.
  useEffect(() => {
    const was = document.title;
    document.title = "Pathfinder Bench · Jacob Barnett";
    return () => {
      document.title = was;
    };
  }, []);

  const requirement = useMemo(
    () => ({ thrust_per_motor_g: thrust, cells, ambient_c: ambient, hA }),
    [thrust, cells, ambient, hA],
  );

  const result = useMemo(() => design(requirement), [requirement]);

  // Back to the recommendation whenever the question changes. The list is
  // re-ranked on every edit, so holding row 4 selected would silently leave
  // the charts showing a different motor than the one that was picked.
  useEffect(() => {
    setPick(0);
  }, [requirement]);

  const chosen = result.candidates[Math.min(pick, result.candidates.length - 1)] ?? null;

  const sweep = useMemo(() => {
    if (!chosen) return [];
    const motor = variant(chosen.motor, chosen.kv);
    const prop = propByLabel(chosen.prop);
    if (!motor || !prop) return [];
    return sweepThrottle({ motor, prop, cells, steps: 40 });
  }, [chosen, cells]);

  const thermal = useMemo(() => {
    if (!chosen || chosen.heat_w == null) return null;
    const motor = variant(chosen.motor, chosen.kv);
    const mass = motor.mass_g / 1000;
    const budget = thermalBudget({ motor, heat_w: chosen.heat_w, ambient_c: ambient, hA });
    // Scale the time axis to whichever outcome is the answer. A design that
    // cooks wants to show the crossing; a design that survives wants to show
    // the plateau, and four time constants is 98% of the way there. A fixed
    // window does neither and leaves the reader to infer the verdict.
    const tau = timeConstant(mass, hA);
    const span = budget.sustainable
      ? Math.max(tau * 4, 30)
      : Math.min(Math.max(budget.seconds_adiabatic * 1.8, 10), tau * 6);
    const n = 60;
    const pts = (f) =>
      Array.from({ length: n + 1 }, (_, i) => {
        const x = (i / n) * span;
        return { x, y: ambient + f(x) };
      });
    return {
      budget,
      span,
      curves: [
        {
          key: "adiabatic",
          label: "No cooling",
          color: SERIES.current,
          points: pts((t) => adiabaticRise(chosen.heat_w, mass, t)),
        },
        {
          key: "cooled",
          label: `Cooled (${hA} W/K)`,
          color: SERIES.thrust,
          points: pts((t) => riseAt(t, chosen.heat_w, mass, hA)),
        },
      ],
    };
  }, [chosen, ambient, hA]);

  return (
    <main className="ab">
      {/* ─────────────── hero ─────────────── */}
      <header className="ab-hero">
        <p className="ab-eyebrow">An independent study of a published catalogue</p>
        <h1>Pathfinder Bench</h1>
        <p className="ab-sub">
          A physics model of Atlas Motion's motors, checked against their own test data.
        </p>
        <p className="ab-by">
          Built by <a href="https://www.jacobbarnett.dev">Jacob Barnett</a> ·{" "}
          <a href="https://github.com/JacobBarnett/My-portfolio/tree/main/src/atlas">Source and tests</a> ·{" "}
          <Link to="/">Other work</Link>
        </p>
      </header>

      <LiveRun />

      {/* ─────────────── validation ─────────────── */}
      <section className="ab-sec">
        <h2>Does the model mean anything?</h2>
        <p className="ab-p">
          Atlas publishes three constants for each motor and no thrust figures for any of them.
          Everything above is built from those constants alone: the speed is what the solver
          found, the heat is the thermal model, and the stop is their published magnet limit.
          So the question worth asking is whether any of it is true.
        </p>
        <p className="ab-p">
          Atlas has published one real run: a 3115 at 1100&nbsp;Kv on a 10&times;5&times;3, in{" "}
          <a href={PUBLISHED_RUN.source}>Atlas Testing</a>, 15 September 2026. Peaks of{" "}
          {PUBLISHED_RUN.peak_current_a}&nbsp;A, {(PUBLISHED_RUN.peak_electrical_w / 1000).toFixed(2)}&nbsp;kW,{" "}
          {PUBLISHED_RUN.peak_thrust_kgf}&nbsp;kgf and {int(PUBLISHED_RUN.peak_rpm)}&nbsp;RPM. Nothing below is
          fitted to those numbers &mdash; the model is built from the catalogue alone and then
          pointed at them.
        </p>

        <div className="ab-stats">
          <Stat
            value={pct(Math.abs(check.checks.voltage.error))}
            label="Terminal voltage, two ways"
            detail={`Back EMF plus the winding drop gives ${check.checks.voltage.predicted.toFixed(2)} V. Their power over their current gives ${check.checks.voltage.measured.toFixed(2)} V. The two routes share no terms.`}
          />
          <Stat
            value={check.checks.figure_of_merit.implied.toFixed(3)}
            label="Implied propeller figure of merit"
            detail="Derived from their measurement rather than assumed, then checked against the 0.5–0.7 band real propellers occupy. It landed inside without being tuned."
          />
          <Stat
            value={check.reconciliation.implied_winding_rise_c.toFixed(0)}
            unit="°C"
            label="Where the residual goes"
            detail={`Closing the gap exactly needs ${(check.reconciliation.required_rm_ohm * 1000).toFixed(0)} mΩ against a catalogued ${(check.reconciliation.catalogued_rm_ohm * 1000).toFixed(0)}. Copper gains 0.4% per degree, and they ran this motor until the insulation melted.`}
            tone="ab-stat-key"
          />
        </div>

        <p className="ab-p ab-note">
          That last one is the interesting result. A first-order model holds resistance
          constant, so the 3.4% it misses by is not noise &mdash; it is the one term the model
          leaves out, appearing at the only operating point extreme enough to expose it.
          Which is the same divergence at the edges of the power band that Atlas describes
          in that article.
        </p>

        <Assumptions items={check.caveats.concat(check.checks.voltage.assumes)} />
      </section>

      {/* ─────────────── the bench ─────────────── */}
      <section className="ab-sec">
        <h2>Requirements in, a motion system out</h2>
        <p className="ab-p">
          Every catalogued motor against every propeller it could sensibly turn, ranked by
          grams of thrust per electrical watt. Designs that fail are kept in the list with
          the reason, because &ldquo;nothing works&rdquo; is less useful than knowing which
          limit to move.
        </p>

        <div className="ab-controls">
          <label>
            <span>Thrust needed, per motor</span>
            <input
              type="range"
              min="50"
              max="2500"
              step="25"
              value={thrust}
              onChange={(e) => setThrust(+e.target.value)}
            />
            <output>{thrust} g</output>
          </label>
          <label>
            <span>Battery</span>
            <select value={cells} onChange={(e) => setCells(+e.target.value)}>
              {[2, 3, 4, 6, 8].map((c) => (
                <option key={c} value={c}>
                  {c}S &middot; {(c * 3.7).toFixed(1)} V
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Ambient</span>
            <input
              type="range"
              min="-10"
              max="50"
              step="5"
              value={ambient}
              onChange={(e) => setAmbient(+e.target.value)}
            />
            <output>{ambient} &deg;C</output>
          </label>
          <label>
            <span>Cooling</span>
            <input
              type="range"
              min="0.05"
              max="1"
              step="0.05"
              value={hA}
              onChange={(e) => setHA(+e.target.value)}
            />
            <output>{hA.toFixed(2)} W/K</output>
          </label>
        </div>

        {result.recommended ? (
          <div className="ab-picks">
            <div className="ab-verdict ab-ok">
              <span className="ab-pick-k">Most efficient</span>
              <b>{result.recommended.name}</b> at {result.recommended.kv}&nbsp;Kv on a{" "}
              {result.recommended.prop} &mdash; {Math.round(result.recommended.throttle * 100)}%
              throttle, {result.recommended.current_a.toFixed(1)}&nbsp;A,{" "}
              {result.recommended.specific_thrust_g_per_w.toFixed(2)}&nbsp;g/W,{" "}
              {result.recommended.mass_g}&nbsp;g motor.
            </div>
            {result.lightest && result.lightest !== result.recommended && (
              <div className="ab-verdict ab-alt">
                <span className="ab-pick-k">Lightest that works</span>
                <b>{result.lightest.name}</b> at {result.lightest.kv}&nbsp;Kv on a{" "}
                {result.lightest.prop} &mdash; {Math.round(result.lightest.throttle * 100)}%
                throttle, {result.lightest.current_a.toFixed(1)}&nbsp;A,{" "}
                {result.lightest.specific_thrust_g_per_w.toFixed(2)}&nbsp;g/W,{" "}
                {result.lightest.mass_g}&nbsp;g motor.
              </div>
            )}
            <p className="ab-pick-note">
              A bigger disc is always cheaper per gram of thrust, so ranking by efficiency
              alone will always reach for the largest motor and propeller in the catalogue.
              That is true and, on its own, not advice. The lighter option is the other half
              of the trade.
            </p>
          </div>
        ) : (
          <p className="ab-verdict ab-bad">
            Nothing in the catalogue delivers {thrust}&nbsp;g per motor on {cells}S within its
            current rating and thermal budget. Raise the cell count, lower the target, or
            accept a duty cycle.
          </p>
        )}

        <div className="ab-table-wrap">
          <table className="ab-table ab-table-pick">
            <caption className="ab-sr">Candidate motor and propeller pairings, ranked</caption>
            <thead>
              <tr>
                <th scope="col">Motor</th>
                <th scope="col">Mass</th>
                <th scope="col">Prop</th>
                <th scope="col">Throttle</th>
                <th scope="col">Current</th>
                <th scope="col">g/W</th>
                <th scope="col">Hold for</th>
                <th scope="col">Verdict</th>
              </tr>
            </thead>
            <tbody>
              {result.candidates.map((c, i) => (
                <tr
                  key={`${c.motor}-${c.kv}-${c.prop}`}
                  className={`${i === pick ? "ab-row-on" : ""} ${c.feasible ? "" : "ab-row-no"}`}
                  onClick={() => setPick(i)}
                  tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && setPick(i)}
                >
                  <th scope="row">
                    {c.motor} <span className="ab-dim">{c.kv} Kv</span>
                    <span
                      className={`ab-rated ${c.limits.includes("voltage") ? "ab-rated-bad" : ""}`}
                      title={`Atlas rates this motor ${c.rated_cells[0]}S to ${c.rated_cells[1]}S`}
                    >
                      {c.rated_cells[0]}&ndash;{c.rated_cells[1]}S
                    </span>
                  </th>
                  <td>{c.mass_g} g</td>
                  <td>
                    {c.prop}
                    {c.prop_provenance === "measured" && (
                      <span className="ab-tag" title={c.prop_source}>
                        measured
                      </span>
                    )}
                  </td>
                  <td>{c.throttle == null ? "—" : `${Math.round(c.throttle * 100)}%`}</td>
                  <td>
                    {c.current_a == null ? "—" : `${c.current_a.toFixed(1)} A`}
                    {c.peak_a && <span className="ab-dim"> / {c.peak_a}</span>}
                  </td>
                  <td>{c.specific_thrust_g_per_w ? c.specific_thrust_g_per_w.toFixed(2) : "—"}</td>
                  <td>
                    {!c.thermal
                      ? "—"
                      : c.thermal.sustainable
                        ? "indefinitely"
                        : `${c.thermal.seconds_adiabatic.toFixed(0)}–${Number.isFinite(c.thermal.seconds_cooled) ? c.thermal.seconds_cooled.toFixed(0) : "∞"} s`}
                  </td>
                  <td>
                    <span className={`ab-v ab-v-${c.feasible ? "ok" : "no"}`}>
                      {c.feasible ? "ok" : c.verdict}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ab-hint">Select any row to chart it below.</p>
        <Assumptions items={result.assumes} label="What the search assumes" />
      </section>

      {/* ─────────────── charts ─────────────── */}
      {chosen && sweep.length > 0 && (
        <section className="ab-sec">
          <h2>
            {chosen.motor} at {chosen.kv} Kv, {chosen.prop}, {cells}S
          </h2>
          <p className="ab-p">
            Three measures on one throttle axis and three separate scales, because thrust,
            current and efficiency have no common unit and drawing them against two y-axes
            would invent a relationship between them.
          </p>

          <SweepChart rows={sweep} ratedCurrent={chosen.peak_a} />

          <button type="button" className="ab-toggle" onClick={() => setShowTable(!showTable)}>
            {showTable ? "Hide" : "Show"} the numbers
          </button>
          {showTable && (
            <div className="ab-table-wrap">
              <table className="ab-table ab-table-sm">
                <thead>
                  <tr>
                    <th scope="col">Throttle</th>
                    <th scope="col">RPM</th>
                    <th scope="col">Current</th>
                    <th scope="col">Thrust</th>
                    <th scope="col">g/W</th>
                    <th scope="col">Efficiency</th>
                  </tr>
                </thead>
                <tbody>
                  {sweep
                    .filter((_, i) => i % 4 === 0)
                    .map((r) => (
                      <tr key={r.throttle}>
                        <th scope="row">{Math.round(r.throttle * 100)}%</th>
                        <td>{int(r.rpm)}</td>
                        <td>{r.current_a.toFixed(1)} A</td>
                        <td>{Math.round(r.thrust_kgf * 1000)} g</td>
                        <td>{r.specific_thrust_g_per_w.toFixed(2)}</td>
                        <td>{Math.round(r.efficiency * 100)}%</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}

          {thermal && (
            <>
              <h3 className="ab-h3">How long can it hold that?</h3>
              <p className="ab-p">
                The catalogue gives a peak current with no duration beside it, which cannot
                be acted on. {chosen.heat_w.toFixed(0)}&nbsp;W of loss into a{" "}
                {variant(chosen.motor, chosen.kv).mass_g}&nbsp;g motor is a clock, and the
                magnets reach their limit before the windings reach theirs. A melted winding
                stops the motor and announces itself; a part-demagnetised rotor just flies
                home at a quietly lower Kv.
              </p>
              <div className={`ab-verdict ${thermal.budget.sustainable ? "ab-ok" : "ab-bad"}`}>
                <span className="ab-pick-k">Thermal verdict</span>
                {thermal.budget.sustainable ? (
                  <>
                    Settles at <b>{thermal.budget.steady_state_c.toFixed(0)}&deg;C</b>, which is{" "}
                    {(thermal.budget.limit_c - thermal.budget.steady_state_c).toFixed(0)}&deg;C below
                    the magnet limit. This one can be held indefinitely.
                  </>
                ) : (
                  <>
                    Reaches the {thermal.budget.limit_c}&deg;C magnet limit in{" "}
                    <b>
                      {thermal.budget.seconds_adiabatic.toFixed(0)}&ndash;
                      {Number.isFinite(thermal.budget.seconds_cooled)
                        ? thermal.budget.seconds_cooled.toFixed(0)
                        : "∞"}{" "}
                      seconds
                    </b>
                    , depending on how well it is cooled. Whatever the datasheet's peak current
                    says, this is a burst, not a cruise.
                  </>
                )}
              </div>
              <ThermalChart
                curves={thermal.curves}
                limit_c={thermal.budget.limit_c}
                ambient_c={ambient}
              />
              <Assumptions items={thermal.budget.assumes} label="What the thermal model assumes" />
            </>
          )}
        </section>
      )}

      {/* ─────────────── honesty ─────────────── */}
      <section className="ab-sec ab-wrong">
        <h2>Where this model is wrong</h2>
        <ul className="ab-wrong-l">
          <li>
            <b>Propeller coefficients are estimates.</b> One entry on the shelf is inferred
            from Atlas's published run and marked <i>measured</i>; the rest are typical
            values for their class. They are good enough to rank candidates against each
            other and not good enough to promise an absolute thrust.
          </li>
          <li>
            <b>Resistance is held constant.</b> Copper gains about 0.4% per degree, so every
            full-throttle figure here is optimistic. The validation above measures exactly
            this error against real data and finds it worth about 3.4%.
          </li>
          <li>
            <b>The thermal model is one lump.</b> A real motor is not one temperature: the
            winding is hotter than the stator, and the magnets sit across an air gap from
            the heat. This understates the winding peak and overstates how fast the magnets
            follow it.
          </li>
          <li>
            <b>Throttle is modelled as scaled voltage.</b> A real ESC adds commutation and
            switching losses that grow with throttle, and the pack sags under load.
          </li>
          <li>
            <b>Static thrust only.</b> No forward flight, no propeller unloading, no ground
            effect.
          </li>
          <li>
            <b>Three of the nine catalogued variants can be modelled.</b> The others publish
            no constants, and the honest response to that is to leave them out rather than
            borrow a neighbour's numbers.
          </li>
        </ul>
        <p className="ab-p">
          Every one of these would be narrowed by a thrust stand, which is the obvious next
          step and the reason the data path is already there.
        </p>
      </section>

      <footer className="ab-foot">
        <p>
          Specifications read from{" "}
          <a href="https://atlasmotion.com/order">atlasmotion.com</a> on 30 November 2026.
          Not affiliated with Atlas Motion Systems.{" "}
          {MOTORS.length} motors catalogued, {MOTORS.flatMap((m) => m.variants).length} variants
          listed, 3 with published constants.
        </p>
        <p>
          <a href="https://github.com/JacobBarnett/My-portfolio/tree/main/src/atlas">
            Source, and the tests that check it
          </a>{" "}
          · <Link to="/">Jacob Barnett</Link>
        </p>
      </footer>
    </main>
  );
}
