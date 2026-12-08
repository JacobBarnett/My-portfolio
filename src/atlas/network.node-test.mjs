// The four node network.
//
// These check structure rather than absolute temperature, because three of
// the conductances are estimates. What has to hold is the shape of the
// answer: mass closes against the catalogue, heat is conserved, the ordering
// is physical, and the gap only mixes once it is actually spinning.
import test from "node:test";
import assert from "node:assert/strict";
import { PUBLISHED_THERMAL, motorById, variant } from "./catalog.mjs";
import { propByLabel } from "./shelf.mjs";
import { solve } from "./bench.mjs";
import { packVoltage } from "./motor.mjs";
import { atAmbient, checkAgainstRecording, gapMixing, networkBinds, networkOf, stepNetwork } from "./network.mjs";

const MOTOR = motorById("2206.5");
const SPEC = variant("2206.5", 1550);
const PROP = propByLabel("7x4");
const AMB = 25;

const settle = (point, { hA = 0.25, seconds = 900 } = {}) => {
  const net = networkOf(MOTOR, point.rpm);
  let T = atAmbient(AMB);
  for (let i = 0; i < seconds * 60; i++) {
    T = stepNetwork(T, {
      net, copper_w: point.copper_w, iron_w: point.iron_w,
      ambient_c: AMB, hA, dt_s: 1 / 60,
    });
  }
  return { net, T };
};

const full = () => solve({ motor: SPEC, prop: PROP, volts: packVoltage(4) });

test("the four node masses add up to the mass Atlas publishes", () => {
  for (const id of ["2206.5", "3115", "4112"]) {
    const m = motorById(id);
    const net = networkOf(m, 10000);
    const sum = Object.values(net.mass).reduce((a, b) => a + b, 0);
    assert.ok(
      Math.abs(sum - m.mass_g / 1000) < 1e-9,
      `${id}: nodes sum to ${(sum * 1000).toFixed(2)} g, catalogue says ${m.mass_g} g`,
    );
    for (const [k, v] of Object.entries(net.mass)) assert.ok(v > 0, `${id}: ${k} has no mass`);
  }
});

test("a still gap does not mix, and a spinning one does", () => {
  const still = gapMixing(0, 0.011, 0.00025);
  assert.equal(still.Nu, 1);
  assert.equal(still.mixing, false);
  const fast = gapMixing(18000, 0.011, 0.00025);
  assert.ok(fast.mixing, "at 18,000 rpm the gap is past the critical Taylor number");
  assert.ok(fast.Nu > 1 && fast.Nu < 20, `implausible mixing factor ${fast.Nu}`);
  // Faster can never carry less heat.
  assert.ok(gapMixing(25000, 0.011, 0.00025).Nu >= fast.Nu);
});

test("heat lands where it is made, so nothing warms with no load", () => {
  const net = networkOf(MOTOR, 0);
  let T = atAmbient(AMB);
  for (let i = 0; i < 600; i++) {
    T = stepNetwork(T, { net, copper_w: 0, iron_w: 0, ambient_c: AMB, hA: 0.25, dt_s: 1 / 60 });
  }
  for (const [k, v] of Object.entries(T)) assert.ok(Math.abs(v - AMB) < 1e-9, `${k} moved with no heat`);
});

test("the ordering is physical: winding hottest, bell coolest", () => {
  const { T } = settle(full());
  assert.ok(T.windings > T.stator, "the windings make the heat, so they lead");
  assert.ok(T.stator > T.magnets, "the magnets are across the air gap from the stator");
  assert.ok(T.magnets >= T.bell, "the bell is the only part shedding to the air");
});

test("at steady state the heat going out equals the heat going in", () => {
  const hA = 0.25;
  const p = full();
  const { net, T } = settle(p, { hA, seconds: 3000 });
  const out = net.g_stator_base * (T.stator - AMB) + hA * (T.bell - AMB);
  const into = p.copper_w + p.iron_w;
  assert.ok(
    Math.abs(out - into) / into < 0.02,
    `in ${into.toFixed(1)} W, out ${out.toFixed(1)} W: the network is losing heat somewhere`,
  );
});

test("the distribution disagrees with the lump about which limit binds", () => {
  // This is the finding, so it is pinned. The lumped model forces one
  // temperature and concludes the magnets reach 150 C first. With the air
  // gap between the heat and the magnets, the winding gets there instead,
  // which is the failure Atlas actually reported when they ran a 3115 until
  // its winding insulation melted.
  const { T } = settle(full());
  const b = networkBinds(T, MOTOR);
  assert.equal(b.binds, "winding");
  assert.ok(b.winding_frac > b.magnet_frac * 2, "and not marginally");
  assert.ok(b.spread_c > 50, `a spread of ${b.spread_c.toFixed(0)} C is the whole point of four nodes`);
});

test("that conclusion survives better cooling and a slower gap", () => {
  for (const hA of [0.25, 0.6, 1.2]) {
    const { T } = settle(full(), { hA });
    assert.equal(networkBinds(T, MOTOR).binds, "winding", `flipped at hA ${hA}`);
  }
});

test("no node travels without the assumptions behind it", () => {
  const net = networkOf(MOTOR, 15000);
  assert.ok(net.assumes.length >= 4);
  for (const a of net.assumes) assert.ok(a.length > 0);
  // The two that decide the answer have to be named outright.
  const text = net.assumes.join(" ");
  assert.ok(/liner|varnish/i.test(text), "the slot conductance must be declared");
  assert.ok(/Taylor|rotation/i.test(text), "the gap treatment must be declared");
});

test("the model is checked against Atlas's own recording, and runs hot", () => {
  // Pinned because the comparison is a result, not a formality. The model
  // predicts about twice the hottest temperature their camera recorded, and
  // that over-prediction is reported on the page rather than tuned away.
  const out = checkAgainstRecording();
  assert.ok(out.modelled);
  assert.ok(out.predicted_peak_c > out.measured_peak_c, "if this ever flips, the page's text is wrong");
  assert.ok(out.ratio > 1.5 && out.ratio < 2.6, `ratio drifted to ${out.ratio.toFixed(2)}`);
  assert.ok(out.assumes.length > 0);
});

test("better winding coupling cannot close the gap on its own", () => {
  // The slot conductance is the weakest input, so the obvious objection is
  // that it alone explains the error. It does not: weld the winding to the
  // stator and the peak still lands above what the camera saw.
  const loose = checkAgainstRecording({ slot_multiplier: 1 });
  const welded = checkAgainstRecording({ slot_multiplier: 200 });
  assert.ok(welded.predicted_peak_c < loose.predicted_peak_c, "more coupling must cool the winding");
  assert.ok(
    welded.predicted_peak_c > 200,
    `even welded it should stay above the 198.5 C surface reading, got ${welded.predicted_peak_c.toFixed(0)}`,
  );
});

test("the recording is carried with the caveats that make it usable", () => {
  assert.ok(PUBLISHED_THERMAL.samples.length >= 10);
  assert.ok(PUBLISHED_THERMAL.caveats.some((c) => /surface/i.test(c)), "a camera reads surfaces");
  assert.ok(PUBLISHED_THERMAL.caveats.some((c) => /1100|not publish/i.test(c)));
  // The idle plateau is not the test, and mistaking it for one would halve
  // every rate derived from this curve.
  const early = PUBLISHED_THERMAL.samples.filter((s) => s.t < 25);
  assert.ok(early.every((s) => Math.abs(s.max_c - PUBLISHED_THERMAL.idle_max_c) < 1.5));
});
