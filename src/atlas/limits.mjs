// Which limit actually binds, and where.
//
// A datasheet gives a peak current. It is the number a buyer sizes an ESC
// around and the number they assume is the ceiling. For small outrunners it
// usually is not: heat arrives first, and by a wide margin.
//
// Making that comparable needs both limits on one scale, so each is expressed
// as the fraction of itself being used:
//
//   current  = I(throttle) / rated peak current
//   thermal  = steady-state rise(throttle) / rise allowed before the magnets go
//
// Both are dimensionless, both fail at 1.0, and both rise with throttle. The
// throttle where each crosses 1.0 is where that limit starts to bind, and the
// gap between the two crossings is the span this module exists to find: the
// region where the ammeter says everything is fine and the motor cooks anyway.
//
// Using steady-state rise for the thermal side is deliberate. It is the one
// thermal figure that answers "can this be held at all" rather than "for how
// long", which is what a limit means.

import { packVoltage } from "./motor.mjs";
import { solve } from "./bench.mjs";
import { RHO_SEA_LEVEL } from "./prop.mjs";
import { bindingLimit, steadyStateRise, thermalBudget } from "./thermal.mjs";

export const DEFAULT_STEPS = 60;

/** Bisection tolerance on throttle: finer than any slider can express. */
const CROSS_TOL = 1e-4;

/**
 * One operating point, with both limits expressed as fractions of themselves.
 *
 * @param {object} args
 * @param {object} args.motor catalogue entry (mass and temperature limits)
 * @param {object} args.spec a modelled variant (kv, rm_ohm, i0_a, peak_a)
 * @param {object} args.prop shelf entry
 * @param {number} args.throttle 0..1, applied as a fraction of pack voltage
 */
export function utilisation({
  motor,
  spec,
  prop,
  throttle,
  cells,
  charge = "nominal",
  rho = RHO_SEA_LEVEL,
  ambient_c,
  hA,
}) {
  const point = solve({ motor: spec, prop, volts: throttle * packVoltage(cells, { charge }), rho });
  const heat_w = point.copper_w + point.iron_w;
  const limit = bindingLimit(motor, ambient_c);
  const rise_c = steadyStateRise(heat_w, hA);

  return {
    throttle,
    current_a: point.current_a,
    thrust_g: point.thrust_kgf * 1000,
    heat_w,
    steady_rise_c: rise_c,
    // Null rather than a fraction of nothing: a variant with no published
    // peak current has no current limit to be a fraction of.
    current_frac: spec.peak_a == null ? null : point.current_a / spec.peak_a,
    thermal_frac: rise_c / limit.headroom_c,
  };
}

/**
 * The throttle at which `pick` first reaches 1, or null if it never does.
 *
 * Both fractions climb monotonically with throttle, so a sign change over
 * [0, 1] is bracketed by construction and bisection cannot miss it.
 */
function crossing(sample, pick) {
  const at = (t) => {
    const v = pick(sample(t));
    return v == null ? null : v - 1;
  };
  const top = at(1);
  if (top == null || top < 0) return null;
  if (at(0) > 0) return 0;

  let lo = 0;
  let hi = 1;
  while (hi - lo > CROSS_TOL) {
    const mid = (lo + hi) / 2;
    if (at(mid) >= 0) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Sweep the throttle and report where each limit starts to bind.
 *
 * `gap` is the headline: the span of throttle over which the thermal limit
 * is exceeded and the current limit is not. It is null when the two bind in
 * the other order, or when either never binds at all, because a finding that
 * only holds sometimes should read as absent rather than as zero.
 */
export function limitCrossover({
  motor,
  spec,
  prop,
  cells,
  charge = "nominal",
  rho = RHO_SEA_LEVEL,
  ambient_c = 25,
  hA = 0.25,
  steps = DEFAULT_STEPS,
}) {
  const sample = (throttle) =>
    utilisation({ motor, spec, prop, throttle, cells, charge, rho, ambient_c, hA });

  const rows = [];
  for (let i = 0; i <= steps; i++) rows.push(sample(i / steps));

  const current_at = crossing(sample, (r) => r.current_frac);
  const thermal_at = crossing(sample, (r) => r.thermal_frac);

  const gap =
    thermal_at != null && current_at != null && current_at > thermal_at
      ? { from: thermal_at, to: current_at }
      : null;

  // What the gap costs, quoted at its own midpoint rather than at an
  // arbitrary throttle: the point an engineer would actually be sitting at
  // if they trusted the ammeter.
  let inside = null;
  if (gap) {
    const mid = (gap.from + gap.to) / 2;
    const at = sample(mid);
    const budget = thermalBudget({ motor, heat_w: at.heat_w, ambient_c, hA });
    inside = {
      throttle: mid,
      current_a: at.current_a,
      peak_a: spec.peak_a,
      spare_a: spec.peak_a == null ? null : spec.peak_a - at.current_a,
      thrust_g: at.thrust_g,
      seconds_adiabatic: budget.seconds_adiabatic,
      seconds_cooled: budget.seconds_cooled,
      limit_c: budget.limit_c,
    };
  }

  return {
    rows,
    current_at,
    thermal_at,
    gap,
    inside,
    binds: bindingLimit(motor, ambient_c).binds,
    assumes: [
      `Convection conductance of ${hA} W/K is an input, not a measurement.`,
      `Ambient held at ${ambient_c} °C.`,
      "Throttle is modelled as a fraction of pack voltage, with no ESC losses.",
      spec.peak_a == null
        ? "This variant publishes no peak current, so it has no current limit to cross."
        : `Rated peak current of ${spec.peak_a} A is Atlas's published figure.`,
    ],
  };
}
