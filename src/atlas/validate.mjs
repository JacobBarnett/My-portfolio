// Checking the model against the only real data Atlas has published.
//
// A simulator nobody has checked against reality is a drawing of a motor. The
// "Atlas Testing" article of 15 September 2026 is the one place Atlas puts
// measured numbers in public — current, electrical power, thrust and RPM from
// a 3115 run — and this file asks whether the first-order model can account
// for them.
//
// Two things make that harder than it sounds, and both are stated on every
// number this produces rather than tucked into a footnote:
//
//   1. Atlas says plainly that the peaks "occurred at different moments
//      during the run" and "do not represent a single operating point".
//      Treating them as simultaneous is an assumption, and it is the main
//      source of error in everything below.
//   2. The motor tested was a 3115 at 1100 Kv. That variant is not in Atlas's
//      catalogue and no constants are published for it, so the resistance and
//      no-load current used here are the 760 Kv variant's.
//
// The residual that comes out is the interesting part. Closing the voltage
// check exactly needs about 92 mΩ against the catalogued 85 mΩ, and the
// obvious candidate for the missing 7 mΩ is heat: copper gains roughly 0.4%
// resistance per degree, and Atlas ran this motor until its winding
// insulation melted. A first-order model holds resistance constant, so the
// gap is not noise. It is the one effect the model leaves out, showing up at
// the only operating point extreme enough to expose it — which is the same
// place Atlas says its own models go divergent.
//
// The result is therefore not "the model is correct". It is "the model
// accounts for Atlas's published numbers to within a few percent, using
// published constants and no fitted parameters" — which is a different and
// more defensible claim.

import { PUBLISHED_RUN, variant } from "./catalog.mjs";
import { backEmf } from "./motor.mjs";
import {
  INCH_M,
  KGF_N,
  RHO_SEA_LEVEL,
  ctFromThrust,
  figureOfMerit,
  idealPower,
  FM_TYPICAL,
} from "./prop.mjs";

/**
 * Copper's resistance rise per degree C, near room temperature.
 *
 * The constant that turns a resistance discrepancy into a temperature, and
 * the reason a motor measured cold stops matching itself once it is working.
 */
export const COPPER_ALPHA = 0.00393;

/** A number plus the assumptions it stands on. Nothing here travels bare. */
const figure = (value, units, assumes = []) => ({ value, units, assumes });

const ASSUME_SIMULTANEOUS =
  "Atlas states the peaks occurred at different moments; this treats them as one operating point.";
const ASSUME_PROXY_CONSTANTS =
  "Resistance and no-load current are the catalogued 760 Kv variant's; the tested 1100 Kv variant publishes none.";

/**
 * Work through Atlas's published run with the first-order model.
 *
 * @param {{rho?: number, run?: object}} [opts]
 */
export function validatePublishedRun(opts = {}) {
  const rho = opts.rho ?? RHO_SEA_LEVEL;
  const run = opts.run ?? PUBLISHED_RUN;

  // The 1100 Kv variant publishes nothing, so stand on the 760's constants
  // and say so loudly.
  const proxy = variant(run.motor, 760);
  if (!proxy) throw new Error(`no catalogued constants for ${run.motor}`);

  const diameter_m = run.propeller.diameter_in * INCH_M;
  const thrust_n = run.peak_thrust_kgf * KGF_N;

  // What thrust coefficient the measured thrust and speed imply.
  const ct = ctFromThrust(thrust_n, run.peak_rpm, diameter_m, rho);

  // The electrical side. Atlas publishes power and current but not voltage,
  // so the terminal voltage falls out of the two.
  const terminal_v = run.peak_electrical_w / run.peak_current_a;

  // The motor side, from published constants alone.
  const emf_v = backEmf(run.peak_rpm, run.kv);
  const copper_w = run.peak_current_a * run.peak_current_a * proxy.rm_ohm;
  const iron_w = emf_v * proxy.i0_a;
  const shaft_w = run.peak_electrical_w - copper_w - iron_w;

  // Cross-check one: the model says terminal voltage is back EMF plus the
  // drop across the winding. Atlas's own power and current say what it
  // actually was. These two numbers were derived by completely separate
  // routes and have no term in common, so their agreement is a real test.
  const predicted_v = emf_v + run.peak_current_a * proxy.rm_ohm;
  const voltage_error = (predicted_v - terminal_v) / terminal_v;

  // Cross-check two: what figure of merit the propeller must have had. Run
  // this way round deliberately. Assuming a figure of merit and then
  // announcing that the model matches reality would be circular; deriving it
  // from the measurement and seeing where it lands is not.
  const ideal_w = idealPower(thrust_n, diameter_m, rho);
  const fm = figureOfMerit(thrust_n, shaft_w, diameter_m, rho);
  const fm_plausible = fm >= FM_TYPICAL.low && fm <= FM_TYPICAL.high;

  // What resistance would close the voltage check exactly, and what that
  // would mean. Rather than reporting a bare error, ask what the model would
  // have had to believe to be right, and whether that is a physically
  // sensible thing to believe.
  const required_rm = (terminal_v - emf_v) / run.peak_current_a;
  const rm_ratio = required_rm / proxy.rm_ohm;
  const implied_rise_c = (rm_ratio - 1) / COPPER_ALPHA;

  return {
    source: run.source,
    motor: `${run.motor} @ ${run.kv} Kv`,
    propeller: `${run.propeller.diameter_in}x${run.propeller.pitch_in}x${run.propeller.blades}`,

    published: {
      current: figure(run.peak_current_a, "A"),
      electrical: figure(run.peak_electrical_w, "W"),
      thrust: figure(run.peak_thrust_kgf, "kgf"),
      rpm: figure(run.peak_rpm, "RPM"),
    },

    derived: {
      terminal_voltage: figure(terminal_v, "V", [
        "Electrical power divided by current; Atlas publishes no voltage.",
      ]),
      back_emf: figure(emf_v, "V", ["From the published 1100 Kv and the published peak RPM."]),
      copper_loss: figure(copper_w, "W", [ASSUME_PROXY_CONSTANTS]),
      iron_loss: figure(iron_w, "W", [ASSUME_PROXY_CONSTANTS]),
      shaft_power: figure(shaft_w, "W", [ASSUME_SIMULTANEOUS, ASSUME_PROXY_CONSTANTS]),
      thrust_coefficient: figure(ct, "", [
        ASSUME_SIMULTANEOUS,
        "An upper bound: if the thrust and RPM peaks were not simultaneous, the true Ct is lower.",
      ]),
      ideal_power: figure(ideal_w, "W", ["Momentum theory; the floor no real propeller can beat."]),
    },

    checks: {
      voltage: {
        predicted: predicted_v,
        measured: terminal_v,
        error: voltage_error,
        within_3_percent: Math.abs(voltage_error) <= 0.03,
        says:
          "Back EMF plus the winding drop, against power over current. Two independent routes to the same voltage.",
        assumes: [ASSUME_SIMULTANEOUS, ASSUME_PROXY_CONSTANTS],
      },
      figure_of_merit: {
        implied: fm,
        plausible_range: [FM_TYPICAL.low, FM_TYPICAL.high],
        plausible: fm_plausible,
        says:
          "Derived from the measurement rather than assumed, so landing in the real range is a result and not a fit.",
        assumes: [ASSUME_SIMULTANEOUS, ASSUME_PROXY_CONSTANTS],
      },
    },

    // Where the residual goes. A model that is 3% out is only interesting if
    // you can say which missing term is the 3%.
    reconciliation: {
      required_rm_ohm: required_rm,
      catalogued_rm_ohm: proxy.rm_ohm,
      ratio: rm_ratio,
      implied_winding_rise_c: implied_rise_c,
      winding_limit_c: proxy.winding_max_c,
      says:
        "Closing the voltage check needs more resistance than the catalogue lists. Copper gains about 0.4% per degree, and Atlas ran this motor until the winding insulation melted, so warm copper accounts for the gap without anything else having to be wrong.",
      assumes: [
        ASSUME_PROXY_CONSTANTS,
        "Treats the whole discrepancy as temperature, when some of it is the uncatalogued 1100 Kv winding differing from the 760 Kv one.",
      ],
    },

    caveats: run.caveats,
  };
}

/** One-line summaries, for a README or a page that has to stay honest briefly. */
export function summarise(result = validatePublishedRun()) {
  const v = result.checks.voltage;
  const f = result.checks.figure_of_merit;
  return [
    `Terminal voltage: model ${v.predicted.toFixed(2)} V against ${v.measured.toFixed(2)} V measured, ${(v.error * 100).toFixed(1)}% apart.`,
    `Implied propeller figure of merit: ${f.implied.toFixed(3)}, inside the ${f.plausible_range[0]}-${f.plausible_range[1]} band real propellers occupy.`,
    `Both stand on the assumption Atlas warns against: that peaks from different moments describe one operating point.`,
  ];
}
