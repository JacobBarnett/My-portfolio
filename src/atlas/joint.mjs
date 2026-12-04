// The same motor holding still, which is the other half of what Atlas builds.
//
// Everything else in this project has the motor spinning. A robot joint
// mostly does not. A leg holding a stance, an arm holding a tool, a gimbal
// holding an axis — the useful state is zero speed under load, and that is
// the one operating point where a brushless motor is at its worst, for a
// reason that follows from the same three constants:
//
//   No speed means no back EMF, so nothing opposes the supply but winding
//   resistance, and the current is whatever the torque demands.
//
//   No speed also means no mechanical output, because power is torque times
//   speed and the speed is zero. Every watt that goes in is heat. Not most
//   of it. All of it.
//
//   And no speed means no iron loss, which sounds like relief and is not:
//   it only means the entire loss is copper, the one that climbs with the
//   square of current.
//
// A propeller never does this. It lets the motor spin up before the windings
// notice, and then cools it with its own wash. A joint offers neither.
//
// So the question a robotics customer actually has is not "how much torque"
// but "how much torque can it hold, and for how long", and the answer is set
// by the gear ratio. Torque at the output scales with the ratio, so the motor
// torque needed falls as 1/N, the current falls as 1/N, and the heat falls as
// 1/N². That square is the whole design: a ratio chosen to satisfy the
// current rating is nowhere near the ratio needed to satisfy the thermal one.

import { KGF_N } from "./prop.mjs";
import { torqueConstant } from "./motor.mjs";
import { bindingLimit, steadyStateRise, thermalBudget } from "./thermal.mjs";

/**
 * Single-stage planetary efficiency. Stated, not measured.
 *
 * Real planetary stages at this size land between about 0.85 and 0.95 and
 * the figure is a property of the gearbox, not of the motor, so it stays an
 * explicit input everywhere it changes an answer.
 */
export const GEAR_EFFICIENCY = 0.9;

/**
 * The joint, as the few numbers that set its holding torque.
 *
 * A small quadruped's knee. The torque is derived from the robot's mass and
 * its link length rather than asserted, the same way the aircraft's hover
 * thrust is derived from its weight: this is the worst case, with the link
 * horizontal and the leg carrying its share of a standing robot.
 */
export const LEG = {
  name: "Quadruped knee",
  robot_kg: 12,
  legs: 4,
  link_m: 0.2,
};

/** Worst-case static holding torque at the output, in newton metres. */
export const holdTorque = (leg = LEG) => (leg.robot_kg / leg.legs) * KGF_N * leg.link_m;

/**
 * One joint holding one torque at a standstill, through one gear ratio.
 *
 * @param {object} args
 * @param {object} args.motor catalogue entry (mass and temperature limits)
 * @param {object} args.spec a modelled variant (kv, rm_ohm, i0_a, peak_a)
 * @param {number} args.torque_nm wanted at the output, not at the motor
 * @param {number} args.ratio reduction from motor to output
 * @param {number} args.hA convection conductance, W/K. Required.
 */
export function holdingPoint({
  motor,
  spec,
  torque_nm,
  ratio,
  gear_eff = GEAR_EFFICIENCY,
  ambient_c = 25,
  hA,
}) {
  if (!(ratio > 0)) throw new Error(`gear ratio must be positive, got ${ratio}`);
  if (!(hA > 0)) throw new Error(`thermal conductance hA must be positive, got ${hA}`);

  const kt = torqueConstant(spec.kv);
  const motor_nm = torque_nm / (ratio * gear_eff);
  const current_a = motor_nm / kt + spec.i0_a;

  // At a standstill the supply only has to push current through the winding,
  // so the terminal voltage is tiny and the electrical power is exactly the
  // copper loss. A joint holding a load is a resistor that happens to have a
  // shaft, and the ESC is doing nothing but limiting the current.
  const volts_v = current_a * spec.rm_ohm;
  const copper_w = current_a * current_a * spec.rm_ohm;
  const heat_w = copper_w;

  const limit = bindingLimit(motor, ambient_c);
  const rise_c = steadyStateRise(heat_w, hA);
  const budget = thermalBudget({ motor, heat_w, ambient_c, hA });

  return {
    ratio,
    motor_nm,
    output_nm: torque_nm,
    current_a,
    volts_v,
    electrical_w: volts_v * current_a,
    shaft_w: 0,
    heat_w,
    steady_rise_c: rise_c,
    steady_c: ambient_c + rise_c,
    sustainable: rise_c < limit.headroom_c,
    seconds_adiabatic: budget.seconds_adiabatic,
    seconds_cooled: budget.seconds_cooled,
    limit_c: limit.limit_c,
    current_frac: spec.peak_a == null ? null : current_a / spec.peak_a,
    thermal_frac: rise_c / limit.headroom_c,
  };
}

/** Tolerance on a found gear ratio. Finer than any gearbox is specified to. */
const RATIO_TOL = 1e-3;

/**
 * The smallest ratio at which `ok` holds, or null if it never does.
 *
 * Both fractions fall monotonically with ratio — the motor torque goes as
 * 1/N and the heat as 1/N² — so a ratio that works and one that does not
 * bracket the answer and bisection cannot miss it.
 */
function smallestRatio(at, ok, lo = 1, hi = 200) {
  if (ok(at(lo))) return lo;
  if (!ok(at(hi))) return null;
  let a = lo;
  let b = hi;
  while (b - a > RATIO_TOL) {
    const mid = (a + b) / 2;
    if (ok(at(mid))) b = mid;
    else a = mid;
  }
  return b;
}

/**
 * Sweep the gear ratio and report where each limit stops binding.
 *
 * The mirror of `limits.mjs`: same two fractions of the same two published
 * limits, same crossing at 1.0, read against a design parameter instead of
 * against a throttle. The span between the two crossings is the same gap the
 * rest of this project is about, in the units a robotics customer chooses in.
 */
export function ratioCrossover({
  motor,
  spec,
  torque_nm = holdTorque(),
  gear_eff = GEAR_EFFICIENCY,
  ambient_c = 25,
  hA,
  from = 1,
  to = 30,
  steps = 60,
}) {
  const at = (ratio) =>
    holdingPoint({ motor, spec, torque_nm, ratio, gear_eff, ambient_c, hA });

  const rows = [];
  for (let i = 0; i <= steps; i++) rows.push(at(from + ((to - from) * i) / steps));

  const current_at =
    spec.peak_a == null ? null : smallestRatio(at, (p) => p.current_frac <= 1);
  const thermal_at = smallestRatio(at, (p) => p.thermal_frac <= 1);

  // Null unless heat is the one that needs the bigger gearbox, because a
  // finding that only holds sometimes should read as absent rather than zero.
  const gap =
    thermal_at != null && current_at != null && thermal_at > current_at
      ? { from: current_at, to: thermal_at }
      : null;

  // What a ratio picked off the current rating alone would actually do.
  const naive = current_at == null ? null : at(current_at);

  return {
    rows,
    torque_nm,
    current_at,
    thermal_at,
    gap,
    naive,
    continuous: thermal_at == null ? null : at(thermal_at),
    hA,
    ambient_c,
    assumes: [
      `Convection conductance of ${hA} W/K is an input, not a measurement, and a motor inside a joint housing has no prop wash.`,
      `Single-stage planetary efficiency of ${gear_eff} is stated, not measured.`,
      "The joint is held at zero speed, which is the worst case and not the only case.",
      `Holding torque of ${torque_nm.toFixed(2)} N·m is the static worst case, with the link horizontal.`,
      `Ambient held at ${ambient_c} °C.`,
    ],
  };
}

/**
 * The conductance at which the gap closes, found rather than asserted.
 *
 * The honest way to state a thermal finding is to say what would falsify it.
 * Cool the joint well enough and heat stops being what sets the gearbox; this
 * returns the conductance where that happens, so the claim can be read against
 * the 0.25 W/K this motor manages standing in still air on a bench.
 *
 * The gap is open at low conductance and shut at high, so bisection applies.
 */
export function closingConductance({
  motor,
  spec,
  torque_nm = holdTorque(),
  gear_eff = GEAR_EFFICIENCY,
  ambient_c = 25,
  lo = 0.05,
  hi = 40,
  tol = 1e-3,
}) {
  const open = (hA) => {
    const r = ratioCrossover({ motor, spec, torque_nm, gear_eff, ambient_c, hA, steps: 2 });
    return r.thermal_at != null && r.current_at != null && r.thermal_at > r.current_at;
  };
  if (!open(lo)) return null;
  if (open(hi)) return null;
  let a = lo;
  let b = hi;
  while (b - a > tol) {
    const mid = (a + b) / 2;
    if (open(mid)) a = mid;
    else b = mid;
  }
  return b;
}

/**
 * What reduction will physically fit around this motor, and in how many stages.
 *
 * A planetary's ratio is 1 + ring/sun, so a big ratio needs a small sun — and
 * the sun has to be bored to fit the motor's shaft with some wall left. That
 * makes the published shaft diameter, of all things, the thing that caps a
 * single stage. The ring is capped the other way by the frame it has to live
 * inside.
 *
 * Worth computing rather than assuming, because it turns the thermal result
 * into a mechanical one: if the ratio heat demands does not fit in one stage,
 * the finding is not "use a bigger gearbox" but "use a different gearbox",
 * and that changes the actuator's length, mass, backlash and cost.
 *
 * @param {object} motor catalogue entry
 * @param {number} [wall_mm] material left between the shaft bore and the sun's roots
 */
export function planetary(motor, { wall_mm = 2, ring_clearance_mm = 4.6 } = {}) {
  const sun_min_mm = motor.shaft_diameter_mm + 2 * wall_mm;
  // The ring gear has to sit inside the frame, and the stator diameter is the
  // widest thing Atlas publishes that it has to clear.
  const ring_max_mm = motor.stator_diameter_mm - ring_clearance_mm;
  const stage_max = 1 + ring_max_mm / sun_min_mm;
  return {
    shaft_mm: motor.shaft_diameter_mm,
    sun_min_mm,
    ring_max_mm,
    stage_max,
    planet_mm: (ring_max_mm - sun_min_mm) / 2,
    assumes: [
      `${wall_mm} mm of wall between the shaft bore and the sun's tooth roots.`,
      `The ring gear clears the ${motor.stator_diameter_mm} mm stator by ${ring_clearance_mm} mm.`,
    ],
  };
}

/** How many planetary stages a ratio needs, given what one stage can do. */
export function stagesFor(ratio, stage_max) {
  if (!(ratio > 1)) return 0;
  return Math.ceil(Math.log(ratio) / Math.log(stage_max));
}
