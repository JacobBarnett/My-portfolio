// A propeller, as the load a motor has to turn.
//
// Thrust and torque both go as the square of speed, which is the whole reason
// a motor and a propeller settle where they do: torque demand climbs faster
// than the motor's torque falls, so there is exactly one speed where the two
// agree. `bench.mjs` finds it.
//
//     T = Ct · ρ · n² · D⁴
//     Q = Cq · ρ · n² · D⁵
//
// Ct and Cq are the honest part of this file. They are properties of a
// specific blade, not of its printed size, and two 10x5 propellers from
// different makers will differ by more than this whole model's other errors
// combined. So nothing here invents one. Either the caller supplies a
// measured coefficient, or momentum theory supplies a torque coefficient from
// a stated figure of merit — and the figure of merit is reported, never
// buried, so a reader can see the assumption doing the work.

export const RHO_SEA_LEVEL = 1.225; // kg/m³, ISA at sea level
export const INCH_M = 0.0254;
export const KGF_N = 9.80665;

/** Revolutions per second from RPM. */
export const revPerSec = (rpm) => rpm / 60;

/** Disc area swept, m². */
export const discArea = (diameter_m) => (Math.PI * diameter_m * diameter_m) / 4;

/**
 * Figure of merit, the fraction of a hover's ideal induced power a real
 * propeller achieves.
 *
 * Small propellers land between about 0.5 and 0.7. This is left as an
 * explicit input everywhere rather than defaulted quietly, because it is the
 * single assumption that most moves a predicted torque.
 */
export const FM_TYPICAL = { low: 0.5, high: 0.7 };

/** Thrust in newtons. */
export function thrust(rpm, diameter_m, ct, rho = RHO_SEA_LEVEL) {
  const n = revPerSec(rpm);
  return ct * rho * n * n * Math.pow(diameter_m, 4);
}

/** Shaft torque in newton metres. */
export function torque(rpm, diameter_m, cq, rho = RHO_SEA_LEVEL) {
  const n = revPerSec(rpm);
  return cq * rho * n * n * Math.pow(diameter_m, 5);
}

/** Shaft power in watts, from speed and torque. */
export const shaftPower = (rpm, torque_nm) => 2 * Math.PI * revPerSec(rpm) * torque_nm;

/**
 * The thrust coefficient a measured thrust implies.
 *
 * Inverting the thrust equation, so a real measurement can be turned into a
 * coefficient the model can carry forward. This is how a thrust stand earns
 * its keep, and how Atlas's one published run gets used below.
 */
export function ctFromThrust(thrust_n, rpm, diameter_m, rho = RHO_SEA_LEVEL) {
  const n = revPerSec(rpm);
  if (!(n > 0)) throw new Error("rpm must be positive to infer Ct");
  return thrust_n / (rho * n * n * Math.pow(diameter_m, 4));
}

/**
 * The least power that can possibly produce this thrust, from momentum
 * theory.
 *
 * A propeller makes thrust by throwing air downwards, and accelerating that
 * air costs power no matter how good the blade is. A measured propeller that
 * appears to beat this is a measurement error, which makes it a useful floor
 * to check real data against.
 *
 *     P_ideal = T^(3/2) / sqrt(2 ρ A)
 */
export function idealPower(thrust_n, diameter_m, rho = RHO_SEA_LEVEL) {
  if (thrust_n <= 0) return 0;
  return Math.pow(thrust_n, 1.5) / Math.sqrt(2 * rho * discArea(diameter_m));
}

/**
 * Figure of merit implied by a measured thrust and shaft power.
 *
 * The honest direction to run this: rather than assuming a figure of merit and
 * claiming the model agrees with reality, take real numbers and ask what
 * figure of merit they imply. If the answer lands in the range real
 * propellers occupy, the model and the measurement agree without anything
 * having been tuned to make them.
 */
export function figureOfMerit(thrust_n, shaft_w, diameter_m, rho = RHO_SEA_LEVEL) {
  if (!(shaft_w > 0)) return 0;
  return idealPower(thrust_n, diameter_m, rho) / shaft_w;
}

/**
 * Torque coefficient from a thrust coefficient, via momentum theory.
 *
 * Substituting the thrust equation into the ideal-power relation and dividing
 * by 2πn leaves all the speed and diameter terms cancelling, which is why a
 * single constant falls out:
 *
 *     Cq = Ct^(3/2) / (2π · sqrt(π/2) · FM)
 *
 * This is an estimate standing on `fm`, and it is the weakest link in any
 * prediction made from it. Measure the propeller if the number matters.
 */
export const CQ_DENOMINATOR = 2 * Math.PI * Math.sqrt(Math.PI / 2); // 7.8748

export function cqFromCt(ct, fm) {
  if (!(fm > 0 && fm <= 1)) throw new Error(`fm must be in (0, 1], got ${fm}`);
  return Math.pow(ct, 1.5) / (CQ_DENOMINATOR * fm);
}

/** Describe a propeller from its printed size. Carries no coefficients. */
export function propeller({ diameter_in, pitch_in, blades }) {
  return {
    diameter_in,
    pitch_in,
    blades,
    diameter_m: diameter_in * INCH_M,
    label: `${diameter_in}x${pitch_in}${blades > 2 ? `x${blades}` : ""}`,
  };
}
