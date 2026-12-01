import test from "node:test";
import assert from "node:assert/strict";
import {
  CQ_DENOMINATOR,
  INCH_M,
  KGF_N,
  RHO_SEA_LEVEL,
  cqFromCt,
  ctFromThrust,
  discArea,
  figureOfMerit,
  idealPower,
  propeller,
  revPerSec,
  shaftPower,
  thrust,
  torque,
} from "./prop.mjs";

const near = (got, want, tol, what) =>
  assert.ok(Math.abs(got - want) <= tol, `${what}: expected ${want} +/- ${tol}, got ${got}`);

const TEN_INCH = 10 * INCH_M;

test("thrust and torque both go as the square of speed", () => {
  const a = thrust(5000, TEN_INCH, 0.12);
  const b = thrust(10000, TEN_INCH, 0.12);
  near(b / a, 4, 1e-9, "double the speed, four times the thrust");

  const qa = torque(5000, TEN_INCH, 0.01);
  const qb = torque(10000, TEN_INCH, 0.01);
  near(qb / qa, 4, 1e-9, "same for torque");
});

test("thrust goes as the fourth power of diameter, torque as the fifth", () => {
  const t1 = thrust(8000, 0.2, 0.12);
  const t2 = thrust(8000, 0.4, 0.12);
  near(t2 / t1, 16, 1e-9, "2^4");

  const q1 = torque(8000, 0.2, 0.01);
  const q2 = torque(8000, 0.4, 0.01);
  near(q2 / q1, 32, 1e-9, "2^5");
});

test("ctFromThrust inverts thrust exactly", () => {
  for (const [rpm, ct] of [[4000, 0.08], [9000, 0.12], [15000, 0.17]]) {
    const t = thrust(rpm, TEN_INCH, ct);
    near(ctFromThrust(t, rpm, TEN_INCH), ct, 1e-12, `round trip at ${rpm}`);
  }
  assert.throws(() => ctFromThrust(10, 0, TEN_INCH), /rpm must be positive/);
});

test("no propeller can beat momentum theory", () => {
  // The ideal-power floor is the sharpest check available on measured data:
  // a figure of merit above 1 means the measurement is wrong, not that the
  // propeller is extraordinary.
  const thrust_n = 40;
  const ideal = idealPower(thrust_n, TEN_INCH);
  assert.ok(ideal > 0, "a positive thrust costs positive power");
  near(figureOfMerit(thrust_n, ideal, TEN_INCH), 1, 1e-12, "FM is 1 at the floor");
  assert.ok(figureOfMerit(thrust_n, ideal * 2, TEN_INCH) < 1, "real propellers fall short of it");
  assert.equal(idealPower(0, TEN_INCH), 0, "no thrust, no induced power");
  assert.equal(figureOfMerit(10, 0, TEN_INCH), 0, "no power is reported, not divided by");
});

test("ideal power follows thrust to the three-halves", () => {
  const a = idealPower(10, TEN_INCH);
  const b = idealPower(40, TEN_INCH);
  near(b / a, Math.pow(4, 1.5), 1e-9, "four times the thrust costs eight times the power");
});

test("a bigger disc is cheaper for the same thrust", () => {
  // Why heavy-lift aircraft have big slow rotors, and a result the model has
  // to reproduce or it is not describing a propeller.
  assert.ok(
    idealPower(40, 0.5) < idealPower(40, 0.25),
    "doubling the diameter should roughly halve the induced power",
  );
  near(idealPower(40, 0.5) / idealPower(40, 0.25), 0.5, 1e-9, "exactly halves it");
});

test("cqFromCt uses the momentum-theory constant and rejects a bad FM", () => {
  near(CQ_DENOMINATOR, 7.8748, 1e-4, "2*pi*sqrt(pi/2)");
  const cq = cqFromCt(0.1725, 0.6);
  near(cq, Math.pow(0.1725, 1.5) / (CQ_DENOMINATOR * 0.6), 1e-15, "formula");
  // Sanity: a 10x5x3 at a realistic FM should land near 0.015, not 0.15.
  assert.ok(cq > 0.005 && cq < 0.03, `cq out of the plausible band: ${cq}`);
  assert.throws(() => cqFromCt(0.1, 0), /fm must be in/);
  assert.throws(() => cqFromCt(0.1, 1.4), /fm must be in/);
});

test("shaftPower agrees with torque times angular speed", () => {
  const rpm = 12000;
  const q = 0.5;
  near(shaftPower(rpm, q), q * ((rpm * Math.PI) / 30), 1e-9, "P = Q * omega");
});

test("plain conversions", () => {
  near(revPerSec(600), 10, 1e-12, "600 RPM is 10 rev/s");
  near(discArea(1), Math.PI / 4, 1e-12, "unit diameter disc");
  near(KGF_N, 9.80665, 1e-9, "one kgf in newtons");
  near(INCH_M, 0.0254, 1e-12, "one inch in metres");
  near(RHO_SEA_LEVEL, 1.225, 1e-12, "ISA sea level density");
});

test("a propeller describes itself without inventing coefficients", () => {
  const p = propeller({ diameter_in: 10, pitch_in: 5, blades: 3 });
  assert.equal(p.label, "10x5x3");
  near(p.diameter_m, 0.254, 1e-12, "ten inches");
  assert.equal(p.ct, undefined, "no coefficient is implied by a printed size");

  const two = propeller({ diameter_in: 5, pitch_in: 4.5, blades: 2 });
  assert.equal(two.label, "5x4.5", "two blades are the unmarked default");
});
