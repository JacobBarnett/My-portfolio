// How long a motor can be asked to do something before it destroys itself.
//
// This is the part of the catalogue nobody models. Atlas publishes a peak
// current, a magnet grade with a maximum temperature, and a winding
// insulation class with another. A peak current with no duration beside it
// cannot be acted on: 23 A for a quarter of a second and 23 A for a minute
// are different requests, and only one of them is survivable.
//
// Two models live here, and the difference between them is honesty about
// what is actually known.
//
//   Adiabatic. All the heat stays in the motor. Needs only mass and specific
//   heat, both of which are known, so it stands on published data alone. It
//   is always pessimistic, which makes it the one safe to quote.
//
//   Lumped with cooling. Heat leaves at a rate proportional to how far above
//   ambient the motor is. Needs a convection conductance that depends on
//   airflow, mounting and prop wash, and that nobody can look up. Always
//   optimistic, always parameterised, never quoted without its assumption.
//
// Real motors are not one temperature. The winding is hotter than the stator,
// which is hotter than the bell, and the magnets sit on the far side of an
// air gap from the heat source. A single-mass model understates the winding's
// peak and overstates how fast the magnets follow it. Treat the results as
// the right order of magnitude and the right direction, not as a prediction.

/**
 * Blended specific heat for a small outrunner, J/(kg·K).
 *
 * A motor is copper (385), electrical steel (490) and sintered neodymium
 * (~440) in proportions no datasheet gives. 450 sits among them and is
 * declared as an estimate everywhere it is used, because a result quoted to
 * three figures off a number this soft would be false precision.
 */
export const SPECIFIC_HEAT = 450;

const ASSUMES = [
  "Specific heat is a blended estimate of 450 J/(kg·K); no datasheet publishes it.",
  "A lumped single-mass model: the winding, stator and magnets are treated as one uniform temperature.",
  "Heat input is held constant for the whole interval.",
];

const needMass = (mass_kg) => {
  if (!(mass_kg > 0)) throw new Error(`mass must be positive, got ${mass_kg}`);
};

const needConductance = (hA) => {
  if (!(hA > 0)) throw new Error(`thermal conductance hA must be positive, got ${hA}`);
};

/**
 * Temperature rise with nowhere for the heat to go.
 *
 *     dT = P t / (m c)
 *
 * The bound that needs no guesses. Over the first seconds of a hard pull it
 * is also very nearly true, because convection has not had time to matter.
 */
export function adiabaticRise(power_w, mass_kg, seconds, c = SPECIFIC_HEAT) {
  needMass(mass_kg);
  return (power_w * seconds) / (mass_kg * c);
}

/** How long that rise takes with no cooling. Infinite if nothing is heating. */
export function timeToRise(power_w, mass_kg, rise_c, c = SPECIFIC_HEAT) {
  needMass(mass_kg);
  if (!(power_w > 0)) return Infinity;
  return (rise_c * mass_kg * c) / power_w;
}

/** Where temperature settles: heat in equals heat out. */
export function steadyStateRise(power_w, hA) {
  needConductance(hA);
  return power_w / hA;
}

/** How long the motor takes to cover 63.2% of its way to steady state. */
export function timeConstant(mass_kg, hA, c = SPECIFIC_HEAT) {
  needMass(mass_kg);
  needConductance(hA);
  return (mass_kg * c) / hA;
}

/**
 * Temperature rise at a moment, with cooling.
 *
 *     dT(t) = dT_ss (1 - e^(-t/tau))
 *
 * Approaches the steady state and never passes it, which is the behaviour
 * that separates a motor that is merely hot from one that is on its way to
 * failure.
 */
export function riseAt(seconds, power_w, mass_kg, hA, c = SPECIFIC_HEAT) {
  const ss = steadyStateRise(power_w, hA);
  const tau = timeConstant(mass_kg, hA, c);
  return ss * (1 - Math.exp(-seconds / tau));
}

/**
 * How long until a given rise, with cooling.
 *
 * Infinite when the steady state sits at or below the target, because an
 * asymptote is never reached. Returning a very large number instead would
 * invite a caller to believe the limit arrives eventually.
 */
export function timeToRiseCooled(rise_c, power_w, mass_kg, hA, c = SPECIFIC_HEAT) {
  const ss = steadyStateRise(power_w, hA);
  if (rise_c >= ss) return Infinity;
  const tau = timeConstant(mass_kg, hA, c);
  return -tau * Math.log(1 - rise_c / ss);
}

/**
 * Advance the temperature by one timestep.
 *
 *     m c dT/dt = P - hA (T - T_ambient)
 *
 * The same physics as `riseAt`, integrated rather than solved. A closed-form
 * curve assumes the heat input never changes, which is exactly what is untrue
 * while somebody is moving a throttle: this takes the heat as it is right now
 * and steps forward, so the motor on screen and the model agree even when the
 * input is changing under them.
 *
 * Forward Euler, which is stable here because a frame is a tiny fraction of
 * the thermal time constant — a 48 g motor sits around 90 seconds, and a
 * frame is 1/60th of one. The test suite pins it against the closed form.
 *
 * @param {number} rise_c current rise above ambient
 * @param {number} heat_w heat being generated right now
 * @param {number} hA conductance, or 0 for no cooling
 * @param {number} dt_s timestep
 */
export function stepTemperature(rise_c, heat_w, mass_kg, hA, dt_s, c = SPECIFIC_HEAT) {
  needMass(mass_kg);
  const shed = (hA ?? 0) * rise_c;
  const next = rise_c + ((heat_w - shed) * dt_s) / (mass_kg * c);
  // Cooling cannot take a motor below the air around it.
  return Math.max(0, next);
}

/**
 * Which published limit a motor runs into first, and how much room is left.
 *
 * Atlas gives 150 °C for the magnets and 180 °C for Class H insulation, so
 * the magnets always bind. It matters which: a melted winding stops the motor
 * and announces itself, while a partly demagnetised rotor keeps running at a
 * quietly lower Kv, so the motor survives the flight and is never the same
 * again. A tool that checked only the winding would sign off on that.
 */
export function bindingLimit(motor, ambient_c) {
  const magnet_c = motor.magnet_max_c;
  const winding_c = motor.winding_max_c;
  const binds = magnet_c <= winding_c ? "magnet" : "winding";
  const limit_c = Math.min(magnet_c, winding_c);
  return {
    binds,
    limit_c,
    magnet_c,
    winding_c,
    ambient_c,
    headroom_c: limit_c - ambient_c,
  };
}

/**
 * How long a heat load can be held, against whichever limit binds first.
 *
 * Reports both bounds when a conductance is supplied, because the honest
 * answer to "how long can I hold this" is a range: no sooner than the cooled
 * figure, no later than the adiabatic one.
 *
 * @param {object} args
 * @param {{mass_g:number, magnet_max_c:number, winding_max_c:number}} args.motor
 * @param {number} args.heat_w copper plus iron loss
 * @param {number} args.ambient_c
 * @param {number} [args.hA] convection conductance, W/K. Omit to get only the safe bound.
 */
export function thermalBudget({ motor, heat_w, ambient_c, hA = null, c = SPECIFIC_HEAT }) {
  const mass_kg = motor.mass_g / 1000;
  const limit = bindingLimit(motor, ambient_c);
  const seconds_adiabatic = timeToRise(heat_w, mass_kg, limit.headroom_c, c);

  let seconds_cooled = null;
  let steady_state_c = null;
  let sustainable = false;

  if (hA != null) {
    const ss = steadyStateRise(heat_w, hA);
    steady_state_c = ambient_c + ss;
    seconds_cooled = timeToRiseCooled(limit.headroom_c, heat_w, mass_kg, hA, c);
    sustainable = ss < limit.headroom_c;
  }

  return {
    ...limit,
    heat_w,
    mass_kg,
    seconds_adiabatic,
    seconds_cooled,
    steady_state_c,
    sustainable,
    assumes: hA == null
      ? [...ASSUMES, "No cooling is modelled, so this is the earliest the limit can arrive."]
      : [...ASSUMES, `Convection conductance of ${hA} W/K is an input, not a measurement.`],
  };
}

/**
 * Every frame asked for the one thing its own datasheet promises.
 *
 * The lineup compares three motors by size, which tells a buyer nothing about
 * which one survives being used. This puts them all on one condition that is
 * fair because it is each motor's own published number: hold the peak current
 * Atlas prints for it, from ambient, with no cooling.
 *
 * It needs nothing but the peak current, the winding resistance, the mass and
 * the magnet limit, all four published. Only copper loss is counted, because
 * iron loss needs a speed and this condition does not fix one, so the figure
 * is an underestimate of the heat and therefore an overestimate of the time.
 *
 * The result is not monotonic in size, which is the point of showing it.
 *
 * @param {object} args
 * @param {{mass_g:number, magnet_max_c:number, winding_max_c:number}} args.motor
 * @param {{peak_a:number, rm_ohm:number}} args.spec published constants
 * @param {number} args.ambient_c
 * @param {number} args.seconds how far into the hold to report a temperature
 */
export function peakCurrentSoak({ motor, spec, ambient_c, seconds, c = SPECIFIC_HEAT }) {
  if (spec?.peak_a == null || spec?.rm_ohm == null) {
    // The null rule: a frame without published constants is not given a
    // neighbour's, it is reported as unmodellable.
    return { modelled: false, heat_w: null, temp_c: null, seconds_to_limit: null, assumes: [] };
  }
  const mass_kg = motor.mass_g / 1000;
  const heat_w = spec.peak_a * spec.peak_a * spec.rm_ohm;
  const limit = bindingLimit(motor, ambient_c);
  return {
    modelled: true,
    heat_w,
    temp_c: ambient_c + adiabaticRise(heat_w, mass_kg, seconds, c),
    seconds_to_limit: timeToRise(heat_w, mass_kg, limit.headroom_c, c),
    binds: limit.binds,
    limit_c: limit.limit_c,
    assumes: [
      `Each frame holds its own published peak current of ${spec.peak_a} A.`,
      "Copper loss only; iron loss needs a speed and this condition does not fix one, so the heat is an underestimate.",
      ...ASSUMES,
      "No cooling is modelled, so this is the earliest the limit can arrive.",
    ],
  };
}
