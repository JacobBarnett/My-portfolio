// A design bench for Atlas Motion's motor catalogue.
//
// Written as a letter to the people who build these motors, which is why the
// page says "you" and "your run". It is a job application with working parts.
//
// Atlas describes Vector as a platform that translates program requirements
// into a motion system design and simulates its performance. This is a small,
// honest version of that, built on nothing but what they publish.
//
// The validation sits near the top on purpose. Anyone can ship a calculator.
// The first question an engineer should ask is whether its numbers mean
// anything, so that answer comes before the toy.

import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { MOTORS, PUBLISHED_RUN, PUBLISHED_THERMAL, motorById, variant } from "./atlas/catalog.mjs";
import { validatePublishedRun } from "./atlas/validate.mjs";
import { design } from "./atlas/designer.mjs";
import { sweepThrottle } from "./atlas/bench.mjs";
import { propByLabel } from "./atlas/shelf.mjs";
import { limitCrossover } from "./atlas/limits.mjs";
import { closingConductance, planetary, ratioCrossover, stagesFor } from "./atlas/joint.mjs";
import {
  AIRFRAME,
  airframeLayout,
  buildSheet,
  flyMission,
  hoverThrust,
  payloadCeiling,
} from "./atlas/mission.mjs";
import { adiabaticRise, riseAt, thermalBudget, timeConstant } from "./atlas/thermal.mjs";
import { KGF_N } from "./atlas/prop.mjs";
import { ironbowCss, thermalScale } from "./atlas/thermography.mjs";
import { checkAgainstRecording } from "./atlas/network.mjs";
import {
  LimitChart,
  MissionChart,
  PayloadBar,
  RatioChart,
  SERIES,
  SweepChart,
  ThermalChart,
} from "./atlas/ui/Charts.jsx";
import Airframe from "./atlas/ui/Airframe.jsx";
import Actuator from "./atlas/ui/Actuator.jsx";
import LiveRun from "./atlas/ui/LiveRun.jsx";
import MotorLineup from "./atlas/ui/MotorLineup.jsx";
import { SPIN_DIVISOR } from "./atlas/ui/Motor3D.jsx";
import "./AtlasBench.css";

const pct = (v) => `${(v * 100).toFixed(1)}%`;
const pct0 = (v) => `${Math.round(v * 100)}%`;
const int = (v) => Math.round(v).toLocaleString();

/** A test in anatomy.node-test.mjs fails if this drifts from the real count. */
const TEST_COUNT = 185;

/* How well a frame cools a motor, as the three decisions somebody actually
 * makes. The bench figure used everywhere else on this page is the first one,
 * which is the pessimistic end: a motor sitting still in a room. */
/* A motor inside a joint housing: no prop wash, no airflow of its own, and
 * some conduction into the structure it is bolted to. Worse than the bench. */
const JOINT_hA = 0.3;

const COOLING = [
  { hA: 0.25, label: "Still air", note: "The bench figure: a motor sitting still, with nothing moving over it. Pessimistic for anything that flies." },
  { hA: 0.6, label: "Prop wash", note: "Motors mounted under their own downwash, which is what a normal frame gives you for free." },
  { hA: 1.2, label: "Forced", note: "Deliberately cooled \u2014 ducted, or sitting in clean air at cruise speed." },
];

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

function Detail({ summary, children }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="ab-detail">
      <button
        type="button"
        className="ab-detail-b"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        {open ? "\u2212" : "+"} {summary}
      </button>
      {open && <div className="ab-detail-c">{children}</div>}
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

  // The same motor, propeller and pack the live run uses, so the chart and
  // the thing you just watched cook are the same operating point.
  const cross = useMemo(
    () =>
      limitCrossover({
        motor: motorById("2206.5"),
        spec: variant("2206.5", 1550),
        prop: propByLabel("7x4"),
        cells: 4,
        ambient_c: 25,
        hA: 0.25,
      }),
    [],
  );

  // How well the frame cools the motor. Three presets rather than a slider,
  // because the interesting thing is not a continuum: it is that the three
  // mounting decisions land in two different regimes.
  const [cooling, setCooling] = useState(COOLING[0].hA);
  // Thermal views, one per figure. Each paints only the parts its own model
  // computes a temperature for: the four motors in the aircraft, and the
  // motor inside the actuator. Nothing else on either drawing is entitled
  // to a temperature colour, so nothing else gets one.
  const [flightThermal, setFlightThermal] = useState(false);
  // The flight clock. The aircraft section had a chart of the mission but no
  // way to watch it happen, which is the half of it a pilot actually lives
  // through: heat carries across the phases, so the interesting thing is the
  // order they arrive in and not the peak on its own.
  const [flying, setFlying] = useState(false);
  const [flightSpeed, setFlightSpeed] = useState(5);
  const [flightT, setFlightT] = useState(0);
  const [jointThermal, setJointThermal] = useState(false);

  const flightArgs = useMemo(
    () => ({
      motor: motorById("2206.5"),
      spec: variant("2206.5", 1550),
      prop: propByLabel("7x4"),
    }),
    [],
  );

  const flight = useMemo(
    () => flyMission({ ...flightArgs, hA: cooling }),
    [flightArgs, cooling],
  );
  const ceiling = useMemo(
    () => payloadCeiling({ ...flightArgs, hA: cooling }),
    [flightArgs, cooling],
  );
  // The still-air ceiling is the baseline every other mounting is measured
  // against, so it is computed once and not re-derived from a typed-in number.
  const stillCeiling = useMemo(
    () => payloadCeiling({ ...flightArgs, hA: COOLING[0].hA }),
    [flightArgs],
  );
  const layout = useMemo(
    () => airframeLayout({ motor: flightArgs.motor, prop: flightArgs.prop }),
    [flightArgs],
  );
  const build = useMemo(() => buildSheet(flightArgs.motor, AIRFRAME.rotors), [flightArgs]);

  // The robot half of what Atlas builds. The biggest frame, because a joint
  // is a torque problem and a 450 Kv 4112 is the one with torque to give.
  const jointArgs = useMemo(
    () => ({ motor: motorById("4112"), spec: variant("4112", 450) }),
    [],
  );
  const joint = useMemo(() => ratioCrossover({ ...jointArgs, hA: JOINT_hA }), [jointArgs]);
  const gear = useMemo(() => planetary(jointArgs.motor), [jointArgs]);
  const jointCloses = useMemo(() => closingConductance(jointArgs), [jointArgs]);
  const recordingCheck = useMemo(() => checkAgainstRecording(), []);

  // The sample the flight clock is sitting on. The trace is the mission
  // model's own output, so pressing play reads the model rather than
  // animating a guess beside it.
  const flightNow = useMemo(() => {
    const trace = flight.trace;
    if (!trace?.length) return null;
    const last = trace[trace.length - 1];
    if (flightT >= last.t) return last;
    const i = Math.min(
      trace.length - 1,
      Math.max(0, Math.round((flightT / last.t) * (trace.length - 1))),
    );
    return trace[i];
  }, [flight.trace, flightT]);

  const flightPhase = useMemo(
    () => flight.phases.find((p) => p.key === flightNow?.phase) ?? null,
    [flight.phases, flightNow],
  );

  // One clock, advanced on a frame and not on an interval, so the aircraft
  // and the readouts beside it can never disagree about the time.
  useEffect(() => {
    if (!flying) return undefined;
    let raf = 0;
    let last = performance.now();
    const total = flight.seconds;
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, 0.05) * flightSpeed;
      last = now;
      setFlightT((t) => {
        const next = t + dt;
        if (next >= total) {
          setFlying(false);
          return total;
        }
        return next;
      });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [flying, flightSpeed, flight.seconds]);

  // Changing how the frame cools changes the whole flight, so the clock goes
  // back to the start rather than carrying a temperature from another run.
  useEffect(() => {
    setFlying(false);
    setFlightT(0);
  }, [cooling]);

  // The aircraft's motors are all one temperature: four identical motors on
  // a symmetric frame, so the model has one number for them and the drawing
  // shows one colour.
  const flightScale = useMemo(() => thermalScale(flightArgs.motor, 25), [flightArgs]);
  const flightShownC = flightT > 0 && flightNow ? flightNow.temp_c : flight.peak_c;
  // The discs turn at the speed the solver found for the phase being flown,
  // slowed by the same divisor the motor on this page uses, so the aircraft
  // reads as an aircraft rather than as a strobe.
  const flightSpinSeconds = useMemo(() => {
    const rpm = (flightPhase?.rpm ?? 0) / SPIN_DIVISOR;
    if (!(rpm > 0)) return 1;
    return Math.max(0.25, Math.min(3, 60 / rpm));
  }, [flightPhase]);
  const flightHeat = useMemo(
    () => (flightThermal ? ironbowCss(flightScale.at(flightShownC)) : undefined),
    [flightThermal, flightScale, flightShownC],
  );

  // The actuator is drawn at the ratio that holds indefinitely, so the
  // temperature shown is that configuration's steady state and not the
  // limit it would hit at a smaller ratio.
  const jointScale = useMemo(() => thermalScale(jointArgs.motor, 25), [jointArgs]);
  const jointRow = useMemo(
    () =>
      joint.rows.reduce((best, r) =>
        Math.abs(r.ratio - joint.thermal_at) < Math.abs(best.ratio - joint.thermal_at) ? r : best,
      ),
    [joint],
  );
  const jointHeat = useMemo(
    () => (jointThermal ? ironbowCss(jointScale.at(jointRow.steady_c)) : undefined),
    [jointThermal, jointScale, jointRow],
  );
  const peakThrottle = useMemo(
    () => Math.max(...flight.phases.filter((p) => p.flyable).map((p) => p.throttle)),
    [flight],
  );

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
        <p className="ab-eyebrow">For the engineers at Atlas Motion</p>
        <h1>
          Pathfinder Bench
          <span>
            Every motor in your catalogue, modelled from the specs you publish and checked
            against your own test run. Press Run.
          </span>
        </h1>
        <p className="ab-hello">
          I&rsquo;m Jacob Barnett, a software engineer about forty minutes up the 405 from
          you. I am not a motor engineer. I read your spec page on 30 November and this
          seemed like a better introduction than a cover letter, so I built you something
          instead. Everything below runs in this tab, and every number on it traces back to
          a figure you published.
        </p>
        <p className="ab-by">
          Jacob Barnett &middot; Yorba Linda, CA &middot;{" "}
          <a href="https://github.com/JacobBarnett/My-portfolio/tree/main/src/atlas">
            Source and {TEST_COUNT} tests
          </a>{" "}
          &middot; <Link to="/">Everything else I&rsquo;ve built</Link>
        </p>
      </header>

      <nav className="ab-nav" aria-label="Sections">
        <a href="#run">The motor</a>
        <a href="#finding">The finding</a>
        <a href="#flight">In an aircraft</a>
        <a href="#joint">In a robot</a>
        <a href="#check">Does it hold up</a>
        <a href="#range">The range</a>
        <a href="#bench">Design search</a>
        <a href="#contact">Contact</a>
      </nav>

      <div id="run">
        <LiveRun />
      </div>

      {/* ─────────────── the finding ─────────────── */}
      <section className="ab-sec" id="finding">
        <h2>The finding</h2>
        <p className="ab-p ab-big">
          Both of this motor&rsquo;s limits, each drawn as the share of itself being used.
          They don&rsquo;t arrive together: heat runs out at{" "}
          <b>{pct0(cross.thermal_at)} throttle</b>, current not until{" "}
          <b>{pct0(cross.current_at)}</b>.
        </p>

        <LimitChart
          rows={cross.rows}
          thermalAt={cross.thermal_at}
          currentAt={cross.current_at}
          gap={cross.gap}
        />

        {cross.inside && (
          <p className="ab-p">
            Everything in the shaded band reads as healthy on an ammeter and cooks anyway.
            Sit in the middle of it, at {pct0(cross.inside.throttle)} throttle, and you draw{" "}
            {cross.inside.current_a.toFixed(1)}&nbsp;A of a{" "}
            {cross.inside.peak_a}&nbsp;A rating, with{" "}
            {cross.inside.spare_a.toFixed(1)}&nbsp;A still spare, for{" "}
            {Math.round(cross.inside.thrust_g)}&nbsp;g of thrust, and something inside it
            reaches a published limit in{" "}
            {cross.inside.seconds_adiabatic.toFixed(0)} to{" "}
            {cross.inside.seconds_cooled.toFixed(0)} seconds. A peak current published with no
            duration beside it can&rsquo;t tell anybody that.
          </p>
        )}

        <p className="ab-p">
          <b>Which something, I show you twice, because the two answers disagree.</b> Held as
          one lump the motor hits the {cross.inside?.limit_c ?? 150}&nbsp;&deg;C magnet limit
          first, and every duration on this page is that model&rsquo;s, because it is the one
          your published figures support unaided. Given four nodes it is the windings that
          get there, while the magnets sit near 50&nbsp;&deg;C across the air gap from the
          heat.{" "}
          <a href={PUBLISHED_RUN.source}>Your own run</a> melted a winding, which is the four
          node answer. The motor at the top of this page will show you that gradient if you
          press Thermal camera, and the crossover above is unchanged either way: the throttle
          where heat runs out and the throttle where current runs out are still{" "}
          {pct0(cross.thermal_at)} and {pct0(cross.current_at)}.
        </p>

        <Assumptions items={cross.assumes} label="What this crossover rests on" />
      </section>

      {/* ─────────────── the flight ─────────────── */}
      <section className="ab-sec" id="flight">
        <h2>The same motor, in an aircraft</h2>
        <p className="ab-p ab-big">
          A limit in percent is hard to act on, so here&rsquo;s the same motor doing a job.
          Four of them under a 7-inch long-range quad, flying a{" "}
          {Math.round(flight.seconds)}-second sortie. Nothing new gets assumed: the frame is
          only as wide as the propellers force it to be, and the flight is the chart above
          integrated over time.
        </p>

        <div className="ab-fly">
          <button
            type="button"
            className={`ab-run-go ${flying ? "ab-run-stop" : ""}`}
            onClick={() => {
              if (flightT >= flight.seconds) {
                setFlightT(0);
                setFlying(true);
              } else {
                setFlying((v) => !v);
              }
            }}
          >
            {flightT >= flight.seconds ? "Run again" : flying ? "Pause" : "Run"}
          </button>
          <div className="ab-run-speed" role="group" aria-label="Clock speed">
            {[1, 5, 20].map((x) => (
              <button
                key={x}
                type="button"
                className={x === flightSpeed ? "on" : ""}
                onClick={() => setFlightSpeed(x)}
              >
                {x}&times;
              </button>
            ))}
          </div>
          <button
            type="button"
            className="ab-fly-reset"
            onClick={() => {
              setFlying(false);
              setFlightT(0);
            }}
            disabled={flightT === 0}
          >
            Reset
          </button>

          <div className="ab-fly-read">
            <span className="ab-fly-phase">
              {flightT > 0 && flightPhase ? flightPhase.label : "Peak across the flight"}
            </span>
            <span>{Math.round(flightT)}s of {flight.seconds}s</span>
            <span>
              <b className={flightShownC >= flight.limit_c ? "ab-hot" : ""}>
                {Math.round(flightShownC)}&nbsp;&deg;C
              </b>{" "}
              of {flight.limit_c}
            </span>
            <span>
              {(flightT > 0 && flightNow ? flightNow.current_a : flight.peak_current_a).toFixed(1)}
              &nbsp;A
            </span>
          </div>
        </div>

        <div className="ab-fly-track" aria-hidden="true">
          {flight.phases.map((ph) => (
            <span
              key={ph.key}
              className={`ab-fly-seg ${flightPhase?.key === ph.key && flightT > 0 ? "on" : ""}`}
              style={{ flexGrow: ph.seconds }}
            >
              {ph.short}
            </span>
          ))}
          <i className="ab-fly-head" style={{ left: `${(flightT / flight.seconds) * 100}%` }} />
        </div>

        <div className="ab-therm-bar-row">
          <button
            type="button"
            className={`ab-run-thermal ${flightThermal ? "on" : ""}`}
            aria-pressed={flightThermal}
            onClick={() => setFlightThermal((v) => !v)}
          >
            Thermal camera
          </button>
          {flightThermal && (
            <span className="ab-therm-caption">
              All four motors at {Math.round(flightShownC)}&nbsp;&deg;C
              {flightT > 0 ? ", right now in the flight" : ", their peak across the flight"}, of a{" "}
              {flight.limit_c}&nbsp;&deg;C limit. One colour because four
              identical motors on a symmetric frame are one number to this model. The frame,
              the arms and the propellers stay in neutral ink: nothing here computes a
              temperature for them, so nothing here may colour them.
            </span>
          )}
        </div>

        <Airframe
          heatColor={flightHeat}
          spinning={flying}
          spinSeconds={flightSpinSeconds}
          layout={layout}
          hoverG={(hoverThrust(AIRFRAME) / KGF_N) * 1000}
          motorName="Pathfinder 2206.5"
          propLabel={flightArgs.prop.label}
          build={build}
          auwG={AIRFRAME.auw_g}
        />

        <p className="ab-p">
          Then fly it. Heat carries across the phases, so each one starts wherever the last
          one left off. That&rsquo;s the part a spec sheet can&rsquo;t do for anybody: a climb
          that&rsquo;s comfortable from cold is a different request after two minutes of cruise.
          The lower panel is the half worth watching, because it&rsquo;s the only one a pilot
          can actually see.
        </p>

        <div className="ab-cool" role="group" aria-label="How well the frame cools the motors">
          {COOLING.map((c) => (
            <button
              key={c.hA}
              type="button"
              className={cooling === c.hA ? "on" : ""}
              onClick={() => setCooling(c.hA)}
              aria-pressed={cooling === c.hA}
            >
              {c.label}
              <span>{c.hA} W/K</span>
            </button>
          ))}
          <p className="ab-cool-note">{COOLING.find((c) => c.hA === cooling).note}</p>
        </div>

        <MissionChart flight={flight} />

        <p className="ab-p">
          As built, this aircraft never troubles the motor. It peaks at{" "}
          {Math.round(flight.peak_c)}&nbsp;&deg;C of a {flight.limit_c}&nbsp;&deg;C limit and
          pulls {flight.peak_current_a.toFixed(1)}&nbsp;A of{" "}
          {flight.peak_a}&nbsp;A, because the hardest phase in the whole flight only asks{" "}
          {pct0(peakThrottle)} throttle. That&rsquo;s a comfortable result, and it&rsquo;s the
          wrong question. The useful one is how much more it could carry.
        </p>

        <PayloadBar ceiling={ceiling} />

        {ceiling.binds === "heat" ? (
          <p className="ab-p">
            Heat takes the payload away first. This aircraft stops at{" "}
            <b>{Math.round(ceiling.thermal_g)}&nbsp;g</b> all-up,{" "}
            {Math.round(ceiling.thrust_g - ceiling.thermal_g)}&nbsp;g short of where it runs out
            of thrust, and at that weight the motors are still{" "}
            {ceiling.spare_a.toFixed(1)}&nbsp;A inside their rating. The same gap as the chart
            above, now in the unit somebody buys.
          </p>
        ) : (
          <p className="ab-p">
            Cool the same motors properly and the heat ceiling moves past the thrust ceiling.
            The aircraft now stops at <b>{Math.round(ceiling.thrust_g)}&nbsp;g</b> because
            it&rsquo;s out of thrust, not because anything is too hot, and{" "}
            {Math.round(ceiling.payload_g - stillCeiling.payload_g)}&nbsp;g of the payload it
            gained came from the mounting alone.
          </p>
        )}

        <p className="ab-p">
          That&rsquo;s the part I&rsquo;d want to hand a customer. Which limit binds isn&rsquo;t
          a property of your motor. It&rsquo;s a property of the frame somebody bolts it to, and
          the only thing that tells them which regime they&rsquo;re in is a model like this one.
        </p>

        <Assumptions items={flight.assumes} label="What this flight rests on" />
      </section>

      {/* ──────────────── the joint ──────────────── */}
      <section className="ab-sec" id="joint">
        <h2>And the same motor holding still</h2>
        <p className="ab-p ab-big">
          You build for drones and robots, so here&rsquo;s the robot half. A joint spends
          most of its life at <b>zero speed under load</b>, and that&rsquo;s the one place a
          brushless motor is at its worst, for a reason that falls straight out of the same
          three constants.
        </p>

        <Detail summary="Why standing still is the hard case">
          <p className="ab-p">
            No speed means no back EMF, so nothing opposes the supply but winding resistance
            and the current is whatever the torque asks for. No speed also means no
            mechanical output, because power is torque times speed. Every watt that goes in
            is heat &mdash; not most of it, all of it. A propeller never does this to a
            motor: it lets the thing spin up before the windings notice, then cools it with
            its own wash. A joint offers neither.
          </p>
        </Detail>

        <div className="ab-therm-bar-row">
          <button
            type="button"
            className={`ab-run-thermal ${jointThermal ? "on" : ""}`}
            aria-pressed={jointThermal}
            onClick={() => setJointThermal((v) => !v)}
          >
            Thermal camera
          </button>
          {jointThermal && (
            <span className="ab-therm-caption">
              The motor settling at {Math.round(jointRow.steady_c)}&nbsp;&deg;C, which is
              where this gear ratio puts it for as long as you care to hold the leg. Geared
              lower it reaches the {jointRow.limit_c}&nbsp;&deg;C limit instead. The gearbox,
              the housing and the output carry no colour because{" "}
              <code>joint.mjs</code> models the motor and nothing else.
            </span>
          )}
        </div>

        <Actuator
          heatColor={jointHeat}
          motor={jointArgs.motor}
          gear={gear}
          ratio={joint.thermal_at}
          stages={stagesFor(joint.thermal_at, gear.stage_max)}
        />

        <p className="ab-p">
          Hold a quadruped&rsquo;s knee with it &mdash; {joint.torque_nm.toFixed(1)}&nbsp;N&middot;m
          at the output, which is a 12&nbsp;kg robot&rsquo;s share on a 200&nbsp;mm link &mdash;
          and the gear ratio decides everything. Torque at the output goes as the ratio, so
          the current falls as 1/N and <b>the heat falls as 1/N&sup2;</b>. That square is the
          whole design.
        </p>

        <RatioChart
          rows={joint.rows}
          currentAt={joint.current_at}
          thermalAt={joint.thermal_at}
          gap={joint.gap}
        />

        <p className="ab-p">
          Size the gearbox off the current rating and you land at{" "}
          <b>{joint.current_at.toFixed(1)}:1</b>, where the ammeter reads{" "}
          {joint.naive.current_a.toFixed(1)}&nbsp;A against a {jointArgs.spec.peak_a}&nbsp;A
          rating. Dead on spec, nothing over any published number. That joint makes{" "}
          {Math.round(joint.naive.heat_w)}&nbsp;W of heat with nowhere to put it, heads for{" "}
          {Math.round(joint.naive.steady_c)}&nbsp;&deg;C, and reaches the{" "}
          {joint.naive.limit_c}&nbsp;&deg;C magnet limit in{" "}
          <b>{Math.round(joint.naive.seconds_cooled)} seconds</b>. A robot standing still,
          inside its rating, losing its magnets before it has done anything.
        </p>

        <p className="ab-p">
          It needs <b>{joint.thermal_at.toFixed(1)}:1</b> to hold that stance indefinitely,
          which is {(joint.thermal_at / joint.current_at).toFixed(1)}&times; the gearbox the
          amps asked for. And that ratio is buildable: the sun gear has to be bored for the
          4112&rsquo;s {gear.shaft_mm}&nbsp;mm shaft and the ring has to fit inside the
          frame, which caps one planetary stage at {gear.stage_max.toFixed(1)}:1, so this is
          a two-stage actuator either way.
        </p>

        <p className="ab-p">
          Cool it better and the gap shrinks, but it doesn&rsquo;t close until{" "}
          {jointCloses.toFixed(1)}&nbsp;W/K &mdash;{" "}
          {(jointCloses / JOINT_hA).toFixed(1)}&times; the conductance this section assumes
          for a motor sealed inside a joint. On an aircraft the same finding dies under prop
          wash. A joint has no wash to go and find.
        </p>

        <Assumptions items={joint.assumes} label="What this joint rests on" />
      </section>

      {/* ─────────────── validation ─────────────── */}
      <section className="ab-sec" id="check">
        <h2>Does any of that hold up?</h2>
        <p className="ab-p">
          Checked against the one run you&rsquo;ve published: the 3115 at 1100&nbsp;Kv on a
          10&times;5&times;3, in <a href={PUBLISHED_RUN.source}>Atlas Testing</a>.
          {" "}{PUBLISHED_RUN.peak_current_a}&nbsp;A,{" "}
          {(PUBLISHED_RUN.peak_electrical_w / 1000).toFixed(2)}&nbsp;kW,{" "}
          {PUBLISHED_RUN.peak_thrust_kgf}&nbsp;kgf, {int(PUBLISHED_RUN.peak_rpm)}&nbsp;RPM. I built
          the model from the catalogue first, then pointed it at that run. Nothing in it is
          fitted to those four numbers.
        </p>

        <div className="ab-stats">
          <Stat
            value={pct(Math.abs(check.checks.voltage.error))}
            label="Terminal voltage, two ways"
            detail={`Back EMF plus the winding drop says ${check.checks.voltage.predicted.toFixed(2)} V. Your own power divided by your own current says ${check.checks.voltage.measured.toFixed(2)} V. The two routes don't share a single term.`}
          />
          <Stat
            value={check.checks.figure_of_merit.implied.toFixed(3)}
            label="Implied propeller figure of merit"
            detail="I didn't assume this, I solved for the value your run implies. Real propellers live between 0.5 and 0.7. Nothing was tuned to land it there."
          />
          <Stat
            value={check.reconciliation.implied_winding_rise_c.toFixed(0)}
            unit="°C"
            label="Where the residual goes"
            detail={`Closing the gap needs ${(check.reconciliation.required_rm_ohm * 1000).toFixed(0)} mΩ where the catalogue says ${(check.reconciliation.catalogued_rm_ohm * 1000).toFixed(0)}. Copper gains 0.4% per °C. You ran that motor until the insulation let go, so ${check.reconciliation.implied_winding_rise_c.toFixed(0)} °C of extra winding isn't a stretch.`}
            tone="ab-stat-key"
          />
        </div>

        <Detail summary="Why the third tile is the interesting one">
          <p className="ab-p">
            My model holds winding resistance fixed, which is wrong, and 3.4% is roughly how
            wrong. The error isn't scattered either. It lands at the one operating point hot
            enough to expose it, which is the same divergence at the edges of the power band
            you wrote about in that article. Seeing your own caveat fall out of my
            arithmetic is why I trust the rest of it.
          </p>
        </Detail>

        <h3 className="ab-h3">Check four: your infrared recording, where the model loses</h3>
        <p className="ab-p">
          You published a thermal video with that article, and it is the only measurement
          anywhere of the thing this page spends its time predicting. Read off the camera
          overlay, the scene sits at {PUBLISHED_THERMAL.idle_max_c}&nbsp;&deg;C for thirty
          seconds, then climbs 39, 57, 87, 151 and peaks at{" "}
          <b>{PUBLISHED_THERMAL.peak_max_c}&nbsp;&deg;C</b> about twenty one seconds into the
          run, which is inside the window you say full command was held. Ambient is{" "}
          {PUBLISHED_THERMAL.ambient_c}&nbsp;&deg;C throughout.
        </p>
        <p className="ab-p">
          My four node model, pointed at that run with nothing tuned to it, predicts a peak
          winding of about <b>{Math.round(recordingCheck.predicted_peak_c)}&nbsp;&deg;C</b>.
          That is roughly {recordingCheck.ratio.toFixed(1)} times the hottest pixel you
          recorded, and I would rather show you that than bury it.
        </p>
        <p className="ab-p">
          Two things stop it being a straight refutation, and one of them is a genuine
          problem. A camera reads surfaces, so the winding really was hotter than{" "}
          {PUBLISHED_THERMAL.peak_max_c}&nbsp;&deg;C, and the insulation melting puts it past
          180. The current profile I feed it is also a staircase inferred from one sentence
          of your article rather than a log. But the gap is too large for that alone, and
          raising the one conductance that could explain it does not close it either: weld
          the winding thermally to the stator and the peak still lands near 230. So the slot
          conductance I assumed is too low, your measurement is what says so, and that
          figure is the first thing I would want a thermocouple on.
        </p>
        <p className="ab-p ab-dim">
          Figures read off the overlay of{" "}
          <a href={PUBLISHED_THERMAL.source} target="_blank" rel="noreferrer">
            your recording
          </a>
          , {PUBLISHED_THERMAL.recorded}, emissivity {PUBLISHED_THERMAL.emissivity} at{" "}
          {PUBLISHED_THERMAL.distance_m}&nbsp;m.
        </p>

        <Assumptions items={check.caveats.concat(check.checks.voltage.assumes)} />
      </section>

      {/* ─────────────── the range ─────────────── */}
      <section className="ab-sec" id="range">
        <h2>The whole range, at true scale</h2>
        <p className="ab-p">
          Same function, three rows of your dimension table. The 4112 is drawn 1.6&times;
          the diameter of the 2206.5 because that&rsquo;s the ratio you publish, and they
          share one camera so the comparison can&rsquo;t cheat. Each one turns at the no-load
          speed its own Kv gives on the middle of its own rated pack.
        </p>
        <MotorLineup />
      </section>

      {/* ─────────────── the bench ─────────────── */}
      <section className="ab-sec" id="bench">
        <h2>Requirements in, a motion system out</h2>
        <p className="ab-p">
          A small version of Vector&rsquo;s front half: every catalogued motor against every
          propeller it could sensibly turn, ranked by grams of thrust per electrical watt.
          Failed designs stay in the table with the limit that stopped them, because that&rsquo;s
          the part someone can act on.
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
            Three measures, one throttle axis, three separate scales. They share no unit, and
            stacking them on two y-axes would imply a relationship that isn&rsquo;t there.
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
                The number I think is missing from the catalogue.{" "}
                {chosen.heat_w.toFixed(0)}&nbsp;W of loss into{" "}
                {variant(chosen.motor, chosen.kv).mass_g}&nbsp;g of motor is a clock, and it
                starts the moment the throttle goes up.
              </p>
              <Detail summary="Which part fails first, and why I show you two answers">
                <p className="ab-p">
                  Held as one lump, the motor reaches the 150&nbsp;&deg;C magnet limit before
                  the 180&nbsp;&deg;C winding limit, and every duration on this page is that
                  model&rsquo;s. It is the conservative one and the only one your published
                  figures support on their own, because it needs nothing but a mass and a
                  specific heat.
                </p>
                <p className="ab-p">
                  It is also the one model that cannot answer the question. A single mass has
                  one temperature, so it decides which part fails by comparing two limits
                  against the same number. Give the motor four nodes instead, with the
                  conductances derived from your own geometry, and the answer changes: the
                  windings run far hotter than everything else, because the magnets sit
                  across the air gap from the only thing making heat, and an air gap a
                  quarter of a millimetre wide is a good insulator. The windings reach 180
                  while the magnets are still near 50. That held at every cooling figure I
                  tried.
                </p>
                <p className="ab-p">
                  <b>Your own test agrees with the four node model.</b> You ran a 3115 until
                  the winding insulation melted, not until the rotor demagnetised. The
                  thermal camera on the motor at the top of this page is that model, so you
                  can see the gradient it predicts.
                </p>
                <p className="ab-p">
                  Which leaves the honest summary: the time is the lump&rsquo;s, because that
                  is what your data supports, and the part is the network&rsquo;s, because
                  that is what your failure shows. Closing the gap between them needs a
                  thermocouple in a slot, which is a morning&rsquo;s work on a bench you
                  already own.
                </p>
              </Detail>
              <div className={`ab-verdict ${thermal.budget.sustainable ? "ab-ok" : "ab-bad"}`}>
                <span className="ab-pick-k">Thermal verdict</span>
                {thermal.budget.sustainable ? (
                  <>
                    Settles at <b>{thermal.budget.steady_state_c.toFixed(0)}&deg;C</b>, which is{" "}
                    {(thermal.budget.limit_c - thermal.budget.steady_state_c).toFixed(0)}&deg;C below
                    the magnet limit the lump binds on. This one can be held indefinitely.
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
                    , depending on how well it's cooled. Whatever the datasheet's peak current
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

      {/* ─────────────── the ask ─────────────── */}
      <section className="ab-sec ab-why" id="contact">
        <h2>Who built this</h2>
        <p className="ab-p">
          I&rsquo;m Jacob Barnett. Thank you for scrolling this far. I know roughly what a
          cold application is worth in attention, so I will use the rest of it on the part
          that isn&rsquo;t visible from the charts.
        </p>
        <p className="ab-p">
          What this page does is on the surface: it models the motors you publish constants
          for, solves where each one meets a propeller, and answers the question the
          datasheet leaves open, which is which limit arrives first and how long you have
          before it does.
        </p>
        <p className="ab-p">
          What it does underneath is the part I&rsquo;d rather be judged on, because that
          part is the same whatever the subject is.
        </p>
        <p className="ab-p">
          <b>Nothing here is fitted to your data.</b> The model is built from your catalogue
          alone and only then pointed at your test run. That ordering is the whole thing: a
          model tuned until it agrees with a measurement has not been checked by it. The
          3.4% is a result rather than a target, and the figure of merit is derived out of
          your numbers instead of assumed into them.
        </p>
        <p className="ab-p">
          <b>There are no model files.</b> The motor you just took apart is generated from
          your dimension table, so changing a number in the catalogue changes the drawing.
          The airframe and the actuator are drawn the same way, from the same source.
        </p>
        <p className="ab-p">
          <b>Every figure carries its assumptions,</b> and a test fails if any of them is
          empty. Where you publish a Kv and no constants, the entry stays null and the
          design search skips it rather than borrowing the next variant&rsquo;s numbers. The
          section admitting where this model is wrong is there because a model whose error
          you cannot see is not one you can build on. And the thermal view is flat on
          purpose: a gradient would have looked better and I would have had to invent it.
        </p>
        <p className="ab-p">
          The rest of what I do is next door to this. I&rsquo;m under contract on a
          production Rails app, and on my own time I build simulation: a physics engine in
          Rust that runs in a browser tab, a fleet of self-driving cars crossing Los
          Angeles, a car configurator that builds each model out of its dimension table
          instead of loading a mesh. That last trick is the one I pointed at your motor.
        </p>
        <p className="ab-p">
          As for why you specifically: you build the part of autonomy that has to physically
          exist and survive its own heat. Software sitting in front of that has to be
          correct in a way most software never has to be. A figure that is quietly 20%
          optimistic here does not throw an exception. It demagnetises a rotor, the aircraft
          lands fine, and nobody ever finds out. That failure, the one that doesn&rsquo;t
          announce itself, is the most interesting problem I know of in software, and it is
          why this page is built around a limit instead of around a feature.
        </p>
        <p className="ab-p">
          So: I&rsquo;d like to come talk, and I&rsquo;d like you to tell me where the model
          is wrong. There are {TEST_COUNT} tests behind it and they&rsquo;re the first thing
          I&rsquo;d look at in someone else&rsquo;s work.
        </p>
        <p className="ab-sign">Jacob Barnett</p>
        <p className="ab-p ab-cta">
          <a href="mailto:jakebarnett2000@gmail.com">jakebarnett2000@gmail.com</a>
          <span className="ab-dim"> &middot; </span>
          <a href="https://www.jacobbarnett.dev">jacobbarnett.dev</a>
        </p>
      </section>

      <footer className="ab-foot">
        <p>
          Specifications read off{" "}
          <a href="https://atlasmotion.com/order">atlasmotion.com</a> on 30 November 2026:{" "}
          {MOTORS.length} motors, {MOTORS.flatMap((m) => m.variants).length} variants listed,
          3 of them with the constants needed to model anything. Written by me, on my own
          time, with no involvement from Atlas Motion Systems.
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
