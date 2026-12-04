// The flight: heat that carries across phases, and what it costs in payload.
//
// The claim this file has to defend is that the binding limit on a real
// aircraft is not a property of the motor. So the tests that matter are the
// ones that would catch that being an accident of the code: that the
// integrator agrees with the closed form it replaced, that the result
// genuinely depends on the ORDER of the phases and not just their contents,
// that a phase the aircraft cannot fly ends the mission instead of being
// skipped into a cooler answer, and that the payload ceilings agree with a
// brute-force sweep sharing none of the bisection.

import test from "node:test";
import assert from "node:assert/strict";
import {
  AIRFRAME,
  BUILD,
  PROFILE,
  airframeLayout,
  buildMass,
  buildSheet,
  coolingNeeded,
  flyMission,
  hoverThrust,
  payloadCeiling,
  perPhaseVerdict,
  profileSeconds,
} from "./mission.mjs";
import { motorById, variant } from "./catalog.mjs";
import { propByLabel } from "./shelf.mjs";
import { KGF_N } from "./prop.mjs";
import { riseAt } from "./thermal.mjs";

const motor = motorById("2206.5");
const spec = variant("2206.5", 1550);
const prop = propByLabel("7x4");
const base = { motor, spec, prop };

/** The bench figure, for a motor sitting still. */
const STILL = 0.25;
/** A motor mounted where its own prop wash reaches it. */
const WASH = 0.6;

test("four motors between them hold exactly the aircraft up", () => {
  const per_n = hoverThrust(AIRFRAME);
  const total_kgf = (per_n * AIRFRAME.rotors) / KGF_N;
  assert.ok(
    Math.abs(total_kgf * 1000 - AIRFRAME.auw_g) < 1e-9,
    `four rotors make ${total_kgf * 1000} g against an aircraft of ${AIRFRAME.auw_g} g`,
  );
});

test("each phase starts at the temperature the last one left behind", () => {
  // The whole difference between this and a per-phase check. If any phase
  // started from ambient, the flight would be a set of unrelated tests.
  const f = flyMission({ ...base, hA: STILL });
  for (let i = 1; i < f.phases.length; i++) {
    assert.ok(
      Math.abs(f.phases[i].from_c - f.phases[i - 1].to_c) < 1e-9,
      `${f.phases[i].key} starts at ${f.phases[i].from_c} after ${f.phases[i - 1].to_c}`,
    );
  }
  assert.equal(f.phases[0].from_c, f.ambient_c);
});

test("the integrator agrees with the closed form it replaced", () => {
  // One phase held constant is the one case both can answer, so it is the
  // case where forward Euler has to prove it is not drifting.
  const one = [{ key: "hold", label: "Hold", seconds: 200, load: 1.9, note: "" }];
  const f = flyMission({ ...base, profile: one, hA: STILL });
  const closed = riseAt(200, f.phases[0].heat_w, motor.mass_g / 1000, STILL);
  assert.ok(
    Math.abs(f.phases[0].to_c - f.ambient_c - closed) < 0.05,
    `integrated ${f.phases[0].to_c - f.ambient_c} °C against a closed form of ${closed} °C`,
  );
});

test("the order of the phases changes the answer, which is the point", () => {
  // Same phases, same total energy, reversed. A model where only the set of
  // phases mattered would return an identical peak, and this whole module
  // would be telling you nothing a per-phase check does not.
  //
  // The effect is small at the design weight — about two degrees, because the
  // flight is long next to the motor's 86-second time constant, so the
  // temperature is chasing an average rather than any one phase. Asserting a
  // dramatic number here would be asserting something untrue.
  const reversed = [...PROFILE].reverse();
  assert.equal(profileSeconds(PROFILE), profileSeconds(reversed));

  const forward = flyMission({ ...base, hA: STILL });
  const backward = flyMission({ ...base, profile: reversed, hA: STILL });
  assert.ok(
    Math.abs(forward.peak_c - backward.peak_c) > 0.25,
    `order made no difference at all: ${forward.peak_c} vs ${backward.peak_c}`,
  );
});

test("at the ceiling the order of the phases decides whether the magnets live", () => {
  // Two degrees does not matter until it straddles the limit, and at the
  // thermal ceiling it does: the same flight flown back to front is the
  // difference between landing with the motor intact and landing without it.
  // This is why the ceiling is computed from an integrated flight and not
  // from the hardest phase.
  const auw_g = payloadCeiling({ ...base, hA: STILL }).thermal_g;
  const airframe = { ...AIRFRAME, auw_g };
  const forward = flyMission({ ...base, airframe, hA: STILL });
  const backward = flyMission({ ...base, airframe, profile: [...PROFILE].reverse(), hA: STILL });
  assert.equal(forward.survives, true, `the ceiling itself does not survive: ${forward.peak_c} °C`);
  assert.equal(
    backward.survives,
    false,
    `reversed, the same flight still survives at ${backward.peak_c} °C`,
  );
});

test("a phase the aircraft cannot fly ends the mission, it is not skipped", () => {
  // Skipping it would report a cooler flight than the real one, because the
  // phase being skipped is the hardest.
  const impossible = [
    { key: "cruise", label: "Cruise", seconds: 60, load: 1.15, note: "" },
    { key: "impossible", label: "Impossible", seconds: 30, load: 9, note: "" },
    { key: "after", label: "After", seconds: 60, load: 1.15, note: "" },
  ];
  const f = flyMission({ ...base, profile: impossible, hA: STILL });
  assert.equal(f.completes, false);
  assert.equal(f.stopped_in, "impossible");
  assert.deepEqual(f.unflyable, ["impossible"]);
  assert.ok(f.seconds < profileSeconds(impossible), "time advanced through a phase never flown");
  assert.equal(f.phases.length, 2, "a phase after the stop was still flown");
});

test("a heavier aircraft is hotter at every weight, or the bisection is invalid", () => {
  let last = -Infinity;
  for (let auw = 900; auw <= 2000; auw += 100) {
    const f = flyMission({ ...base, airframe: { ...AIRFRAME, auw_g: auw }, hA: STILL });
    assert.ok(f.peak_c > last, `${auw} g peaked at ${f.peak_c} after ${last}`);
    last = f.peak_c;
  }
});

test("in still air the payload ceiling is thermal, with amps left unused", () => {
  const c = payloadCeiling({ ...base, hA: STILL });
  assert.equal(c.binds, "heat");
  assert.ok(c.thermal_g < c.thrust_g, `heat at ${c.thermal_g} g, thrust at ${c.thrust_g} g`);
  assert.ok(
    c.thrust_g - c.thermal_g > 100,
    `only ${c.thrust_g - c.thermal_g} g between the thermal ceiling and the thrust ceiling`,
  );
  assert.ok(c.spare_a > 1, `only ${c.spare_a} A unused at the thermal ceiling`);
});

test("cool the motor properly and the binding limit changes identity", () => {
  // The finding this section exists for: which ceiling binds is a property of
  // how the frame is built, not of the motor.
  const still = payloadCeiling({ ...base, hA: STILL });
  const wash = payloadCeiling({ ...base, hA: WASH });
  assert.equal(still.binds, "heat");
  assert.equal(wash.binds, "thrust");
  assert.ok(
    wash.payload_g > still.payload_g + 100,
    `cooling bought only ${wash.payload_g - still.payload_g} g of payload`,
  );
  assert.equal(wash.spare_a, null, "amps cannot be left unused by a limit that is not thermal");
});

test("the ceilings agree with a brute-force sweep that shares no bisection", () => {
  const c = payloadCeiling({ ...base, hA: STILL });
  let heaviest_survived = null;
  let heaviest_completed = null;
  for (let auw = 900; auw <= 3000; auw += 5) {
    const f = flyMission({ ...base, airframe: { ...AIRFRAME, auw_g: auw }, hA: STILL });
    if (f.completes && f.survives) heaviest_survived = auw;
    if (f.completes) heaviest_completed = auw;
  }
  assert.ok(Math.abs(c.thermal_g - heaviest_survived) <= 10, `${c.thermal_g} vs ${heaviest_survived}`);
  assert.ok(Math.abs(c.thrust_g - heaviest_completed) <= 10, `${c.thrust_g} vs ${heaviest_completed}`);
});

test("the designed aircraft is not close to either limit, and says so", () => {
  const f = flyMission({ ...base, hA: STILL });
  assert.equal(f.completes, true);
  assert.equal(f.survives, true);
  assert.equal(f.never_over_current, true);
  assert.ok(f.peak_c < f.limit_c, `peaked at ${f.peak_c} against a ${f.limit_c} limit`);
  // Needing almost no cooling to fly the profile is the honest result for
  // this build, and the number has to come back as the floor rather than as
  // a flattering mid-range figure.
  const needed = coolingNeeded({ ...base });
  assert.ok(needed <= 0.1, `needs ${needed} W/K to fly a profile it flies cold`);
});

test("a per-phase check and the flight agree here, and the test would catch it if not", () => {
  const f = flyMission({ ...base, hA: STILL });
  const v = perPhaseVerdict(f);
  assert.equal(v.agrees_with_flight, true);
  assert.equal(v.phase, "clear", "the hardest phase is not the one making the most heat");
  // The hardest phase makes the most heat of any phase in the profile.
  const hottest = Math.max(...f.phases.filter((p) => p.flyable).map((p) => p.heat_w));
  assert.equal(f.phases.find((p) => p.key === v.phase).heat_w, hottest);
});

test("the propellers clear each other and the wheelbase is derived, not invented", () => {
  const l = airframeLayout({ ...base });
  assert.ok(l.tip_gap_mm > 0, "propeller tips overlap");
  // Adjacent motors sit 90° apart, so their separation is the arm times √2,
  // and that separation has to be at least a propeller plus the tip gap.
  const [a, b] = l.mounts;
  const apart = Math.hypot(a.x - b.x, a.y - b.y);
  assert.ok(
    apart >= l.prop_mm + l.tip_gap_mm - 1e-9,
    `adjacent motors ${apart} mm apart cannot hold ${l.prop_mm} mm propellers`,
  );
  assert.ok(Math.abs(l.wheelbase_mm - l.arm_mm * 2) < 1e-9);
  assert.equal(l.motor_mm, motor.diameter_mm, "the motor is not drawn at its published diameter");
  assert.equal(l.mounts.length, AIRFRAME.rotors);
});

test("the flight carries what it rests on, including the cooling it assumed", () => {
  const f = flyMission({ ...base, hA: WASH });
  assert.match(f.assumes.join(" "), new RegExp(`${WASH} W/K`));
  assert.match(f.assumes.join(" "), new RegExp(`${AIRFRAME.auw_g} g`));
  assert.match(f.assumes.join(" "), /static thrust coefficients/i);
  assert.ok(f.assumes.length >= 4);
});

test("no conductance means no answer rather than a default one", () => {
  assert.throws(() => flyMission({ ...base }), /conductance/);
  assert.throws(() => flyMission({ ...base, hA: 0 }), /conductance/);
});

test("the all-up weight is a parts list that adds up, not a round number", () => {
  // The single input that most moves every result on the page. If the sheet
  // and the weight the flight uses ever drift apart, every number downstream
  // is quoting an aircraft that was never built.
  const sheet = buildSheet(motor, AIRFRAME.rotors);
  const summed = sheet.reduce((g, r) => g + r.grams, 0);
  assert.equal(summed, AIRFRAME.auw_g, `sheet sums to ${summed}, aircraft flies at ${AIRFRAME.auw_g}`);
  assert.equal(buildMass(motor, AIRFRAME.rotors), AIRFRAME.auw_g);
  assert.notEqual(AIRFRAME.auw_g % 50, 0, "a weight this round was chosen, not counted");
});

test("the only line claiming to be published is the one Atlas actually publishes", () => {
  const sheet = buildSheet(motor, AIRFRAME.rotors);
  const published = sheet.filter((r) => r.source === "published");
  assert.equal(published.length, 1);
  assert.equal(published[0].key, "motors");
  assert.equal(published[0].grams, AIRFRAME.rotors * motor.mass_g);
  assert.equal(published[0].each_g, motor.mass_g, "the motor mass drifted from the catalogue");
  for (const row of sheet.filter((r) => r.key !== "motors")) {
    assert.equal(row.source, "typical", `${row.key} claims more than it can`);
  }
  assert.equal(BUILD.length, sheet.length);
});

test("the motor mass is read from the catalogue, not copied beside it", () => {
  // Hand the sheet a heavier motor and the total has to move by exactly four
  // times the difference, or the number is hardcoded somewhere.
  const heavier = { ...motor, mass_g: motor.mass_g + 10 };
  assert.equal(buildMass(heavier, 4) - buildMass(motor, 4), 40);
});

test("adjacent rotors turn opposite ways, so the aircraft holds a heading", () => {
  // A quadcopter cancels its own yaw torque by opposing adjacent rotors. Get
  // this wrong and the aircraft spins on the spot, so the drawing is not
  // allowed to choose it per motor.
  const { mounts } = airframeLayout({ ...base });
  assert.equal(mounts.length, 4);
  assert.equal(mounts.reduce((a, m) => a + m.spin, 0), 0, "yaw torque does not cancel");
  for (let i = 0; i < 4; i++) {
    assert.equal(mounts[i].spin, -mounts[(i + 1) % 4].spin, `rotors ${i} and ${i + 1} agree`);
    assert.equal(mounts[i].spin, mounts[(i + 2) % 4].spin, `diagonal rotors ${i} disagree`);
  }
});

test("the arm pad is wide enough for the bolt pattern it has to carry", () => {
  const l = airframeLayout({ ...base });
  assert.equal(l.mount_spacing_mm, motor.mount_spacing_mm);
  assert.equal(l.mount_thread, motor.mount_thread);
  assert.ok(
    l.stack.arm_tip_w > l.mount_spacing_mm,
    `a ${l.stack.arm_tip_w} mm pad cannot take a ${l.mount_spacing_mm} mm bolt pattern`,
  );
  // The bolt circle is a square pattern, so its corners sit at the spacing
  // times root two over two from the centre, and they have to stay under the
  // motor they are holding down.
  const corner = (l.mount_spacing_mm / 2) * Math.SQRT2;
  assert.ok(corner < l.motor_mm / 2, `bolts at ${corner} mm fall outside a ${l.motor_mm} mm motor`);
});

test("the published shaft is long enough for the propeller it has to hold", () => {
  // The drawing stacks a hub and a nut on the exposed shaft and derives the
  // shaft's top from them. If the published length could not take both, the
  // drawing would be showing an installation that cannot be built.
  for (const m of [motor, motorById("3115")]) {
    const l = airframeLayout({ ...base, motor: m });
    if (l.shaft_len_mm == null) continue;
    const spare = l.shaft_len_mm - l.stack.hub_h - l.stack.nut_h;
    assert.ok(
      spare >= 0,
      `${m.id}: a ${l.shaft_len_mm} mm shaft cannot take a ${l.stack.hub_h} mm hub and a ${l.stack.nut_h} mm nut`,
    );
  }
});

test("the motors are numbered the way an ESC is actually wired", () => {
  // Betaflight quad-X: 1 rear-right, 2 front-right, 3 rear-left, 4 front-left.
  // The drawing prints these numbers, so getting them wrong would hand an
  // Atlas engineer a wiring diagram that crashes the aircraft.
  const { mounts } = airframeLayout({ ...base });
  const at = (n) => mounts.find((m) => m.bf === n);
  assert.equal(new Set(mounts.map((m) => m.bf)).size, 4, "a motor number is repeated");

  const expect = { 1: [+1, -1], 2: [+1, +1], 3: [-1, -1], 4: [-1, +1] };
  for (const [n, [sx, sy]] of Object.entries(expect)) {
    const m = at(Number(n));
    assert.equal(Math.sign(m.x), sx, `M${n} is on the wrong side`);
    assert.equal(Math.sign(m.y), sy, `M${n} is at the wrong end`);
  }
  // The pairs that must share a direction are the diagonals, which in this
  // numbering are 1 with 4 and 2 with 3.
  assert.equal(at(1).spin, at(4).spin, "M1 and M4 are diagonal and must agree");
  assert.equal(at(2).spin, at(3).spin, "M2 and M3 are diagonal and must agree");
  assert.equal(at(1).spin, -at(2).spin, "M1 and M2 are adjacent and must oppose");
});
