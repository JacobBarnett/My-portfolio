// Holding still: the robot-joint case, and the gear ratio it really needs.
//
// The claim here is sharper than the one the flight makes, so it gets harder
// tests. The ones that matter are the ones that would catch it being an
// artefact: that a standstill really does turn every watt into heat, that
// the torque scaling is the exact law and not approximately it, that the two
// crossings agree with a sweep sharing none of the bisection, and that the
// gap survives cooling the joint far better than anyone would.

import test from "node:test";
import assert from "node:assert/strict";
import {
  GEAR_EFFICIENCY,
  LEG,
  closingConductance,
  holdTorque,
  holdingPoint,
  planetary,
  ratioCrossover,
  stagesFor,
} from "./joint.mjs";
import { motorById, variant } from "./catalog.mjs";
import { torqueConstant } from "./motor.mjs";
import { bindingLimit, steadyStateRise } from "./thermal.mjs";
import { KGF_N } from "./prop.mjs";

const motor = motorById("4112");
const spec = variant("4112", 450);
/** A joint housing, with no prop wash and no airflow of its own. */
const JOINT = 0.3;
const base = { motor, spec, hA: JOINT };

test("holding still turns every watt into heat, with none left over", () => {
  // The whole reason a joint is the hard case. If any of this leaked into
  // mechanical output the thermal result would be too pessimistic.
  const p = holdingPoint({ ...base, torque_nm: holdTorque(), ratio: 9 });
  assert.equal(p.shaft_w, 0, "a stalled motor cannot be doing work");
  assert.ok(
    Math.abs(p.electrical_w - p.heat_w) < 1e-12,
    `${p.electrical_w} W in and only ${p.heat_w} W of heat out`,
  );
  // And the supply barely has to push: it is current, not voltage, that a
  // held joint asks for.
  assert.ok(p.volts_v < 4, `a standstill should need volts, not tens of them: ${p.volts_v}`);
  assert.ok(Math.abs(p.volts_v - p.current_a * spec.rm_ohm) < 1e-12);
});

test("the torque the motor is asked for is exactly inverse in the ratio", () => {
  // current = torque/(N · eff · Kt) + i0, so (current - i0) · N is a
  // constant. Approximately inverse would mean the model had a term in it
  // that does not belong.
  const torque_nm = holdTorque();
  const expected = torque_nm / (GEAR_EFFICIENCY * torqueConstant(spec.kv));
  for (const ratio of [1, 2.5, 7, 16, 48]) {
    const p = holdingPoint({ ...base, torque_nm, ratio });
    assert.ok(
      Math.abs((p.current_a - spec.i0_a) * ratio - expected) < 1e-9,
      `at ${ratio}:1 the law gives ${(p.current_a - spec.i0_a) * ratio} against ${expected}`,
    );
  }
});

test("heat needs a far bigger gearbox than current does", () => {
  const r = ratioCrossover(base);
  assert.ok(r.current_at != null && r.thermal_at != null);
  assert.ok(
    r.thermal_at > r.current_at,
    `heat clears at ${r.thermal_at}:1 and current at ${r.current_at}:1`,
  );
  assert.ok(
    r.thermal_at / r.current_at > 2,
    `only ${(r.thermal_at / r.current_at).toFixed(2)}x between the two ratios`,
  );
  assert.ok(r.gap);
});

test("a ratio picked off the current rating is exactly on spec and still cooks", () => {
  // The sharpest version of this project's whole point: nothing is over any
  // published limit, the ammeter reads the rating and not a milliamp more,
  // and the magnets are gone inside a minute.
  const { naive, current_at } = ratioCrossover(base);
  assert.ok(Math.abs(naive.current_a - spec.peak_a) < 0.05, `${naive.current_a} A`);
  assert.equal(naive.sustainable, false);
  assert.ok(naive.steady_c > 400, `settles at only ${naive.steady_c} °C`);
  assert.ok(
    Number.isFinite(naive.seconds_cooled) && naive.seconds_cooled < 120,
    `holds for ${naive.seconds_cooled} s, which is not the finding`,
  );
  assert.ok(naive.seconds_adiabatic < naive.seconds_cooled, "the no-cooling bound must be lower");
  assert.ok(Math.abs(naive.ratio - current_at) < 1e-9);
});

test("the ratio that clears heat really does hold indefinitely", () => {
  const { continuous } = ratioCrossover(base);
  assert.equal(continuous.sustainable, true);
  assert.equal(continuous.seconds_cooled, Infinity, "a sustainable hold has no deadline");
  const headroom = bindingLimit(motor, 25).headroom_c;
  assert.ok(
    Math.abs(continuous.steady_rise_c - headroom) < 1,
    `settles ${continuous.steady_rise_c} °C above ambient against ${headroom} allowed`,
  );
});

test("both crossings agree with a sweep that shares no bisection", () => {
  const r = ratioCrossover(base);
  const kt = torqueConstant(spec.kv);
  const headroom = bindingLimit(motor, 25).headroom_c;
  const torque_nm = holdTorque();
  let firstAmps = null;
  let firstCool = null;
  for (let i = 1; i <= 400000; i++) {
    const n = i / 10000;
    const amps = torque_nm / (n * GEAR_EFFICIENCY * kt) + spec.i0_a;
    if (firstAmps == null && amps <= spec.peak_a) firstAmps = n;
    if (firstCool == null && steadyStateRise(amps * amps * spec.rm_ohm, JOINT) <= headroom) {
      firstCool = n;
    }
    if (firstAmps != null && firstCool != null) break;
  }
  assert.ok(Math.abs(r.current_at - firstAmps) < 2e-3, `${r.current_at} vs ${firstAmps}`);
  assert.ok(Math.abs(r.thermal_at - firstCool) < 2e-3, `${r.thermal_at} vs ${firstCool}`);
});

test("both fractions fall with ratio, or the bisection means nothing", () => {
  const { rows } = ratioCrossover({ ...base, steps: 120 });
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i].current_frac <= rows[i - 1].current_frac + 1e-12, `current rose at ${rows[i].ratio}`);
    assert.ok(rows[i].thermal_frac <= rows[i - 1].thermal_frac + 1e-12, `heat rose at ${rows[i].ratio}`);
  }
});

test("the gap survives any cooling a passive joint could have", () => {
  // Unlike the aircraft, a joint has no airflow to go and find, so the
  // interesting question is not whether better cooling closes the gap but
  // how absurd the cooling would have to be. Bisecting for the answer keeps
  // the claim falsifiable instead of absolute.
  let last = Infinity;
  for (const hA of [0.3, 0.6, 1.2]) {
    const r = ratioCrossover({ ...base, hA });
    assert.ok(r.thermal_at < last, `cooling to ${hA} W/K did not lower the ratio`);
    assert.ok(r.thermal_at > r.current_at, `at ${hA} W/K heat no longer needs the bigger gearbox`);
    last = r.thermal_at;
  }

  // Where it does close, computed by the module rather than asserted here,
  // so the page can quote the same number the test checks.
  const closes = closingConductance({ motor, spec });
  assert.ok(closes > 1.5 && closes < 2.5, `the gap closes at ${closes} W/K`);
  // The bench figure for this motor standing in still air is 0.25 W/K, so a
  // sealed joint would have to shed heat several times better than a motor
  // sitting in open air before the current rating became the honest one to
  // design against.
  assert.ok(closes / 0.25 > 6, `only ${(closes / 0.25).toFixed(1)}x the still-air figure`);

  // And the result has to be a real crossing, not an artefact of the bounds.
  const justUnder = ratioCrossover({ ...base, hA: closes - 0.05 });
  const justOver = ratioCrossover({ ...base, hA: closes + 0.05 });
  assert.ok(justUnder.thermal_at > justUnder.current_at, "open side is not open");
  assert.ok(justOver.thermal_at <= justOver.current_at, "shut side is not shut");
});

test("the holding torque comes from the robot, not from a constant", () => {
  assert.ok(Math.abs(holdTorque() - (LEG.robot_kg / LEG.legs) * KGF_N * LEG.link_m) < 1e-12);
  // Double the link and the torque doubles; double the legs and it halves.
  assert.ok(Math.abs(holdTorque({ ...LEG, link_m: LEG.link_m * 2 }) - holdTorque() * 2) < 1e-9);
  assert.ok(Math.abs(holdTorque({ ...LEG, legs: LEG.legs * 2 }) - holdTorque() / 2) < 1e-9);
});

test("direct drive is not a near miss, it is hopeless", () => {
  const p = holdingPoint({ ...base, torque_nm: holdTorque(), ratio: 1 });
  assert.ok(p.current_frac > 5, `direct drive asks only ${p.current_frac}x the rating`);
  assert.equal(p.sustainable, false);
});

test("a variant with no published peak current reports no current ratio", () => {
  const r = ratioCrossover({ ...base, spec: { ...spec, peak_a: null } });
  assert.equal(r.current_at, null);
  assert.equal(r.gap, null, "a gap cannot be measured against a limit that is not published");
  assert.equal(r.naive, null);
  assert.equal(r.rows[20].current_frac, null);
});

test("nothing is answered without the two inputs that are not the motor's", () => {
  assert.throws(() => holdingPoint({ motor, spec, torque_nm: 5, ratio: 9 }), /conductance/);
  assert.throws(() => holdingPoint({ ...base, torque_nm: 5, ratio: 0 }), /ratio/);
  const { assumes } = ratioCrossover(base);
  assert.match(assumes.join(" "), new RegExp(`${JOINT} W/K`));
  assert.match(assumes.join(" "), new RegExp(`${GEAR_EFFICIENCY}`));
  assert.match(assumes.join(" "), /zero speed/);
});

test("the gearbox that fits is capped by the shaft, of all things", () => {
  // A planetary's ratio is 1 + ring/sun and the sun has to be bored for the
  // shaft, so a fatter shaft buys a weaker stage. Counterintuitive enough
  // that it is worth pinning: if this direction ever flipped, the drawing
  // would be showing a gearbox that cannot be cut.
  const p = planetary(motor);
  assert.ok(p.sun_min_mm > motor.shaft_diameter_mm, "the sun has no wall left");
  assert.ok(
    Math.abs(p.stage_max - (1 + p.ring_max_mm / p.sun_min_mm)) < 1e-12,
    "the ratio is not 1 + ring over sun",
  );
  assert.ok(p.planet_mm > 0, "no room left for a planet");
  assert.ok(
    Math.abs(p.sun_min_mm + 2 * p.planet_mm - p.ring_max_mm) < 1e-9,
    "sun plus two planets does not fill the ring",
  );

  const fatter = planetary({ ...motor, shaft_diameter_mm: motor.shaft_diameter_mm * 2 });
  assert.ok(
    fatter.stage_max < p.stage_max,
    `a fatter shaft gave a stronger stage: ${fatter.stage_max} against ${p.stage_max}`,
  );
});

test("the ratio heat demands is one a real actuator can be built with", () => {
  // A thermal result nobody can act on is not a finding. Two stages of what
  // fits around this frame has to reach the ratio, or the honest answer
  // would be a different motor rather than a different gearbox.
  const p = planetary(motor);
  const r = ratioCrossover(base);
  assert.ok(r.thermal_at > p.stage_max, "one stage would do, so the point about stages is moot");
  assert.ok(
    r.thermal_at <= p.stage_max ** 2,
    `${r.thermal_at}:1 does not fit in two stages of ${p.stage_max}:1`,
  );
  assert.equal(stagesFor(r.thermal_at, p.stage_max), 2);
  assert.equal(stagesFor(r.current_at, p.stage_max), 2);
  assert.equal(stagesFor(p.stage_max * 0.9, p.stage_max), 1);
  assert.equal(stagesFor(1, p.stage_max), 0);
});
