// The motor doing a job, which is where a thermal limit stops being a number.
//
// Everything else in this project asks a question about one operating point:
// at this throttle, what happens. A flight is not one operating point. It is
// a sequence of them, and the thing that makes a sequence different from its
// parts is that the motor does not get to forget. Heat accumulates. A climb
// that is survivable from cold is a different request after two minutes of
// cruise, and nothing on the aircraft tells the pilot which one they are
// making.
//
// That is the whole reason this file exists. The crossover chart shows that
// heat binds before current at a fixed throttle. This shows the consequence:
// an aircraft can fly a profile where no single phase is over its current
// rating, no single phase is even over its thermal limit on its own, and the
// magnets still cook — because the phases happened in that order.
//
// What is modelled, and what is not:
//
//   Modelled. Thrust demand per motor as a multiple of hover thrust, the
//   throttle each demand needs, the heat that throttle produces, and the
//   temperature integrated forward across phase boundaries with the motor's
//   real thermal mass.
//
//   Not modelled. Forward flight aerodynamics. The load multipliers are a
//   stand-in for drag, disc angle and wind, taken as inputs rather than
//   derived, and a static thrust coefficient is used throughout — a propeller
//   moving through the air it is accelerating makes less thrust than one
//   bolted to a bench. That error makes this optimistic about throttle, which
//   makes it optimistic about heat, which is the direction worth knowing.
//
// The cooling conductance is the input that matters most here and it is not
// the bench figure. A motor in prop wash at cruise sheds heat far better than
// one sitting still on a stand, so `hA` is an explicit argument with no
// default anywhere it changes an answer, and `coolingNeeded` below exists to
// answer the only fair question: how much cooling would this build need.

import { motorById } from "./catalog.mjs";
import { KGF_N, RHO_SEA_LEVEL } from "./prop.mjs";
import { packVoltage } from "./motor.mjs";
import { solve } from "./bench.mjs";
import { throttleForThrust } from "./designer.mjs";
import { bindingLimit, stepTemperature, timeToRiseCooled } from "./thermal.mjs";

/** Integration step, seconds. The motor's time constant is ~86 s, so this is tiny. */
export const DT = 0.25;

/**
 * What the aircraft is made of.
 *
 * The all-up weight is the single input that most moves every answer below,
 * so it is not asserted. It is a parts list that adds up, and the one line in
 * it that comes from Atlas is marked as such: four motors at the catalogue's
 * own mass. Everything else is a representative part for this class of
 * aircraft, which is a weaker claim and labelled as a weaker claim.
 *
 * Quoting a round 900 g would have been tidier and would have meant nothing.
 */
export const BUILD = [
  { key: "motors", label: "Motors", from_catalogue: true, source: "published" },
  { key: "props", label: "Propellers", each_g: 6.5, count: 4, source: "typical" },
  { key: "frame", label: "Frame, arms and hardware", each_g: 165, count: 1, source: "typical" },
  { key: "stack", label: "Flight controller and 4-in-1 ESC", each_g: 32, count: 1, source: "typical" },
  { key: "fpv", label: "Camera, VTX and antenna", each_g: 44, count: 1, source: "typical" },
  { key: "link", label: "Receiver and GPS", each_g: 16, count: 1, source: "typical" },
  { key: "wiring", label: "Wiring, strap and foam", each_g: 22, count: 1, source: "typical" },
  { key: "battery", label: "4S2P Li-ion pack", each_g: 340, count: 1, source: "typical" },
];

/** The parts list with the catalogue's own numbers filled in. */
export function buildSheet(motor, rotors = 4) {
  return BUILD.map((row) => {
    const count = row.from_catalogue ? rotors : row.count;
    const each_g = row.from_catalogue ? motor.mass_g : row.each_g;
    return {
      ...row,
      count,
      each_g,
      grams: count * each_g,
      detail: count > 1 ? `${count} \u00d7 ${each_g} g` : `${each_g} g`,
    };
  });
}

/** All-up weight, as the sum of the parts list rather than a round number. */
export const buildMass = (motor, rotors = 4) =>
  buildSheet(motor, rotors).reduce((g, r) => g + r.grams, 0);

/**
 * The aircraft, as the few numbers that change a motor's answer.
 *
 * A 7-inch long-range quadcopter, which is what a 1550 Kv 2206.5 on a 4S pack
 * is actually bought for.
 */
export const AIRFRAME = {
  name: "7-inch long-range quad",
  rotors: 4,
  auw_g: buildMass(motorById("2206.5")),
  motor_id: "2206.5",
  kv: 1550,
  cells: 4,
  prop_label: "7x4",
};

/**
 * One mission, as a sequence of thrust demands.
 *
 * `short` is the name used when a phase is too narrow on a chart to carry its
 * full one. A label that overflows into its neighbour is worse than no label.
 *
 * `load` is thrust per motor as a multiple of hover thrust: 1.0 holds
 * altitude, above that climbs or pushes against drag, below that descends.
 * The profile is an ordinary long-range sortie — get up, go out, fight a
 * headwind, hold station over the subject, clear something on the way home —
 * and it is fixed here rather than chosen per motor, so the aircraft is the
 * same aircraft whatever is bolted to it.
 */
export const PROFILE = [
  { key: "climb", label: "Climb-out", seconds: 25, load: 1.8, note: "Up to altitude" , short: "Climb" },
  { key: "cruise", label: "Cruise out", seconds: 120, load: 1.15, note: "Level, on the way" , short: "Cruise" },
  { key: "push", label: "Headwind push", seconds: 40, load: 1.9, note: "Into the wind" , short: "Wind" },
  { key: "loiter", label: "Loiter", seconds: 60, load: 1.05, note: "Holding station" , short: "Loiter" },
  { key: "clear", label: "Climb to clear", seconds: 15, load: 2.2, note: "Over the treeline" , short: "Clear" },
  { key: "home", label: "Cruise home", seconds: 90, load: 1.15, note: "Level, heading back" , short: "Home" },
  { key: "land", label: "Descend", seconds: 20, load: 0.75, note: "Down and off" , short: "Down" },
];

/** Thrust one motor has to make to hold the aircraft up, in newtons. */
export function hoverThrust(airframe) {
  return (airframe.auw_g / 1000 / airframe.rotors) * KGF_N;
}

/** Total seconds in a profile. */
export const profileSeconds = (profile) => profile.reduce((t, p) => t + p.seconds, 0);

/**
 * Fly the profile and carry the heat across the phase boundaries.
 *
 * The temperature is integrated rather than solved in closed form, because a
 * closed-form rise assumes the heat input never changes and the entire point
 * here is that it does. Each phase starts at whatever temperature the last
 * one left behind, which is the only part of this that a per-phase check
 * would miss.
 *
 * @param {object} args
 * @param {object} args.spec a modelled variant (kv, rm_ohm, i0_a, peak_a)
 * @param {object} args.motor catalogue entry (mass and temperature limits)
 * @param {object} args.prop shelf entry
 * @param {number} args.hA convection conductance in flight, W/K. Required.
 */
export function flyMission({
  motor,
  spec,
  prop,
  airframe = AIRFRAME,
  profile = PROFILE,
  ambient_c = 25,
  hA,
  charge = "nominal",
  rho = RHO_SEA_LEVEL,
  dt = DT,
}) {
  if (!(hA > 0)) throw new Error(`in-flight conductance hA must be positive, got ${hA}`);

  const limit = bindingLimit(motor, ambient_c);
  const mass_kg = motor.mass_g / 1000;
  const pack_v = packVoltage(airframe.cells, { charge });
  const hover_n = hoverThrust(airframe);

  // Each phase resolved to a throttle, once, before anything is integrated.
  // A phase the aircraft cannot fly at all is reported as unflyable rather
  // than clamped to full throttle, because an aircraft that needs 120% of
  // its thrust is not an aircraft that flies at 100%.
  const demands = profile.map((phase) => {
    const thrust_n = hover_n * phase.load;
    const throttle = throttleForThrust({
      motor: spec, prop, cells: airframe.cells, thrust_n, charge, rho,
    });
    if (throttle == null) {
      return { ...phase, thrust_n, throttle: null, flyable: false };
    }
    const point = solve({ motor: spec, prop, volts: throttle * pack_v, rho });
    return {
      ...phase,
      thrust_n,
      throttle,
      flyable: true,
      current_a: point.current_a,
      heat_w: point.copper_w + point.iron_w,
      electrical_w: point.electrical_w,
      rpm: point.rpm,
      over_current: spec.peak_a == null ? null : point.current_a > spec.peak_a,
    };
  });

  const unflyable = demands.filter((d) => !d.flyable).map((d) => d.key);

  // Integrate. One trace for the whole flight, so the chart draws a
  // continuous temperature and the phase boundaries are just marks on it.
  const trace = [];
  const phases = [];
  let rise = 0;
  let t = 0;
  let crossed_at_s = null;
  let crossed_in = null;

  trace.push({ t: 0, temp_c: ambient_c, rise_c: 0, phase: demands[0]?.key ?? null, current_a: demands[0]?.current_a ?? 0 });

  let stopped_in = null;

  for (const d of demands) {
    // A phase the aircraft cannot fly ends the mission here. Carrying on to
    // the next phase would quietly report a peak temperature for a flight
    // that never happened, and a cooler one than the real answer, because
    // the hardest phase is the one being skipped.
    if (!d.flyable) {
      phases.push({ ...d, from_c: ambient_c + rise, to_c: null, peak_c: null, crossed: null });
      if (stopped_in == null) stopped_in = d.key;
      break;
    }
    const from_c = ambient_c + rise;
    let peak = rise;
    const end = t + d.seconds;

    while (t < end - 1e-9) {
      const step = Math.min(dt, end - t);
      rise = stepTemperature(rise, d.heat_w, mass_kg, hA, step);
      t += step;
      if (rise > peak) peak = rise;
      if (crossed_at_s == null && rise >= limit.headroom_c) {
        crossed_at_s = t;
        crossed_in = d.key;
      }
      trace.push({ t, temp_c: ambient_c + rise, rise_c: rise, phase: d.key, current_a: d.current_a });
    }

    phases.push({
      ...d,
      from_c,
      to_c: ambient_c + rise,
      peak_c: ambient_c + peak,
      crossed: crossed_in === d.key,
      // What this phase would cost from a cold motor, which is the comparison
      // a per-phase check makes and the reason it signs off on this flight.
      alone_s: timeToRiseCooled(limit.headroom_c, d.heat_w, mass_kg, hA),
    });
  }

  const flyable = phases.filter((p) => p.flyable);
  const peak_c = Math.max(...trace.map((r) => r.temp_c));
  const peak_current_a = Math.max(...flyable.map((p) => p.current_a));

  return {
    airframe,
    hover_g: airframe.auw_g / airframe.rotors,
    pack_v,
    trace,
    phases,
    unflyable,
    limit_c: limit.limit_c,
    binds: limit.binds,
    ambient_c,
    hA,
    seconds: t,
    // Two different failures, kept apart. `completes` is whether the aircraft
    // can fly the profile at all; `survives` is whether the magnets are
    // intact when it lands.
    completes: stopped_in == null,
    stopped_in,
    peak_c,
    peak_current_a,
    peak_a: spec.peak_a ?? null,
    // The two halves of the argument. The ammeter stays clean for the whole
    // flight and the magnets do not.
    never_over_current: spec.peak_a == null ? null : peak_current_a <= spec.peak_a,
    survives: crossed_at_s == null,
    crossed_at_s,
    crossed_in,
    assumes: [
      `In-flight convection conductance of ${hA} W/K is an input, not a measurement.`,
      "Thrust demand per phase is a multiple of hover thrust, standing in for drag and wind.",
      "Static thrust coefficients throughout, which flatters a propeller in forward flight.",
      `All-up weight of ${airframe.auw_g} g across ${airframe.rotors} rotors is a build target.`,
      `Ambient held at ${ambient_c} °C.`,
    ],
  };
}

/**
 * The phase that would crack first on a per-phase check, and whether it does.
 *
 * This is the counterfactual the flight is an argument against: take the
 * hardest phase, start it from a cold motor, and see whether it survives on
 * its own. When it does and the flight does not, the order of the phases is
 * the entire difference.
 */
export function perPhaseVerdict(flight) {
  const flyable = flight.phases.filter((p) => p.flyable);
  const hardest = flyable.reduce((a, b) => (b.heat_w > a.heat_w ? b : a));
  return {
    phase: hardest.key,
    label: hardest.label,
    seconds: hardest.seconds,
    alone_s: hardest.alone_s,
    // A per-phase check asks only whether each phase fits in its own budget.
    passes: flyable.every((p) => p.seconds < p.alone_s),
    agrees_with_flight: flyable.every((p) => p.seconds < p.alone_s) === flight.survives,
  };
}

/**
 * The least cooling that gets this profile home, found by bisection.
 *
 * Better cooling is monotonically better — more conductance sheds more heat
 * at every temperature — so a surviving conductance and a failing one bracket
 * the answer. Returning it as a number rather than a verdict is the point: it
 * turns "this build is thermally marginal" into a mounting requirement.
 */
export function coolingNeeded({ motor, spec, prop, airframe = AIRFRAME, profile = PROFILE,
                                ambient_c = 25, lo = 0.05, hi = 20, tol = 1e-3 }) {
  const survives = (hA) =>
    flyMission({ motor, spec, prop, airframe, profile, ambient_c, hA }).survives;

  if (survives(lo)) return lo;
  if (!survives(hi)) return null;

  let a = lo;
  let b = hi;
  while (b - a > tol) {
    const mid = (a + b) / 2;
    if (survives(mid)) b = mid;
    else a = mid;
  }
  return b;
}

/**
 * How heavy this aircraft can get, and which ceiling it hits first.
 *
 * This is the finding from the crossover chart turned into the unit a buyer
 * actually thinks in. Both ceilings are monotone in weight — a heavier
 * aircraft needs more thrust at every phase, and more thrust makes more heat
 * at every phase — so each one bisects cleanly.
 *
 * The reason it is worth computing both: which of them binds is not a
 * property of the motor. It is a property of how well the frame cools the
 * motor, and that is the frame designer's decision, not Atlas's.
 */
export function payloadCeiling({ motor, spec, prop, airframe = AIRFRAME, profile = PROFILE,
                                 ambient_c = 25, hA, hi_g = 6000, tol_g = 5 }) {
  const at = (auw_g) =>
    flyMission({ motor, spec, prop, airframe: { ...airframe, auw_g }, profile, ambient_c, hA });

  // Heaviest weight for which `ok` still holds, by bisection on weight.
  const ceiling = (ok) => {
    if (!ok(at(airframe.auw_g))) return null;
    if (ok(at(hi_g))) return hi_g;
    let lo = airframe.auw_g;
    let up = hi_g;
    while (up - lo > tol_g) {
      const mid = (lo + up) / 2;
      if (ok(at(mid))) lo = mid;
      else up = mid;
    }
    return lo;
  };

  const thermal_g = ceiling((f) => f.survives && f.completes);
  const thrust_g = ceiling((f) => f.completes);
  const binds =
    thermal_g == null || thrust_g == null
      ? null
      : thermal_g < thrust_g
        ? "heat"
        : "thrust";

  return {
    design_g: airframe.auw_g,
    thermal_g,
    thrust_g,
    binds,
    // The amps left unused at the moment the magnets become the problem.
    // Only meaningful when heat is what took the payload away: when thrust
    // binds first the aircraft stopped for a reason that has nothing to do
    // with the ammeter, and a number here would invite the wrong reading.
    spare_a:
      thermal_g == null || thrust_g == null || thermal_g >= thrust_g || spec.peak_a == null
        ? null
        : spec.peak_a - at(thermal_g).peak_current_a,
    payload_g: thermal_g == null ? null : Math.min(thermal_g, thrust_g) - airframe.auw_g,
    hA,
  };
}

/**
 * Where the motors sit, which way each one turns, and how tall the stack is.
 *
 * Everything the drawing needs, derived here rather than in the drawing, so
 * the picture and the numbers cannot drift apart. The arms are as long as the
 * propellers force them to be, plus a tenth of a diameter of air between
 * tips, which is about what a real frame leaves.
 *
 * `spin` alternates around the frame. That is not a stylistic choice: a
 * quadcopter cancels its own yaw torque by turning diagonally opposite
 * propellers the same way and adjacent ones opposite, and an aircraft built
 * any other way spins on the spot. It is drawn because it is true.
 *
 * `bf` is the motor's number in the Betaflight quad-X convention, which is
 * the order every ESC is wired in: 1 rear-right, 2 front-right, 3 rear-left,
 * 4 front-left. Which diagonal pair turns which way is the props-in or
 * props-out choice and is the builder's, so only the alternation is asserted
 * here and not the handedness.
 *
 * Heights are a representative build and are marked so. The only one that is
 * published is the motor's, which is the one the propeller plane sits on.
 */
export function airframeLayout({ airframe = AIRFRAME, motor, prop }) {
  const prop_mm = prop.diameter_in * 25.4;
  const tip_gap_mm = prop_mm * 0.1;
  // Diagonal motor-to-motor spacing for a square X frame: adjacent props must
  // clear each other, and adjacent motors sit at 90° around the centre.
  const adjacent_mm = prop_mm + tip_gap_mm;
  const arm_mm = adjacent_mm / Math.SQRT2;

  // A representative 7-inch frame and stack, in millimetres. None of this is
  // Atlas's, and the elevation says so; the motor is the exception.
  const stack = {
    plate_t: 2,
    arm_t: 6,
    arm_root_w: 27,
    arm_tip_w: motor.mount_spacing_mm + 7,
    standoff: 20,
    fc_t: 18,
    battery_w: 46,
    battery_h: 32,
    body_l: 96,
    body_w: 38,
    camera: 19,
    // The universal flight-controller mounting square. Not Atlas's, but not
    // a guess either: every stack on the market is drilled for it.
    fc_pattern: 30.5,
    phases: 3,
    // What goes on the shaft above the bell. The published exposed shaft
    // has to be long enough for both of these and still leave thread.
    hub_h: 8,
    nut_h: 4,
  };

  return {
    prop_mm,
    tip_gap_mm,
    arm_mm,
    // The number frames are sold by: corner to corner across the diagonal.
    wheelbase_mm: arm_mm * 2,
    motor_mm: motor.diameter_mm,
    motor_h_mm: motor.height_mm,
    base_h_mm: motor.base_height_mm,
    mount_spacing_mm: motor.mount_spacing_mm,
    mount_thread: motor.mount_thread,
    shaft_thread: motor.shaft_thread,
    shaft_len_mm: motor.shaft_length_mm,
    blades: prop.blades,
    rotors: airframe.rotors,
    stack,
    // Positions in millimetres from the centre, in frame order, each with the
    // direction it has to turn for the aircraft to hold a heading.
    mounts: Array.from({ length: airframe.rotors }, (_, i) => {
      const a = (i / airframe.rotors) * Math.PI * 2 + Math.PI / 4;
      const x = arm_mm * Math.cos(a);
      const y = arm_mm * Math.sin(a);
      return {
        x,
        y,
        angle: a,
        spin: i % 2 === 0 ? 1 : -1,
        bf: x > 0 ? (y < 0 ? 1 : 2) : y < 0 ? 3 : 4,
      };
    }),
  };
}
