// Where a motor and a propeller actually settle.
//
// Neither component has an operating point on its own. A motor has a torque
// it can make at every speed, and a propeller has a torque it demands at
// every speed, and the pair runs at the one speed where those are equal.
// Finding it is the whole job of this file.
//
// The search is bisection, which is slower than Newton's method and worth it:
// motor torque falls linearly with speed while propeller torque climbs with
// its square, so the difference between them is strictly decreasing and there
// is exactly one crossing between a standstill and the no-load speed.
// Bisection on a monotone function with a sign change cannot fail, cannot
// overshoot, and needs no initial guess. A design tool that occasionally
// returns a wrong answer quickly is worth less than one that is always right.

import { noLoadSpeed, operatingPoint, packVoltage } from "./motor.mjs";
import { KGF_N, RHO_SEA_LEVEL, torque as propTorque, thrust as propThrust } from "./prop.mjs";

/** Bisection halves the interval each pass, so this is generous. */
export const MAX_ITERATIONS = 100;

/** Default torque agreement, in newton metres. Far below anything measurable. */
export const DEFAULT_TOLERANCE = 1e-9;

/**
 * Solve one motor and one propeller at one terminal voltage.
 *
 * @param {object} args
 * @param {{kv:number, rm_ohm:number, i0_a:number, peak_a?:number|null}} args.motor
 * @param {{diameter_m:number, ct:number, cq:number}} args.prop
 * @param {number} args.volts terminal voltage at the motor
 * @param {number} [args.rho] air density
 * @param {number} [args.tolerance] torque agreement to stop at
 */
export function solve({ motor, prop, volts, rho = RHO_SEA_LEVEL, tolerance = DEFAULT_TOLERANCE }) {
  const { diameter_m, ct, cq } = prop;

  // Torque the motor can make, less the torque the propeller demands.
  // Positive means it accelerates, negative means it slows, zero is the
  // operating point.
  const net = (rpm) =>
    operatingPoint(rpm, volts, motor).torque_nm - propTorque(rpm, diameter_m, cq, rho);

  const ceiling = noLoadSpeed(motor.kv, volts);

  // Below some voltage the motor cannot overcome its own no-load drag, let
  // alone a propeller. There is no root to find and the answer is a
  // standstill, not a failure.
  let rpm = 0;
  let iterations = 0;
  let converged = true;

  if (ceiling > 0 && net(0) > 0) {
    let lo = 0;
    let hi = ceiling;
    converged = false;
    for (; iterations < MAX_ITERATIONS; iterations++) {
      rpm = (lo + hi) / 2;
      const f = net(rpm);
      if (Math.abs(f) <= tolerance || hi - lo < 1e-12) {
        converged = true;
        break;
      }
      if (f > 0) lo = rpm;
      else hi = rpm;
    }
  }

  const op = operatingPoint(rpm, volts, motor);
  const prop_torque_nm = propTorque(rpm, diameter_m, cq, rho);
  const thrust_n = propThrust(rpm, diameter_m, ct, rho);
  const thrust_kgf = thrust_n / KGF_N;

  // Grams of thrust per electrical watt: the number a drone designer actually
  // optimises, because it sets endurance. Zero rather than NaN at a
  // standstill, where the ratio has no meaning but a crash would.
  const specific_thrust_g_per_w =
    op.electrical_w > 0 ? (thrust_kgf * 1000) / op.electrical_w : 0;

  // Atlas publishes a peak current for catalogued variants and nothing at all
  // for the rest. Unknown is reported as null, never as "fine".
  const rated = motor.peak_a ?? null;

  return {
    ...op,
    rpm,
    residual_nm: op.torque_nm - prop_torque_nm,
    iterations,
    converged,
    prop_torque_nm,
    thrust_n,
    thrust_kgf,
    specific_thrust_g_per_w,
    over_current: rated == null ? null : op.current_a > rated,
    current_headroom: rated == null ? null : rated - op.current_a,
  };
}

/**
 * Step the throttle from closed to open and solve at every step.
 *
 * Throttle is modelled as a straight scaling of terminal voltage, which is
 * what a good ESC approximates and not what any ESC does: real commutation
 * losses, switching losses and the pack's own sag under load all grow with
 * throttle, so the top of this sweep flatters the system. That error points
 * the same way as the model's constant-resistance assumption, which is worth
 * remembering before quoting a full-throttle figure.
 */
export function sweepThrottle({
  motor,
  prop,
  cells,
  steps = 20,
  charge = "nominal",
  rho = RHO_SEA_LEVEL,
}) {
  const pack_v = packVoltage(cells, { charge });
  const rows = [];
  for (let i = 0; i <= steps; i++) {
    const throttle = i / steps;
    rows.push({
      throttle,
      pack_v,
      ...solve({ motor, prop, volts: throttle * pack_v, rho }),
    });
  }
  return rows;
}

/**
 * The best grams per watt in a sweep, and where it happens.
 *
 * Almost never at full throttle, which is the useful part: a design chosen
 * for peak thrust and a design chosen for endurance are different designs,
 * and this is the number that tells them apart.
 */
export function bestEfficiency(rows) {
  return rows.reduce(
    (best, row) =>
      row.specific_thrust_g_per_w > (best?.specific_thrust_g_per_w ?? -1) ? row : best,
    null,
  );
}
