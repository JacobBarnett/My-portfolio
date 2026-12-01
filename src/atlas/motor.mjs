// A first-order BLDC motor, built from the three constants Atlas publishes.
//
// Kv, winding resistance and no-load current are enough to predict torque,
// current, shaft power, efficiency and heat across a motor's whole operating
// range. Atlas publishes all three for every motor in its catalogue, and
// publishes no thrust figure for any of them. That gap is why this exists.
//
// The model is first order deliberately. It assumes winding resistance does
// not rise with temperature, that no-load current does not rise with speed,
// and that the ESC actually delivers the terminal voltage it is asked for.
// Each of those is wrong, and each is wrong hardest at full throttle — the
// same place Atlas says its own models go divergent. Everything here reports
// the assumption it stands on instead of rounding the doubt away.

/**
 * The constant that ties Kv to Kt.
 *
 * A motor turning at `Kv` RPM per volt must make `60 / 2π / Kv` newton metres
 * per amp, or power would not balance across the shaft. So this is a unit
 * conversion, not a fit, and `powerBalance` in the test suite is what keeps
 * the claim honest.
 */
export const KT_PER_KV = 60 / (2 * Math.PI); // 9.5493 N·m·RPM / (A·V)

/** Nominal and fully charged volts per lithium polymer cell. */
export const CELL_NOMINAL_V = 3.7;
export const CELL_FULL_V = 4.2;

/** Radians per second from RPM. */
export const radPerSec = (rpm) => (rpm * Math.PI) / 30;

/** Newton metres per amp, from Kv in RPM per volt. */
export function torqueConstant(kv) {
  if (!(kv > 0)) throw new Error(`kv must be positive, got ${kv}`);
  return KT_PER_KV / kv;
}

/**
 * Pack voltage for a cell count.
 *
 * Atlas rates every motor in cells ("2S-6S"), not volts, so a model that wants
 * volts has to pick a charge state. Nominal is the honest default: a pack sits
 * near it for most of a flight, and quoting peak numbers at 4.2 V per cell
 * flatters the motor at exactly the operating point where this model is
 * already least trustworthy.
 */
export function packVoltage(cells, { charge = "nominal" } = {}) {
  if (!Number.isInteger(cells) || cells < 1) {
    throw new Error(`cells must be a positive integer, got ${cells}`);
  }
  return cells * (charge === "full" ? CELL_FULL_V : CELL_NOMINAL_V);
}

/** Back EMF in volts at a given speed. */
export const backEmf = (rpm, kv) => rpm / kv;

/** The speed at which back EMF cancels the supply and current falls to zero. */
export const noLoadSpeed = (kv, volts) => kv * volts;

/**
 * Current at a standstill, with nothing but winding resistance to limit it.
 *
 * This is where a datasheet's peak current rating stops being the interesting
 * number: a 2206.5 across 6S stalls at over 150 A against a 23 A rating, so
 * what protects the motor is never the rating, it is that the propeller lets
 * it spin up before the windings notice.
 */
export const stallCurrent = (volts, rm) => volts / rm;

/**
 * Everything the three constants can say about one operating point.
 *
 * Takes the speed as given rather than solving for it, because speed is set by
 * whatever the shaft is driving. `bench.mjs` pairs this with a propeller and
 * finds the speed where the two agree.
 *
 * Losses are split because they behave differently: copper loss is I²R and
 * climbs with the square of load, which is what melts windings, while the
 * no-load term covers iron and bearing drag and barely moves. A motor that is
 * inefficient because of copper loss has a thermal problem; one that is
 * inefficient because of no-load drag is simply running too lightly loaded.
 *
 * @param {number} rpm shaft speed
 * @param {number} volts terminal voltage
 * @param {{kv: number, rm_ohm: number, i0_a: number}} motor published constants
 */
export function operatingPoint(rpm, volts, motor) {
  const { kv, rm_ohm, i0_a } = motor;
  if (!(rm_ohm > 0)) throw new Error(`rm_ohm must be positive, got ${rm_ohm}`);

  const kt = torqueConstant(kv);
  const emf_v = backEmf(rpm, kv);
  const current_a = (volts - emf_v) / rm_ohm;

  // Past the no-load speed the shaft is driving the motor, not the other way
  // round, and current reverses. Reported rather than clamped: a solver that
  // lands here has been handed a propeller the motor cannot hold back, and
  // silently flooring it at zero would hide that.
  const driving = current_a >= 0;

  const torque_nm = kt * (current_a - i0_a);
  const omega = radPerSec(rpm);
  const shaft_w = torque_nm * omega;
  const electrical_w = volts * current_a;
  const copper_w = current_a * current_a * rm_ohm;
  const iron_w = emf_v * i0_a;

  // Only meaningful while the motor is actually doing work. Outside that it is
  // a ratio of two numbers that have stopped describing a motor.
  const efficiency =
    electrical_w > 0 && shaft_w > 0 ? shaft_w / electrical_w : 0;

  return {
    rpm,
    volts_v: volts,
    back_emf_v: emf_v,
    current_a,
    torque_nm,
    shaft_w,
    electrical_w,
    copper_w,
    iron_w,
    efficiency,
    driving,
  };
}

/**
 * The speed at which the motor alone can produce a given torque.
 *
 * Torque falls linearly with speed on this model, so this inverts exactly and
 * needs no search. Useful for asking what a motor could do before a propeller
 * is chosen.
 */
export function speedForTorque(torque_nm, volts, motor) {
  const { kv, rm_ohm, i0_a } = motor;
  const kt = torqueConstant(kv);
  const current_a = torque_nm / kt + i0_a;
  return kv * (volts - current_a * rm_ohm);
}

/**
 * The current a motor draws to hold a given torque, whatever the speed.
 *
 * Independent of speed on this model, which is the single most useful fact in
 * it: thrust sets torque, torque sets current, and current sets heat. Voltage
 * only decides how fast that torque is delivered.
 */
export const currentForTorque = (torque_nm, motor) =>
  torque_nm / torqueConstant(motor.kv) + motor.i0_a;
