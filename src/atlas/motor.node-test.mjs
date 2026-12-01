import test from "node:test";
import assert from "node:assert/strict";
import {
  KT_PER_KV,
  backEmf,
  currentForTorque,
  noLoadSpeed,
  operatingPoint,
  packVoltage,
  radPerSec,
  speedForTorque,
  stallCurrent,
  torqueConstant,
} from "./motor.mjs";

// The published 2206.5 at 1550 Kv. Every figure here is from Atlas's own spec
// page, so a test that fails against these is a statement about the model and
// never about the motor.
const PATHFINDER = { kv: 1550, rm_ohm: 0.14, i0_a: 0.79 };

const near = (got, want, tol, what) =>
  assert.ok(
    Math.abs(got - want) <= tol,
    `${what}: expected ${want} +/- ${tol}, got ${got}`,
  );

test("Kt and Kv are the same constant seen from two sides", () => {
  near(torqueConstant(1550), 0.0061608, 1e-6, "Kt for 1550 Kv");
  // Kt * Kv must recover the conversion constant for any Kv at all.
  for (const kv of [450, 760, 1000, 1550, 1850]) {
    near(torqueConstant(kv) * kv, KT_PER_KV, 1e-12, `Kt*Kv at ${kv}`);
  }
});

test("a stalled motor is limited only by winding resistance", () => {
  const volts = 22.2; // 6S nominal
  const op = operatingPoint(0, volts, PATHFINDER);
  near(op.current_a, stallCurrent(volts, PATHFINDER.rm_ohm), 1e-9, "stall current");
  // 158 A against a 23 A rating. The rating is not what protects the motor.
  near(op.current_a, 158.57, 0.01, "stall current, 6S");
  assert.equal(op.shaft_w, 0, "a stalled shaft does no work");
});

test("current falls to zero at the no-load speed", () => {
  const volts = 14.8;
  const rpm = noLoadSpeed(PATHFINDER.kv, volts);
  near(rpm, 22940, 1, "no-load speed on 4S");
  const op = operatingPoint(rpm, volts, PATHFINDER);
  near(op.current_a, 0, 1e-9, "current at no load");
  near(op.back_emf_v, volts, 1e-9, "back EMF cancels the supply");
});

test("power balances exactly across the operating range", () => {
  // The invariant the whole model rests on:
  //     electrical in = shaft out + copper loss + iron loss
  // If Kt were off by any factor at all, this would not close. It is the one
  // test that would catch a plausible-looking but wrong torque constant.
  for (const cells of [2, 3, 4, 6]) {
    const volts = packVoltage(cells);
    for (let rpm = 0; rpm <= noLoadSpeed(PATHFINDER.kv, volts); rpm += 500) {
      const op = operatingPoint(rpm, volts, PATHFINDER);
      const accounted = op.shaft_w + op.copper_w + op.iron_w;
      near(op.electrical_w, accounted, 1e-9, `power balance at ${cells}S ${rpm} RPM`);
    }
  }
});

test("efficiency stays physical, and peaks well below the no-load speed", () => {
  const volts = 14.8;
  const top = noLoadSpeed(PATHFINDER.kv, volts);
  let best = { efficiency: -1 };
  for (let rpm = 0; rpm <= top; rpm += 100) {
    const op = operatingPoint(rpm, volts, PATHFINDER);
    assert.ok(op.efficiency >= 0 && op.efficiency < 1, `efficiency in range at ${rpm}`);
    if (op.efficiency > best.efficiency) best = op;
  }
  // A real 2206 peaks in the high eighties, and always nearer the top of the
  // range than the bottom, because copper loss dominates at low speed.
  assert.ok(best.efficiency > 0.8, `peak efficiency was only ${best.efficiency}`);
  assert.ok(best.rpm > top * 0.5, "peak efficiency should sit in the upper half");
});

test("a hand-worked operating point, so the algebra is checked independently", () => {
  // 18,000 RPM on 4S nominal, computed by hand from the three constants.
  const op = operatingPoint(18000, 14.8, PATHFINDER);
  near(op.back_emf_v, 11.6129, 1e-4, "back EMF");
  near(op.current_a, 22.765, 1e-3, "current");
  near(op.torque_nm, 0.13538, 1e-5, "torque");
  near(op.shaft_w, 255.2, 0.1, "shaft power");
  near(op.electrical_w, 336.9, 0.1, "electrical power");
  near(op.efficiency, 0.7574, 1e-3, "efficiency");
  // And it lands within a hair of the published 23 A peak, which is a decent
  // sign the published rating describes a real working point.
  assert.ok(op.current_a < 23, "18k RPM on 4S sits just inside the 23 A rating");
});

test("past the no-load speed the shaft drives the motor, and that is reported", () => {
  const volts = 14.8;
  const over = noLoadSpeed(PATHFINDER.kv, volts) + 1000;
  const op = operatingPoint(over, volts, PATHFINDER);
  assert.ok(op.current_a < 0, "current reverses");
  assert.equal(op.driving, false, "the motor is no longer driving");
  assert.equal(op.efficiency, 0, "efficiency is meaningless here, not negative");
});

test("current for a given torque does not depend on speed", () => {
  // Thrust sets torque, torque sets current, current sets heat. Voltage only
  // decides how fast that torque gets delivered.
  const torque = 0.1;
  const want = currentForTorque(torque, PATHFINDER);
  for (const [rpm, volts] of [[8000, 11.1], [16000, 14.8], [21000, 22.2]]) {
    const rpmAt = speedForTorque(torque, volts, PATHFINDER);
    const op = operatingPoint(rpmAt, volts, PATHFINDER);
    near(op.current_a, want, 1e-9, `current at ${rpm} RPM`);
    near(op.torque_nm, torque, 1e-12, "torque recovered");
  }
});

test("speedForTorque inverts operatingPoint", () => {
  const volts = 18.5;
  for (const rpm of [4000, 9000, 15000, 21000]) {
    const op = operatingPoint(rpm, volts, PATHFINDER);
    near(speedForTorque(op.torque_nm, volts, PATHFINDER), rpm, 1e-6, `round trip at ${rpm}`);
  }
});

test("pack voltage follows cell count, and defaults to nominal", () => {
  near(packVoltage(6), 22.2, 1e-12, "6S nominal");
  near(packVoltage(6, { charge: "full" }), 25.2, 1e-12, "6S full");
  near(packVoltage(2), 7.4, 1e-12, "2S nominal");
});

test("radPerSec and backEmf are plain conversions", () => {
  near(radPerSec(60), 2 * Math.PI, 1e-12, "60 RPM is one turn a second");
  near(backEmf(1550, 1550), 1, 1e-12, "one volt per Kv of speed");
});

test("bad inputs throw rather than returning a plausible number", () => {
  assert.throws(() => torqueConstant(0), /kv must be positive/);
  assert.throws(() => torqueConstant(-5), /kv must be positive/);
  assert.throws(() => operatingPoint(100, 12, { kv: 1550, rm_ohm: 0, i0_a: 0.5 }), /rm_ohm/);
  assert.throws(() => packVoltage(0), /positive integer/);
  assert.throws(() => packVoltage(2.5), /positive integer/);
});
