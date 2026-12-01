// Requirements in, a motion system out.
//
// Atlas describes Vector as a platform that "translates program requirements
// into a motion system design, simulates performance, and connects directly
// to prototyping and production". This is the first of those three, built on
// the physics in the rest of this folder: say what the aircraft needs, and
// get back every motor and propeller pairing in Atlas's catalogue that can
// do it, ranked, with the ones that cannot explaining why.
//
// Two decisions shape everything here.
//
// The search is exhaustive rather than clever. The catalogue holds three
// modellable motors and the shelf holds eight propellers, so the whole space
// is small enough to evaluate completely. An exhaustive search is
// deterministic, has no tuning parameters, and cannot get stuck in a local
// minimum, and determinism matters more than speed in a tool somebody is
// going to make a purchasing decision with.
//
// Failing candidates are returned, not filtered out. "No design works" is
// not a useful answer. "Every design fails on magnet temperature, and here
// is how far over each one is" tells you to change the requirement, and
// which way.

import { modelled } from "./catalog.mjs";
import { KGF_N, RHO_SEA_LEVEL } from "./prop.mjs";
import { packVoltage } from "./motor.mjs";
import { solve } from "./bench.mjs";
import { thermalBudget } from "./thermal.mjs";
import { propsFor } from "./shelf.mjs";

/** Throttle resolution of the inverse search. Finer than any ESC resolves. */
const THROTTLE_STEPS = 60;

/**
 * The throttle that produces a wanted thrust, or null if it is out of reach.
 *
 * Thrust climbs monotonically with throttle, so this is another bisection
 * with a guaranteed root — provided one exists at all, which is checked at
 * full throttle first. Returning null rather than clamping to 1.0 matters:
 * a design that needs 140% throttle is not a design that runs at 100%.
 */
export function throttleForThrust({
  motor,
  prop,
  cells,
  thrust_n,
  charge = "nominal",
  rho = RHO_SEA_LEVEL,
}) {
  const pack_v = packVoltage(cells, { charge });
  const thrustAt = (throttle) => solve({ motor, prop, volts: throttle * pack_v, rho }).thrust_n;

  if (thrust_n <= 0) return 0;
  if (thrustAt(1) < thrust_n) return null;

  let lo = 0;
  let hi = 1;
  for (let i = 0; i < THROTTLE_STEPS; i++) {
    const mid = (lo + hi) / 2;
    if (thrustAt(mid) < thrust_n) lo = mid;
    else hi = mid;
  }
  return hi;
}

/**
 * Put one motor and one propeller against one requirement.
 *
 * A candidate is feasible only when it clears every limit at once. The
 * thermal check is the one that earns its place: a pairing can sit inside
 * the published current rating and still cook the magnets, and that is the
 * failure a tool checking only amps would wave through.
 */
export function evaluate({ motor, prop, requirement }) {
  const { thrust_per_motor_g, cells, ambient_c = 25, hA = null, charge = "nominal" } = requirement;
  const thrust_n = (thrust_per_motor_g / 1000) * KGF_N;

  const base = {
    motor: motor.id,
    name: motor.name,
    kv: motor.kv,
    rm_ohm: motor.rm_ohm,
    peak_a: motor.peak_a,
    prop: prop.label,
    prop_provenance: prop.provenance,
    prop_source: prop.source,
    cells,
    rated_cells: motor.cells,
    mass_g: motor.mass_g,
    assumes: assumptionsFor(prop, hA),
  };

  // Checked before anything else, and carried into both branches. A motor on
  // the wrong pack that also cannot reach the thrust has two things wrong with
  // it, and reporting only the second would send somebody off to find a bigger
  // propeller for a pairing that was never allowed in the first place.
  const [minCells, maxCells] = motor.cells;
  const outsideRating = cells < minCells || cells > maxCells;

  const throttle = throttleForThrust({ motor, prop, cells, thrust_n, charge });
  if (throttle == null) {
    return {
      ...base,
      feasible: false,
      verdict: outsideRating ? "voltage+thrust" : "unreachable",
      throttle: null,
      limits: outsideRating ? ["voltage", "thrust"] : ["thrust"],
      thermal: null,
      thrust_g: null,
      current_a: null,
      over_current: null,
      specific_thrust_g_per_w: 0,
    };
  }

  const point = solve({ motor, prop, volts: throttle * packVoltage(cells, { charge }) });
  const heat_w = point.copper_w + point.iron_w;
  const thermal = thermalBudget({ motor, heat_w, ambient_c, hA });

  const limits = [];

  // Atlas rates every motor by cell count, and a pack outside that range is a
  // limit in its own right rather than a caveat on the numbers. Above the
  // range nothing was qualified for the speed; below it the motor will not
  // reach its working point. The physics returns a tidy figure either way,
  // which is exactly why this is checked separately from whether it converged.
  if (outsideRating) limits.push("voltage");

  if (point.over_current === true) limits.push("current");
  // With no conductance supplied there is no sustainability claim to make,
  // so this only fails a design when a cooling model was actually given.
  if (hA != null && !thermal.sustainable) limits.push("thermal");

  return {
    ...base,
    feasible: limits.length === 0,
    verdict: limits.length === 0 ? "ok" : limits.join("+"),
    throttle,
    limits,
    thermal,
    heat_w,
    thrust_g: point.thrust_kgf * 1000,
    rpm: point.rpm,
    current_a: point.current_a,
    over_current: point.over_current,
    current_headroom: point.current_headroom,
    electrical_w: point.electrical_w,
    efficiency: point.efficiency,
    specific_thrust_g_per_w: point.specific_thrust_g_per_w,
  };
}

function assumptionsFor(prop, hA) {
  const out = [
    prop.provenance === "measured"
      ? `Propeller coefficient inferred from a published measurement: ${prop.source}.`
      : `Propeller coefficient is an estimate for the class, not a measurement: ${prop.source}.`,
    "Throttle is modelled as a straight scaling of terminal voltage; a real ESC is lossier.",
    "Pack voltage is nominal, so a freshly charged pack will out-perform these figures.",
  ];
  out.push(
    hA == null
      ? "No cooling model: thermal times are the earliest the limit can arrive, not the expected ones."
      : `Cooling conductance of ${hA} W/K is an input rather than a measurement.`,
  );
  return out;
}

/**
 * Search the whole catalogue against a requirement.
 *
 * Ranked by grams of thrust per electrical watt, which is endurance, because
 * that is the number that decides a flight. A design chosen for peak thrust
 * is a different design, and the full candidate list is returned so that
 * choice stays visible rather than being made here.
 */
export function design(requirement, { motors = modelled(), props = null } = {}) {
  const candidates = [];
  for (const motor of motors) {
    for (const prop of props ?? propsFor(motor.id)) {
      candidates.push(evaluate({ motor, prop, requirement }));
    }
  }

  // Feasible first, then by endurance. Array.prototype.sort is stable, so
  // equal entries keep catalogue order and the whole result is reproducible.
  candidates.sort((a, b) => {
    if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
    return b.specific_thrust_g_per_w - a.specific_thrust_g_per_w;
  });

  // Two nominations, because grams per watt on its own gives bad advice.
  // Momentum theory makes a bigger disc unconditionally cheaper per gram, so
  // an efficiency ranking recommends the largest motor and propeller that fit
  // the catalogue every single time — true, and no help to anybody choosing
  // hardware for an airframe with a size and mass budget. The lightest design
  // that clears every limit answers the other half of that trade.
  const feasible = candidates.filter((c) => c.feasible);
  const lightest = feasible.reduce(
    (best, c) => (best == null || c.mass_g < best.mass_g ? c : best),
    null,
  );

  return {
    requirement,
    candidates,
    recommended: feasible[0] ?? null,
    lightest,
    assumes: [
      "Only motor variants Atlas publishes constants for are searched; the rest cannot be modelled.",
      "Ranked by grams per electrical watt, which optimises endurance rather than peak thrust.",
      "Propeller mass and cost are not modelled, so the efficiency pick favours the largest disc.",
      "Static thrust only: no forward flight, no propeller unloading, no ground effect.",
    ],
  };
}
