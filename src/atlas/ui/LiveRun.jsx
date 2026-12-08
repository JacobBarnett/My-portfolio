// Run the motor until it fails.
//
// Everything else on this page is a number in a table. This is the same
// physics with a motor attached: push the throttle, watch the bell spin up,
// watch the windings go copper to orange, watch the clock stop when the
// magnets reach the temperature Atlas publishes.
//
// None of the motion is animation. The speed is what the solver found for
// this motor and propeller at this voltage, the temperature is the thermal
// ODE stepped frame by frame, and the stop is the published 150 C magnet
// limit. Two things are scaled and both are labelled on screen: the bell is
// slowed so it reads as a motor rather than a strobe, and the clock can run
// faster than real time so a forty second failure does not cost forty
// seconds of someone's attention.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PUBLISHED_RUN, motorById, variant } from "../catalog.mjs";
import { packVoltage } from "../motor.mjs";
import { solve } from "../bench.mjs";
import { propByLabel } from "../shelf.mjs";
import { bindingLimit, stepTemperature } from "../thermal.mjs";
import { atAmbient, networkBinds, networkOf, stepNetwork } from "../network.mjs";
import { ironbowCss, ironbowGradient, thermalScale } from "../thermography.mjs";
import Motor3D, { SPIN_DIVISOR, partSpecs } from "./Motor3D.jsx";

const AMBIENT_C = 25;
const HA = 0.25;
const SPEEDS = [1, 5, 20];

/** A load that will genuinely cook a 2206.5, so the demonstration demonstrates. */
const DEFAULT = { motor: "2206.5", kv: 1550, prop: "7x4", cells: 4 };

export default function LiveRun() {
  const [throttle, setThrottle] = useState(1);
  const [speed, setSpeed] = useState(5);
  const [running, setRunning] = useState(false);
  const [state, setState] = useState({ elapsed: 0, rise: 0, failed: false });
  const [exploded, setExploded] = useState(false);
  const [picked, setPicked] = useState(null);
  const [thermal, setThermal] = useState(false);

  const entry = motorById(DEFAULT.motor);
  const spec = variant(DEFAULT.motor, DEFAULT.kv);
  const prop = propByLabel(DEFAULT.prop);
  const limit = bindingLimit(entry, AMBIENT_C);
  const pack = packVoltage(DEFAULT.cells);

  // The operating point right now. Cheap enough to solve every frame, but
  // throttle only moves on input, so it is memo-free and recomputed on render.
  const point = solve({ motor: spec, prop, volts: throttle * pack });
  const heat_w = point.copper_w + point.iron_w;

  // Two models run side by side. The lump owns every number quoted on this
  // page, because it needs nothing but published mass. The network owns the
  // picture, because the lump has only one part to colour.
  const [nodes, setNodes] = useState(() => atAmbient(AMBIENT_C));
  const net = useMemo(() => networkOf(entry, point.rpm), [entry, point.rpm]);
  const sim = useRef({ elapsed: 0, rise: 0, failed: false, nodes: atAmbient(AMBIENT_C) });
  const inputs = useRef({ heat_w, speed, running, net, copper_w: 0, iron_w: 0 });
  inputs.current = {
    heat_w, speed, running, net,
    copper_w: point.copper_w, iron_w: point.iron_w,
  };

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastPaint = 0;

    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      const dtReal = Math.min((now - last) / 1000, 0.05);
      last = now;
      const { heat_w: hw, speed: sp, running: run } = inputs.current;
      const s = sim.current;

      if (run && !s.failed) {
        const dt = dtReal * sp;
        s.elapsed += dt;
        s.rise = stepTemperature(s.rise, hw, entry.mass_g / 1000, HA, dt);
        s.nodes = stepNetwork(s.nodes, {
          net: inputs.current.net,
          copper_w: inputs.current.copper_w,
          iron_w: inputs.current.iron_w,
          ambient_c: AMBIENT_C,
          hA: HA,
          dt_s: dt,
        });
        if (s.rise >= limit.headroom_c) {
          s.rise = limit.headroom_c;
          s.failed = true;
        }
      }
      // 30 Hz is plenty for five numbers, and leaves the frame to the canvas.
      if (now - lastPaint > 33) {
        lastPaint = now;
        setState({ elapsed: s.elapsed, rise: s.rise, failed: s.failed });
        setNodes(s.nodes);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [entry.mass_g, limit.headroom_c]);

  useEffect(() => {
    if (state.failed && running) setRunning(false);
  }, [state.failed, running]);

  const reset = useCallback(() => {
    sim.current = { elapsed: 0, rise: 0, failed: false, nodes: atAmbient(AMBIENT_C) };
    setState({ elapsed: 0, rise: 0, failed: false });
    setNodes(atAmbient(AMBIENT_C));
    setRunning(false);
  }, []);

  // Taking the motor apart stops the run. A motor in pieces does not turn
  // and does not heat, and leaving the clock going behind an exploded view
  // would be the kind of quiet lie this whole page is arguing against.
  const explode = useCallback((next) => {
    setExploded(next);
    if (next) setRunning(false);
    if (!next) setPicked(null);
  }, []);

  const specs = useMemo(() => partSpecs(entry), [entry]);
  const card = picked ? specs.find((p) => p.key === picked) : null;

  const tempC = AMBIENT_C + state.rise;
  const frac = Math.max(0, Math.min(1, state.rise / limit.headroom_c));
  const scale = useMemo(() => thermalScale(entry, AMBIENT_C), [entry]);
  const temps = Object.values(nodes);
  const cam = {
    max_c: Math.max(...temps),
    min_c: Math.min(...temps),
    centre_c: nodes.stator,
    uniform: false,
    at_limit: nodes.windings >= entry.winding_max_c || nodes.magnets >= entry.magnet_max_c,
    fraction: scale.at(Math.max(...temps)),
  };
  const binds = networkBinds(nodes, entry);
  const bar = useMemo(() => ironbowGradient(), []);
  const liveRpm = running && !state.failed ? point.rpm : 0;

  return (
    <section className="ab-run" aria-label="Live motor test">
      <div className="ab-run-stage">
        <Motor3D
          motor={entry}
          rpm={liveRpm}
          heat={frac}
          thermal={thermal}
          tempC={tempC}
          nodeC={nodes}
          ambientC={AMBIENT_C}
          exploded={exploded}
          selected={picked}
          onPick={setPicked}
          onExplode={explode}
        />
        {thermal && (
          <ThermalHud
            cam={cam}
            scale={scale}
            bar={bar}
            ambient={AMBIENT_C}
            elapsed={state.elapsed}
            nodes={nodes}
            binds={binds}
          />
        )}
        <div className={`ab-run-badge ${state.failed || thermal ? "ab-hide" : ""}`}>
          Atlas Pathfinder {entry.id} &middot; {DEFAULT.kv} Kv &middot; {prop.label} &middot;{" "}
          {DEFAULT.cells}S
        </div>
        {!thermal && (
          <div className="ab-m3d-hint" aria-hidden="true">
            {exploded ? "Drag to turn · click a part" : "Click the motor to take it apart"}
          </div>
        )}
        {state.failed && (
          <div className="ab-run-dead" role="status">
            <b>Magnets at {limit.limit_c}&deg;C</b>
            <span>after {state.elapsed.toFixed(1)}s at {Math.round(throttle * 100)}% throttle</span>
          </div>
        )}
      </div>

      <div className="ab-run-panel">
        <div className="ab-run-grid">
          <Read label="Shaft speed" value={Math.round(liveRpm).toLocaleString()} unit="RPM" />
          <Read
            label="Current"
            value={point.current_a.toFixed(1)}
            unit={`A / ${spec.peak_a} rated`}
            bad={point.over_current}
          />
          <Read label="Thrust" value={Math.round(point.thrust_kgf * 1000)} unit="g" />
          <Read label="Heat into 48 g" value={heat_w.toFixed(0)} unit="W" />
        </div>

        <div className="ab-run-temp">
          <div className="ab-run-temp-top">
            <span>Winding temperature</span>
            <b className={state.failed ? "ab-hot" : ""}>{tempC.toFixed(0)}&deg;C</b>
          </div>
          <div className="ab-run-bar">
            <div
              className="ab-run-fill"
              style={{ width: `${frac * 100}%` }}
              role="progressbar"
              aria-valuenow={Math.round(tempC)}
              aria-valuemin={AMBIENT_C}
              aria-valuemax={limit.limit_c}
            />
            <span className="ab-run-limit">{limit.limit_c}&deg;C magnet limit, lumped</span>
          </div>
          <div className="ab-run-clock">
            <span>{state.elapsed.toFixed(1)}s elapsed</span>
            <span>
              {thermal
                ? `four nodes: the windings reach ${limit.winding_c}\u00B0C first`
                : `one lump: the magnets reach ${limit.limit_c}\u00B0C first`}
            </span>
          </div>
        </div>

        <div className="ab-run-controls">
          <label className="ab-run-throttle">
            <span>Throttle</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={throttle}
              onChange={(e) => setThrottle(+e.target.value)}
            />
            <output>{Math.round(throttle * 100)}%</output>
          </label>

          <div className="ab-run-buttons">
            <button
              type="button"
              className={`ab-run-go ${running ? "ab-run-stop" : ""}`}
              onClick={() => (state.failed ? reset() : setRunning(!running))}
            >
              {state.failed ? "Reset" : running ? "Stop" : "Run"}
            </button>
            <button
              type="button"
              className={`ab-run-thermal ${thermal ? "on" : ""}`}
              aria-pressed={thermal}
              onClick={() => setThermal((v) => !v)}
            >
              Thermal camera
            </button>
            <div className="ab-run-speed" role="group" aria-label="Clock speed">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={s === speed ? "on" : ""}
                  onClick={() => setSpeed(s)}
                >
                  {s}&times;
                </button>
              ))}
            </div>
          </div>
        </div>

        <p className="ab-run-note">
          The motor is generated from your dimension table. {entry.diameter_mm} mm across,{" "}
          {entry.height_mm} mm tall, a {entry.stator_diameter_mm} mm stator in a{" "}
          {entry.stator_stack_mm} mm stack, {entry.slots} slots against {entry.poles} poles, on the
          bearings you name. There&rsquo;s no model file anywhere in this project. Edit the
          catalogue entry and the geometry edits itself.
        </p>
        {thermal && (
          <p className="ab-run-note ab-run-note-warn">
            <b>Four nodes, not one.</b> The figures on the rest of this page come from a
            lumped model, which holds the whole motor at one temperature because it needs
            nothing but your published mass. It cannot say which part is hot, so this view
            is a separate four node network: windings, stator, magnets, bell, with the
            conductances between them derived from your own geometry. The air gap is the
            one that matters and it is computed, not guessed: conduction across the
            published clearance, enhanced by rotation at the Taylor number the solver's own
            RPM gives.{" "}
            <b>
              The two models disagree about which limit binds, and the disagreement is
              worth your attention.
            </b>{" "}
            The lump says the magnets reach 150&nbsp;&deg;C first. The network says the
            windings reach 180&nbsp;&deg;C first, by a wide margin, because the magnets sit
            across the air gap from the only thing making heat. That holds at every cooling
            figure I tried.{" "}
            <a href={PUBLISHED_RUN.thermal_recording} target="_blank" rel="noreferrer">
              Your own run melted a winding
            </a>
            , which is the distributed model's answer and not the lump's. Three of these
            conductances are estimates, named in the source, and the slot figure is the one
            that sets how hot the winding reads.</p>
        )}
        <p className="ab-run-note">
          The speed and the heat are the model&rsquo;s too. The bell turns at the RPM the solver
          found and the windings follow the thermal ODE. Two things are scaled to make this
          watchable and I&rsquo;d rather tell you than have you work it out: the bell is
          slowed {SPIN_DIVISOR}&times;, and the clock is running at {speed}&times; real time.
        </p>
      </div>

      <div className="ab-run-parts">
        <div className="ab-m3d-chips" role="group" aria-label="Motor assemblies">
          {specs.map((p) => (
            <button
              key={p.key}
              type="button"
              className={p.key === picked ? "on" : ""}
              aria-pressed={p.key === picked}
              onClick={() => {
                explode(true);
                setPicked((was) => (was === p.key ? null : p.key));
              }}
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            className="ab-m3d-close"
            onClick={() => explode(false)}
            disabled={!exploded}
          >
            Reassemble
          </button>
        </div>

        <div className="ab-m3d-card" aria-live="polite">
          {card ? (
            <>
              <h3>{card.label}</h3>
              <p className="ab-m3d-dims">{card.line}</p>
              <p className="ab-m3d-body">{card.body}</p>
              <p className="ab-m3d-src">{card.source}</p>
            </>
          ) : (
            <p className="ab-m3d-body">
              Nine assemblies, every dimension off your own spec page. Pick one and the motor
              comes apart around it.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function Read({ label, value, unit, bad = false }) {
  return (
    <div className="ab-read">
      <div className="ab-read-l">{label}</div>
      <div className={`ab-read-v ${bad ? "ab-hot" : ""}`}>
        {value}
        <span>{unit}</span>
      </div>
    </div>
  );
}

/**
 * The corner readout a thermal camera prints.
 *
 * Max, min and centre are all the same number here, and that is the finding
 * rather than a placeholder: a lumped model has one node. Emissivity and
 * standoff distance, which a real camera also prints, are left off, because
 * those are settings that change a measurement and nothing in this frame is
 * a measurement.
 */
function ThermalHud({ cam, scale, bar, ambient, elapsed, nodes, binds }) {
  const marks = [
    { c: scale.winding_c, label: `${scale.winding_c} winding` },
    { c: scale.magnet_c, label: `${scale.magnet_c} magnet` },
  ];
  return (
    <div className="ab-therm" aria-hidden="true">
      <div className="ab-therm-readout">
        <div className={`ab-therm-row ${cam.at_limit ? "ab-hot" : ""}`}>
          <span>Max</span>
          <b>{cam.max_c.toFixed(1)}</b>
        </div>
        <div className="ab-therm-row">
          <span>Cen</span>
          <b>{cam.centre_c.toFixed(1)}</b>
        </div>
        <div className="ab-therm-row">
          <span>Min</span>
          <b>{cam.min_c.toFixed(1)}</b>
        </div>
        <div className="ab-therm-unit">&deg;C</div>
      </div>

      <div className="ab-therm-scale">
        <span className="ab-therm-top">{Math.round(scale.max_c)}</span>
        <div className="ab-therm-bar" style={{ background: bar }}>
          {marks.map((m) => (
            <span
              key={m.c}
              className="ab-therm-mark"
              style={{ bottom: `${scale.at(m.c) * 100}%` }}
            >
              {m.label}
            </span>
          ))}
          <span
            className="ab-therm-cursor"
            style={{
              bottom: `${cam.fraction * 100}%`,
              borderColor: ironbowCss(cam.fraction),
            }}
          />
        </div>
        <span className="ab-therm-bot">{Math.round(ambient)}</span>
      </div>

      <div className="ab-therm-foot">
        <span>
          {binds.binds === "winding" ? "WINDING" : "MAGNET"} BINDS FIRST &middot; FOUR NODE
          MODEL &middot; NOT A MEASUREMENT
        </span>
        <span>{elapsed.toFixed(1)}s</span>
      </div>
      <div className="ab-therm-nodes">
        {[
          ["Windings", nodes.windings],
          ["Stator", nodes.stator],
          ["Magnets", nodes.magnets],
          ["Bell", nodes.bell],
        ].map(([label, v]) => (
          <div key={label} className="ab-therm-node">
            <i style={{ background: ironbowCss(scale.at(v)) }} />
            <span>{label}</span>
            <b>{v.toFixed(0)}</b>
          </div>
        ))}
      </div>

    </div>
  );
}
