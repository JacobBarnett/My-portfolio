import test from "node:test";
import assert from "node:assert/strict";
import { noLoadSpeed, operatingPoint, packVoltage } from "./motor.mjs";
import { INCH_M, KGF_N, cqFromCt, torque as propTorque, thrust as propThrust } from "./prop.mjs";
import { variant } from "./catalog.mjs";
import { DEFAULT_TOLERANCE, MAX_ITERATIONS, solve, sweepThrottle } from "./bench.mjs";

const near = (got, want, tol, what) =>
  assert.ok(Math.abs(got - want) <= tol, `${what}: expected ${want} +/- ${tol}, got ${got}`);

const PATHFINDER = variant("2206.5", 1550);

// A 5x4.5 two-blade, the propeller a 2206.5 is actually flown on. Ct is a
// plausible value for the class, not a measurement, and every test that
// depends on its absolute size says so.
const FIVE_INCH = {
  diameter_m: 5 * INCH_M,
  ct: 0.11,
  cq: cqFromCt(0.11, 0.6),
};

test("the solver lands where motor torque and propeller torque are equal", () => {
  const r = solve({ motor: PATHFINDER, prop: FIVE_INCH, volts: packVoltage(4) });
  assert.equal(r.converged, true, "should converge");

  // The defining property, checked against the two source equations rather
  // than against the solver's own bookkeeping.
  const motorSide = operatingPoint(r.rpm, r.volts_v, PATHFINDER).torque_nm;
  const propSide = propTorque(r.rpm, FIVE_INCH.diameter_m, FIVE_INCH.cq);
  near(motorSide, propSide, 1e-6, "torques balance at the solution");
  assert.ok(Math.abs(r.residual_nm) < 1e-6, "residual is reported and small");
});

test("the solution always sits between stall and the no-load speed", () => {
  // Motor torque falls linearly with speed while propeller torque climbs with
  // its square, so exactly one crossing exists in that interval and bisection
  // cannot miss it. This is why the solver needs no initial guess.
  for (const cells of [2, 3, 4, 6]) {
    const volts = packVoltage(cells);
    const r = solve({ motor: PATHFINDER, prop: FIVE_INCH, volts });
    assert.ok(r.rpm > 0, `${cells}S: turning`);
    assert.ok(r.rpm < noLoadSpeed(PATHFINDER.kv, volts), `${cells}S: loaded below no-load speed`);
    assert.ok(r.iterations <= MAX_ITERATIONS, "inside the iteration budget");
  }
});

test("a bigger propeller turns slower and draws more current", () => {
  const volts = packVoltage(4);
  const small = solve({ motor: PATHFINDER, prop: FIVE_INCH, volts });
  const big = solve({
    motor: PATHFINDER,
    prop: { ...FIVE_INCH, diameter_m: 6 * INCH_M },
    volts,
  });
  assert.ok(big.rpm < small.rpm, "more load, less speed");
  assert.ok(big.current_a > small.current_a, "more load, more current");
  assert.ok(big.thrust_n > small.thrust_n, "and more thrust for it");
});

test("more volts gives more speed and more thrust", () => {
  let last = null;
  for (const cells of [2, 3, 4, 6]) {
    const r = solve({ motor: PATHFINDER, prop: FIVE_INCH, volts: packVoltage(cells) });
    if (last) {
      assert.ok(r.rpm > last.rpm, `${cells}S spins faster than the step below`);
      assert.ok(r.thrust_n > last.thrust_n, `${cells}S pulls harder`);
    }
    last = r;
  }
});

test("thrust is the propeller's own equation at the solved speed", () => {
  const r = solve({ motor: PATHFINDER, prop: FIVE_INCH, volts: packVoltage(4) });
  near(
    r.thrust_n,
    propThrust(r.rpm, FIVE_INCH.diameter_m, FIVE_INCH.ct),
    1e-9,
    "no separate thrust path",
  );
  near(r.thrust_kgf, r.thrust_n / KGF_N, 1e-12, "kgf agrees with newtons");
  near(
    r.specific_thrust_g_per_w,
    (r.thrust_kgf * 1000) / r.electrical_w,
    1e-9,
    "grams per electrical watt",
  );
});

test("power still balances at the solved point", () => {
  // The invariant from motor.mjs has to survive the solver, or the solver is
  // reporting a point the model does not actually describe.
  const r = solve({ motor: PATHFINDER, prop: FIVE_INCH, volts: packVoltage(6) });
  near(r.electrical_w, r.shaft_w + r.copper_w + r.iron_w, 1e-9, "power balance");

  // And the shaft power has to be what it takes to turn that propeller. The
  // tolerance here is not a chosen epsilon: the solver stops on a torque
  // residual, and power is torque times angular speed, so the admissible
  // power error is that residual scaled by omega. At 17,000 RPM a 1e-9 N·m
  // agreement is a 1.8e-6 W agreement, and asserting anything tighter would
  // be asserting something the convergence criterion never promised.
  const omega = (r.rpm * Math.PI) / 30;
  near(
    r.shaft_w,
    omega * r.prop_torque_nm,
    DEFAULT_TOLERANCE * omega,
    "shaft power drives the prop, to the solver's own tolerance",
  );
});

test("it reproduces Atlas's published run from their own numbers", () => {
  // Feed the solver the 3115, the terminal voltage implied by their published
  // power and current, and the coefficients their own thrust and RPM imply.
  // It should land back on the speed they measured.
  const proxy = variant("3115", 760);
  const tested = { kv: 1100, rm_ohm: proxy.rm_ohm, i0_a: proxy.i0_a, peak_a: null };
  const ct = 0.17245;
  const r = solve({
    motor: tested,
    prop: { diameter_m: 10 * INCH_M, ct, cq: cqFromCt(ct, 0.604) },
    volts: 2300 / 105.4,
  });
  const measured = 13329;
  const error = Math.abs(r.rpm - measured) / measured;
  assert.ok(error < 0.03, `solved ${r.rpm.toFixed(0)} RPM against ${measured} measured (${(error * 100).toFixed(1)}%)`);
  near(r.thrust_kgf, 4.425, 0.25, "and lands near the measured thrust");
});

test("exceeding the published current rating is flagged, not hidden", () => {
  // A design tool that quietly returns 60 A for a 23 A motor is worse than
  // one that refuses to answer.
  const overloaded = solve({
    motor: PATHFINDER,
    prop: { ...FIVE_INCH, diameter_m: 8 * INCH_M },
    volts: packVoltage(6),
  });
  assert.ok(overloaded.current_a > PATHFINDER.peak_a, "this combination really does overdraw");
  assert.equal(overloaded.over_current, true, "and says so");
  near(
    overloaded.current_headroom,
    PATHFINDER.peak_a - overloaded.current_a,
    1e-9,
    "headroom is negative by the overdraw",
  );

  const sane = solve({ motor: PATHFINDER, prop: FIVE_INCH, volts: packVoltage(3) });
  assert.equal(sane.over_current, false, "a sensible pairing is not flagged");
  assert.ok(sane.current_headroom > 0, "and has headroom left");
});

test("a motor with no published rating reports headroom as unknown", () => {
  const unrated = { kv: 1100, rm_ohm: 0.085, i0_a: 0.99, peak_a: null };
  const r = solve({ motor: unrated, prop: FIVE_INCH, volts: packVoltage(4) });
  assert.equal(r.over_current, null, "unknown, not false");
  assert.equal(r.current_headroom, null, "and no invented headroom");
});

test("zero throttle is a standstill, not a divide by zero", () => {
  const r = solve({ motor: PATHFINDER, prop: FIVE_INCH, volts: 0 });
  near(r.rpm, 0, 1e-6, "not turning");
  near(r.thrust_n, 0, 1e-9, "no thrust");
  assert.equal(Number.isFinite(r.specific_thrust_g_per_w), true, "reported as 0, never NaN");
  near(r.specific_thrust_g_per_w, 0, 1e-12, "zero grams per watt");
});

test("a throttle sweep climbs monotonically and starts at rest", () => {
  const rows = sweepThrottle({
    motor: PATHFINDER,
    prop: FIVE_INCH,
    cells: 4,
    steps: 10,
  });
  assert.equal(rows.length, 11, "zero through full inclusive");
  near(rows[0].throttle, 0, 1e-12, "starts closed");
  near(rows[rows.length - 1].throttle, 1, 1e-12, "ends open");
  near(rows[0].rpm, 0, 1e-6, "closed is stopped");
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i].rpm > rows[i - 1].rpm, `step ${i} spins faster`);
    assert.ok(rows[i].thrust_n > rows[i - 1].thrust_n, `step ${i} pulls harder`);
  }
});

test("specific thrust falls as the motor is pushed harder", () => {
  // Grams per watt is the number a drone designer actually optimises, and it
  // always gets worse towards full throttle because copper loss grows with
  // the square of current. A model that did not show this would be wrong.
  const rows = sweepThrottle({ motor: PATHFINDER, prop: FIVE_INCH, cells: 4, steps: 8 })
    .filter((r) => r.throttle >= 0.5);
  for (let i = 1; i < rows.length; i++) {
    assert.ok(
      rows[i].specific_thrust_g_per_w < rows[i - 1].specific_thrust_g_per_w,
      `efficiency should fall from ${rows[i - 1].throttle} to ${rows[i].throttle}`,
    );
  }
});
