// An independent re-derivation of every number this project leads with.
//
// The other test files check the modules against each other, which catches a
// lot but cannot catch a mistake shared by the code and the test. This one is
// written the other way round: it imports the published catalogue and nothing
// else, re-derives each headline figure from first principles, and only then
// compares. Where the project searches for an answer, this solves for it in
// closed form, so a broken solver cannot be confirmed by an identical solver.
//
// Every constant below is retyped from Atlas's own pages rather than imported,
// so a transcription error in `catalog.mjs` shows up here as a disagreement
// instead of being quietly inherited.

import test from "node:test";
import assert from "node:assert/strict";

import { MOTORS, PUBLISHED_RUN, motorById, variant } from "./catalog.mjs";
import { propByLabel } from "./shelf.mjs";
import { operatingPoint, packVoltage, torqueConstant } from "./motor.mjs";
import { solve } from "./bench.mjs";
import { limitCrossover } from "./limits.mjs";
import { thermalBudget } from "./thermal.mjs";
import { validatePublishedRun } from "./validate.mjs";
import { AIRFRAME, buildMass, hoverThrust } from "./mission.mjs";
import { closingConductance, holdTorque, ratioCrossover } from "./joint.mjs";

const G = 9.80665;
const RHO = 1.225;
const INCH = 0.0254;
const C_SPEC = 450;

/** Published constants, retyped by hand from the catalogue. */
const P2206 = { kv: 1550, rm: 0.14, i0: 0.79, peak: 23, mass_g: 48 };
const P4112 = { kv: 450, rm: 0.1, i0: 0.64, peak: 49, mass_g: 180 };
const MAGNET_C = 150;
const AMBIENT = 25;
const HEADROOM = MAGNET_C - AMBIENT;

const near = (a, b, tol, what) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (tol ${tol})`);
const rel = (a, b, frac, what) =>
  assert.ok(Math.abs(a - b) <= Math.abs(b) * frac, `${what}: ${a} vs ${b} (${frac * 100}%)`);

test("the catalogue matches the constants retyped from Atlas's pages", () => {
  const a = variant("2206.5", 1550);
  assert.deepEqual(
    [a.kv, a.rm_ohm, a.i0_a, a.peak_a, motorById("2206.5").mass_g],
    [P2206.kv, P2206.rm, P2206.i0, P2206.peak, P2206.mass_g],
  );
  const b = variant("4112", 450);
  assert.deepEqual(
    [b.kv, b.rm_ohm, b.i0_a, b.peak_a, motorById("4112").mass_g],
    [P4112.kv, P4112.rm, P4112.i0, P4112.peak, P4112.mass_g],
  );
  for (const m of MOTORS) assert.equal(m.magnet_max_c, MAGNET_C, `${m.id} magnet limit`);
});

test("the torque constant is a unit conversion, written the other way round", () => {
  // The project uses 60/(2*pi*Kv). 30/(pi*Kv) is the same number reached by a
  // different keystroke, so a typo in one cannot match the other.
  near(torqueConstant(1550), 30 / Math.PI / 1550, 1e-18, "Kt at 1550 Kv");
  near(torqueConstant(450), 30 / Math.PI / 450, 1e-18, "Kt at 450 Kv");
  near(packVoltage(4), 4 * 3.7, 1e-12, "4S nominal");
});

test("electrical power equals shaft plus iron plus copper, exactly", () => {
  // The deepest check available without a dynamometer: if the loss split did
  // not close, every thermal number on the page would be built on sand.
  for (const rpm of [0, 4000, 12000, 20000, 23000]) {
    const op = operatingPoint(rpm, 14.8, variant("2206.5", 1550));
    near(
      op.electrical_w,
      op.shaft_w + op.iron_w + op.copper_w,
      1e-9,
      `power balance at ${rpm} RPM`,
    );
  }
});

/**
 * The motor/propeller equilibrium, solved rather than searched.
 *
 * Kt·((V − rpm/Kv)/R − i0) = Cq·ρ·(rpm/60)²·D⁵ is a quadratic in rpm. The
 * project bisects it; this uses the quadratic formula, so the two agreeing
 * means the root is real and not an artefact of the search.
 */
function equilibriumRpm(volts, spec, prop) {
  const kt = 30 / Math.PI / spec.kv;
  const a = (prop.cq * RHO * Math.pow(prop.diameter_m, 5)) / 3600;
  const b = kt / (spec.kv * spec.rm_ohm);
  const c = kt * spec.i0_a - (kt * volts) / spec.rm_ohm;
  if (volts <= 0 || c >= 0) return 0;
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

test("the bisected operating point is the root of the quadratic", () => {
  const spec = variant("2206.5", 1550);
  const prop = propByLabel("7x4");
  for (const t of [0.3, 0.5, 0.7, 0.85, 1]) {
    const volts = t * packVoltage(4);
    const got = solve({ motor: spec, prop, volts });
    rel(got.rpm, equilibriumRpm(volts, spec, prop), 1e-6, `rpm at ${t} throttle`);
  }
});

test("the shelf's measured propeller is exactly what Atlas's run implies", () => {
  // The one coefficient on the shelf that stands on a measurement, re-derived
  // from the published thrust and speed with the thrust equation inverted.
  const run = PUBLISHED_RUN;
  const d = run.propeller.diameter_in * INCH;
  const n = run.peak_rpm / 60;
  const ct = (run.peak_thrust_kgf * G) / (RHO * n * n * Math.pow(d, 4));
  rel(propByLabel("10x5x3").ct, ct, 2e-4, "10x5x3 Ct");
});

test("the figure of merit falls out of the published numbers, unfitted", () => {
  // Electrical power, less the copper and iron the model accounts for, is
  // shaft power; momentum theory gives the least power that thrust could have
  // cost. Their ratio is the figure of merit, and nothing here is tuned.
  const run = PUBLISHED_RUN;
  const proxy = variant("3115", 760);
  const d = run.propeller.diameter_in * INCH;
  const thrust_n = run.peak_thrust_kgf * G;
  const copper = run.peak_current_a * run.peak_current_a * proxy.rm_ohm;
  const iron = (run.peak_rpm / run.kv) * proxy.i0_a;
  const shaft = run.peak_electrical_w - copper - iron;
  const ideal = Math.pow(thrust_n, 1.5) / Math.sqrt((2 * RHO * Math.PI * d * d) / 4);

  const fm = ideal / shaft;
  rel(validatePublishedRun().checks.figure_of_merit.implied, fm, 1e-9, "implied FM");
  assert.ok(fm > 0.5 && fm < 0.7, `a figure of merit of ${fm} is not a real propeller`);
});

test("the two routes to terminal voltage disagree by the published residual", () => {
  const run = PUBLISHED_RUN;
  const proxy = variant("3115", 760);
  const measured = run.peak_electrical_w / run.peak_current_a;
  const predicted = run.peak_rpm / run.kv + run.peak_current_a * proxy.rm_ohm;
  const check = validatePublishedRun();
  near(check.checks.voltage.measured, measured, 1e-9, "P over I");
  near(check.checks.voltage.predicted, predicted, 1e-9, "EMF plus IR");
  // The residual the page quotes as 3.4%.
  rel(Math.abs(check.checks.voltage.error), (measured - predicted) / measured, 1e-9, "residual");
  assert.equal(Math.round(Math.abs(check.checks.voltage.error) * 1000) / 10, 3.4);

  // And the resistance that would close it, turned into a winding temperature.
  const required = (measured - run.peak_rpm / run.kv) / run.peak_current_a;
  near(check.reconciliation.required_rm_ohm, required, 1e-12, "required resistance");
  near(
    check.reconciliation.implied_winding_rise_c,
    (required / proxy.rm_ohm - 1) / 0.00393,
    1e-9,
    "implied winding rise",
  );
});

test("both throttle crossings land on the published limits", () => {
  const spec = variant("2206.5", 1550);
  const prop = propByLabel("7x4");
  const cross = limitCrossover({
    motor: motorById("2206.5"), spec, prop, cells: 4, ambient_c: AMBIENT, hA: 0.25,
  });

  // At the current crossing the current is the rating, to the last decimal.
  const atI = solve({ motor: spec, prop, volts: cross.current_at * packVoltage(4) });
  near(atI.current_a, P2206.peak, 2e-3, "current at its own crossing");

  // At the thermal crossing the steady rise is exactly the headroom.
  const atT = solve({ motor: spec, prop, volts: cross.thermal_at * packVoltage(4) });
  near((atT.copper_w + atT.iron_w) / 0.25, HEADROOM, 5e-2, "rise at the thermal crossing");

  // And the hold times in the gap, from the closed forms.
  const mid = (cross.thermal_at + cross.current_at) / 2;
  const q = solve({ motor: spec, prop, volts: mid * packVoltage(4) });
  const heat = q.copper_w + q.iron_w;
  const m = P2206.mass_g / 1000;
  rel(cross.inside.seconds_adiabatic, (HEADROOM * m * C_SPEC) / heat, 1e-3, "adiabatic");
  const tau = (m * C_SPEC) / 0.25;
  rel(
    cross.inside.seconds_cooled,
    -tau * Math.log(1 - HEADROOM / (heat / 0.25)),
    1e-3,
    "cooled",
  );
});

test("the aircraft's weight is the parts list, retyped", () => {
  const parts = [4 * 48, 4 * 6.5, 165, 32, 44, 16, 22, 340];
  const total = parts.reduce((a, b) => a + b, 0);
  assert.equal(AIRFRAME.auw_g, total);
  assert.equal(buildMass(motorById("2206.5"), 4), total);
  near(hoverThrust(AIRFRAME), (total / 1000 / 4) * G, 1e-12, "hover thrust");
});

test("both joint crossings have closed forms, and the module finds them", () => {
  const motor = motorById("4112");
  const spec = variant("4112", 450);
  const eta = 0.9;
  const hA = 0.3;
  const kt = 30 / Math.PI / P4112.kv;
  const tau_out = (12 / 4) * G * 0.2;

  near(holdTorque(), tau_out, 1e-12, "holding torque");

  const r = ratioCrossover({ motor, spec, hA });

  // Current clears when the motor current is the rating:
  //   N = torque / ((peak - i0) * Kt * eff)
  rel(r.current_at, tau_out / ((P4112.peak - P4112.i0) * kt * eta), 1e-4, "current ratio");

  // Heat clears when the steady rise is the headroom, so the current is
  //   sqrt(headroom * hA / R), and N follows from the same torque relation.
  const iThermal = Math.sqrt((HEADROOM * hA) / P4112.rm);
  rel(r.thermal_at, tau_out / ((iThermal - P4112.i0) * kt * eta), 1e-4, "thermal ratio");

  // At the ratio the amps allow, the hold time has a closed form too.
  const heat = P4112.peak * P4112.peak * P4112.rm;
  const m = P4112.mass_g / 1000;
  rel(r.naive.heat_w, heat, 1e-4, "heat at the naive ratio");
  rel(r.naive.seconds_adiabatic, (HEADROOM * m * C_SPEC) / heat, 1e-4, "adiabatic");
  const tau = (m * C_SPEC) / hA;
  rel(r.naive.seconds_cooled, -tau * Math.log(1 - HEADROOM / (heat / hA)), 1e-4, "cooled");
});

test("the conductance that shuts the gap is peak squared times R over headroom", () => {
  // The two crossings coincide when the current at the thermal limit equals
  // the rating: sqrt(headroom·hA/R) = peak. The no-load term cancels, so this
  // is exact, and the bisection has to land on it.
  const closed = (P4112.peak * P4112.peak * P4112.rm) / HEADROOM;
  rel(
    closingConductance({ motor: motorById("4112"), spec: variant("4112", 450) }),
    closed,
    1e-3,
    "closing conductance",
  );
});

test("a stalled joint turns electrical power into heat and nothing else", () => {
  // Checked through the generic thermal budget rather than the joint module,
  // so the two have to agree about what a watt of loss does.
  const op = operatingPoint(0, 2.5, variant("4112", 450));
  assert.equal(op.shaft_w, 0);
  assert.equal(op.iron_w, 0);
  near(op.electrical_w, op.copper_w, 1e-12, "all of it is copper");
  const b = thermalBudget({
    motor: motorById("4112"), heat_w: op.copper_w, ambient_c: AMBIENT, hA: 0.3,
  });
  near(b.steady_state_c, AMBIENT + op.copper_w / 0.3, 1e-9, "steady state");
});
