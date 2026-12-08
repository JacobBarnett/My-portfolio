// Where the heat actually is, rather than one number for the whole motor.
//
// `thermal.mjs` holds the motor as a single mass. That is the right model for
// quoting a time to a limit, because it needs nothing but published mass and
// a specific heat, and it is the model every figure elsewhere on this page is
// computed from. It cannot answer "which part is hot", because it has one
// part.
//
// This is four nodes: the windings, the stator they sit in, the magnets, and
// the bell that carries them. It exists so the thermal view can show a
// distribution instead of a silhouette.
//
// Everything here is derived from geometry Atlas publishes, plus textbook
// material constants, plus three interface conductances that nobody
// publishes and which are marked as estimates wherever they are used.
//
// ── The result disagrees with the lump, and the disagreement is the point ──
//
// In an outrunner the magnets sit across the air gap from the only thing
// making heat. Air is a poor conductor and the gap is a quarter of a
// millimetre, so the windings run far hotter than the magnets ever do. The
// lumped model cannot see that, because it forces one temperature, and so it
// concludes the magnets reach their 150 C limit first.
//
// This model concludes the winding reaches its 180 C limit first, by a wide
// margin, and it stays that way across every cooling and gap-mixing
// assumption tried.
//
// Atlas's own published run is the tie-breaker: they ran a 3115 until *the
// winding insulation melted*. The distributed model predicts their failure.
// The lumped model predicts a different one.

import { SPECIFIC_HEAT } from "./thermal.mjs";
import { geometryOf } from "./anatomy.mjs";
import { PUBLISHED_RUN, PUBLISHED_THERMAL, motorById } from "./catalog.mjs";

/** Thermal conductivity, W/(m·K). Textbook values for the materials named. */
const K = {
  air: 0.026,
  /** Impregnated slot: varnish, liner and the air left in the bundle. */
  slot: 0.30,
  steel: 25,
};

/** Interface thicknesses and contacts that no datasheet gives. */
const SLOT_LINER_M = 0.0003;
/** Magnet to back iron to bell: bonded metal, short, so barely a resistance. */
const G_MAGNET_BELL = 5.0;
/** Stator through its own mount into whatever the motor is bolted to. */
const G_STATOR_BASE = 0.9;

/** Kinematic viscosity of air, m²/s, for the rotating gap. */
const NU_AIR = 1.5e-5;

/**
 * How much better a spinning gap carries heat than a still one.
 *
 * Below the critical Taylor number the gap is just a layer of still air.
 * Above it the flow breaks into vortices and mixes. Both the number and the
 * correlation are standard, and the speed comes from the solver rather than
 * from a guess, so this is the one interface figure here that is not an
 * estimate.
 */
export function gapMixing(rpm, rotor_r_m, gap_m) {
  const w = (rpm * 2 * Math.PI) / 60;
  const Ta = (w * w * rotor_r_m * Math.pow(gap_m, 3)) / (NU_AIR * NU_AIR);
  if (!(Ta > 1700)) return { Ta: Math.max(0, Ta), Nu: 1, mixing: false };
  return { Ta, Nu: Math.max(1, 0.409 * Math.pow(Ta, 0.241)), mixing: true };
}

const mm = (v) => v / 1000;

/**
 * The four nodes, their masses and the conductances between them.
 *
 * Masses are split by geometry and then closed against the published total,
 * so the four always add up to the mass Atlas prints rather than to whatever
 * the density estimates happened to produce.
 */
export function networkOf(motor, rpm = 0) {
  const g = geometryOf(motor);
  const stack = mm(motor.stator_stack_mm);
  const statorR = mm(g.statorR);
  const gap = mm(g.gap);

  const a_gap = Math.PI * mm(motor.stator_diameter_mm) * stack;
  const tooth = mm(g.statorR - g.yokeR);
  const a_slot = motor.slots * 2 * tooth * stack;

  const mix = gapMixing(rpm, statorR, gap);

  // Volumes, for splitting the published mass. Rough, and they only ever set
  // the ratio: the total is pinned to the catalogue below.
  //
  // The wound annulus is part tooth and part slot, and the slot is part
  // copper and part air. Neither split is published, so both are stated:
  // slots take 45% of the annulus and copper fills 40% of a slot. Those two
  // decide how much of the motor's mass is treated as winding, which is what
  // sets how fast the winding heats.
  const SLOT_FRACTION = 0.45;
  const COPPER_FILL = 0.40;
  const annulus = Math.PI * (statorR * statorR - mm(g.boreR) * mm(g.boreR)) * stack;
  const v_slot = annulus * SLOT_FRACTION;
  const v_wind = v_slot * COPPER_FILL;
  const v_stator = annulus - v_slot;
  const v_mag = Math.PI * (mm(g.magOut) ** 2 - mm(g.magIn) ** 2) * stack;
  const v_bell = Math.PI * (mm(g.R) ** 2 - mm(g.magOut) ** 2) * mm(motor.height_mm);

  const raw = {
    windings: v_wind * 8960,
    stator: v_stator * 7650,
    magnets: v_mag * 7500,
    bell: v_bell * 2700,
  };
  const sum = raw.windings + raw.stator + raw.magnets + raw.bell;
  const total = motor.mass_g / 1000;
  const mass = Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k, (v / sum) * total]),
  );

  return {
    mass,
    total_kg: total,
    /** Windings into the stator, through the liner and varnish. Estimated. */
    g_wind_stator: (K.slot * a_slot) / SLOT_LINER_M,
    /** Stator across the air gap to the magnets. Derived, plus mixing. */
    g_stator_magnet: (K.air * mix.Nu * a_gap) / gap,
    g_magnet_bell: G_MAGNET_BELL,
    g_stator_base: G_STATOR_BASE,
    mix,
    assumes: [
      "Four nodes: windings, stator, magnets, bell. A real motor is a continuum.",
      `Slot conductance assumes ${K.slot} W/(m·K) through ${SLOT_LINER_M * 1000} mm of liner and varnish; nobody publishes it, and it sets how hot the winding reads.`,
      `Air gap carries heat by conduction enhanced ${mix.Nu.toFixed(2)}x by rotation at Taylor ${Math.round(mix.Ta)}.`,
      `Magnet to bell is taken as ${G_MAGNET_BELL} W/K of bonded metal, and stator to mount as ${G_STATOR_BASE} W/K.`,
      "Slots are taken as 45% of the wound annulus and copper as 40% of a slot; neither is published.",
      "Node masses are split by geometry and then scaled so the four add up to the published mass.",
    ],
  };
}

/** Everything at ambient. */
export const atAmbient = (ambient_c) => ({
  windings: ambient_c,
  stator: ambient_c,
  magnets: ambient_c,
  bell: ambient_c,
});

/**
 * Advance the four nodes by one step.
 *
 * Copper loss lands in the windings and iron loss in the stator, which is
 * where each is actually made. Only the bell and the mount see ambient.
 */
export function stepNetwork(T, { net, copper_w, iron_w, ambient_c, hA, dt_s, c = SPECIFIC_HEAT }) {
  const q_ws = net.g_wind_stator * (T.windings - T.stator);
  const q_sm = net.g_stator_magnet * (T.stator - T.magnets);
  const q_mb = net.g_magnet_bell * (T.magnets - T.bell);
  const q_sa = net.g_stator_base * (T.stator - ambient_c);
  const q_ba = (hA ?? 0) * (T.bell - ambient_c);

  const step = (temp, netW, kg) => {
    const capacity = kg * c;
    if (!(capacity > 0)) return temp;
    return Math.max(ambient_c, temp + (netW * dt_s) / capacity);
  };

  return {
    windings: step(T.windings, copper_w - q_ws, net.mass.windings),
    stator: step(T.stator, iron_w + q_ws - q_sm - q_sa, net.mass.stator),
    magnets: step(T.magnets, q_sm - q_mb, net.mass.magnets),
    bell: step(T.bell, q_mb - q_ba, net.mass.bell),
  };
}

/** Which published limit this distribution runs into first. */
export function networkBinds(T, motor) {
  const w = T.windings / motor.winding_max_c;
  const m = T.magnets / motor.magnet_max_c;
  return {
    binds: w >= m ? "winding" : "magnet",
    winding_frac: w,
    magnet_frac: m,
    spread_c: T.windings - T.bell,
  };
}

/**
 * The network, pointed at Atlas's own infrared recording of the run.
 *
 * This is a check and not a calibration. Nothing above is tuned to the
 * figures below; the conductances come from geometry and the constants are
 * textbook, and then the result is compared with what their camera saw.
 *
 * The honest outcome is that it does not agree. The model runs about twice
 * as hot as the hottest pixel they recorded, and raising the one conductance
 * that could explain it does not close the gap either: with the winding
 * welded thermally to the stator the peak still lands near 230 C against a
 * measured 198.5 C.
 *
 * Two things keep that from being a refutation. A camera reads surfaces, so
 * the winding really was hotter than 198.5 C, and the insulation melting
 * says it passed 180 C. And the current profile here is a staircase inferred
 * from one sentence in their article, not a log. What the comparison does
 * establish is that the slot conductance assumed above is far too low, which
 * is exactly the figure flagged as the weakest input.
 */
export function checkAgainstRecording({ slot_multiplier = 1, hA = 0.6 } = {}) {
  const motor = motorById(PUBLISHED_THERMAL.motor);
  const measured = PUBLISHED_THERMAL;
  const R_ohm = motor.variants.find((v) => v.rm_ohm != null)?.rm_ohm ?? null;
  if (R_ohm == null) return { modelled: false };

  const base = networkOf(motor, PUBLISHED_RUN.peak_rpm);
  const net = { ...base, g_wind_stator: base.g_wind_stator * slot_multiplier };
  const amb = measured.ambient_c;
  const A = PUBLISHED_RUN.full_command_from_s;
  const B = PUBLISHED_RUN.full_command_to_s;

  // A staircase inferred from "stepped from 25% to 100%", with full command
  // held over the window their article names. Current on a propeller follows
  // throttle squared, because torque follows speed squared.
  const throttle = (t) => {
    if (t >= A && t <= B) return 1;
    if (t > B) return 0;
    return [0.25, 0.5, 0.75][Math.min(2, Math.floor(t / (A / 3)))];
  };

  let T = atAmbient(amb);
  let peak = amb;
  let peak_at = 0;
  const dt = 1 / 240;
  for (let t = 0; t < measured.duration_s; t += dt) {
    const I = PUBLISHED_RUN.peak_current_a * Math.pow(throttle(t), 2);
    const copper_w = I * I * R_ohm;
    T = stepNetwork(T, { net, copper_w, iron_w: copper_w * 0.06, ambient_c: amb, hA, dt_s: dt });
    if (T.windings > peak) {
      peak = T.windings;
      peak_at = t;
    }
  }
  return {
    modelled: true,
    predicted_peak_c: peak,
    predicted_at_s: peak_at,
    measured_peak_c: measured.peak_max_c,
    ratio: peak / measured.peak_max_c,
    note: "The measurement is a surface; the winding was hotter than it.",
    assumes: [
      ...net.assumes,
      "Current follows throttle squared on a propeller load, stepped the way the article describes.",
      `Winding resistance is the catalogued ${R_ohm} ohm, though the tested variant's constants are not published.`,
    ],
  };
}
