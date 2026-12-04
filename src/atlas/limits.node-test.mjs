// The crossover: which limit binds, and where.
//
// This is the page's headline claim, so it gets the most adversarial tests
// in the suite. The ones that matter are the ones that would catch the claim
// being an artefact of the code rather than of the physics: that both
// fractions really are monotone (or bisection is meaningless), that the
// crossings agree with an independent sweep, that the gap disappears when
// the motor is cooled properly, and that a variant with no published peak
// current reports no current limit instead of a made-up one.

import test from "node:test";
import assert from "node:assert/strict";
import { limitCrossover, utilisation } from "./limits.mjs";
import { motorById, variant } from "./catalog.mjs";
import { propByLabel } from "./shelf.mjs";
import { bindingLimit, steadyStateRise } from "./thermal.mjs";
import { packVoltage } from "./motor.mjs";
import { solve } from "./bench.mjs";

const motor = motorById("2206.5");
const spec = variant("2206.5", 1550);
const prop = propByLabel("7x4");
const base = { motor, spec, prop, cells: 4, ambient_c: 25, hA: 0.25 };

test("both fractions rise monotonically, or bisection means nothing", () => {
  const { rows } = limitCrossover({ ...base, steps: 120 });
  for (let i = 1; i < rows.length; i++) {
    assert.ok(
      rows[i].current_frac >= rows[i - 1].current_frac - 1e-12,
      `current fell at throttle ${rows[i].throttle}`,
    );
    assert.ok(
      rows[i].thermal_frac >= rows[i - 1].thermal_frac - 1e-12,
      `thermal fell at throttle ${rows[i].throttle}`,
    );
  }
});

test("a fraction of 1 means exactly at the published limit", () => {
  const r = limitCrossover(base);
  const at = utilisation({ ...base, throttle: r.current_at });
  assert.ok(
    Math.abs(at.current_a - spec.peak_a) < 0.05,
    `current crossing is at ${at.current_a} A against a ${spec.peak_a} A rating`,
  );

  const hot = utilisation({ ...base, throttle: r.thermal_at });
  const headroom = bindingLimit(motor, base.ambient_c).headroom_c;
  assert.ok(
    Math.abs(hot.steady_rise_c - headroom) < 0.5,
    `thermal crossing settles at ${hot.steady_rise_c} °C of rise against ${headroom} allowed`,
  );
});

test("the crossings agree with a brute-force sweep that shares no code", () => {
  const r = limitCrossover(base);
  const headroom = bindingLimit(motor, base.ambient_c).headroom_c;
  // Walked independently, straight from solve() and the thermal primitives.
  let firstHot = null;
  let firstAmps = null;
  for (let i = 0; i <= 20000; i++) {
    const t = i / 20000;
    const p = solve({ motor: spec, prop, volts: t * packVoltage(4) });
    if (firstAmps == null && p.current_a >= spec.peak_a) firstAmps = t;
    if (firstHot == null && steadyStateRise(p.copper_w + p.iron_w, 0.25) >= headroom) firstHot = t;
    if (firstAmps != null && firstHot != null) break;
  }
  assert.ok(Math.abs(r.current_at - firstAmps) < 1e-3, `${r.current_at} vs ${firstAmps}`);
  assert.ok(Math.abs(r.thermal_at - firstHot) < 1e-3, `${r.thermal_at} vs ${firstHot}`);
});

test("heat binds before current, which is the whole claim", () => {
  const r = limitCrossover(base);
  assert.ok(r.thermal_at != null, "thermal limit is never reached");
  assert.ok(r.current_at != null, "current limit is never reached");
  assert.ok(
    r.thermal_at < r.current_at,
    `heat at ${r.thermal_at} should bind before current at ${r.current_at}`,
  );
  assert.ok(r.gap, "no gap reported despite heat binding first");
});

test("inside the gap the ammeter reads comfortable and the motor still cooks", () => {
  const { inside, gap } = limitCrossover(base);
  assert.ok(inside.spare_a > 1, `only ${inside.spare_a} A spare inside the gap`);
  assert.ok(inside.current_a < inside.peak_a, "current is over its rating inside the gap");
  assert.ok(Number.isFinite(inside.seconds_cooled), "cooled hold time is not finite inside the gap");
  assert.ok(
    inside.seconds_adiabatic < inside.seconds_cooled,
    "the no-cooling bound must be the pessimistic one",
  );
  assert.ok(inside.throttle > gap.from && inside.throttle < gap.to);
});

test("cool it well enough and the finding goes away", () => {
  // Not a fudge factor: if the gap survived any amount of cooling it would
  // be an artefact of the model rather than a thermal result.
  const cooled = limitCrossover({ ...base, hA: 4 });
  assert.equal(cooled.thermal_at, null, "still thermally limited at 4 W/K");
  assert.equal(cooled.gap, null, "a gap is reported with no thermal limit to open it");
});

test("a variant with no published peak current reports no current limit", () => {
  const unpublished = { ...spec, peak_a: null };
  const r = limitCrossover({ ...base, spec: unpublished });
  assert.equal(r.current_at, null);
  assert.equal(r.gap, null, "a gap cannot be measured against a limit that is not published");
  assert.equal(r.rows[30].current_frac, null);
  assert.match(r.assumes.join(" "), /publishes no peak current/);
});

test("every row is finite and the sweep spans the whole throttle range", () => {
  const { rows } = limitCrossover({ ...base, steps: 40 });
  assert.equal(rows.length, 41);
  assert.equal(rows[0].throttle, 0);
  assert.equal(rows[40].throttle, 1);
  for (const r of rows) {
    for (const k of ["current_a", "thrust_g", "heat_w", "steady_rise_c", "thermal_frac"]) {
      assert.ok(Number.isFinite(r[k]), `${k} is ${r[k]} at throttle ${r.throttle}`);
    }
  }
});

test("the result carries what it rests on", () => {
  const { assumes } = limitCrossover(base);
  assert.ok(assumes.length >= 3);
  for (const a of assumes) assert.ok(a.length > 10);
  assert.match(assumes.join(" "), /conductance/);
});
