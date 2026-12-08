// What a thermal camera would see, and what this model can honestly put in one.
//
// Atlas recorded thermal video of the 3115 run and published it alongside the
// article this page validates against, so a thermal view is not a flourish
// here: it is the one instrument they already pointed at the problem.
//
// The hard part is not the colour map. It is that a thermal camera measures a
// temperature field and this model holds a single temperature.
//
// `thermal.mjs` is a lumped single-mass model. The winding, the stator, the
// magnets and the bell are one node at one temperature. A real camera of the
// same motor shows a gradient: the winding is hottest, the stator follows it,
// the magnets sit across an air gap from the heat and lag, and the bell is the
// coolest thing in the picture while also being the only part the camera can
// actually see.
//
// So this module renders the lump. Every part comes out the same colour,
// because every part is the same number. That looks wrong next to a real
// thermal image, and it is wrong in exactly the way the model is wrong, which
// is the reason it is drawn this way instead of being given a gradient that
// would have to be invented. `FIELD_LIMITS` carries that caveat so the
// interface can state it next to the picture rather than in a footnote.

/**
 * Ironbow, the palette every thermal camera ships with.
 *
 * Stops only. Nothing here knows about a motor, which is why it can be tested
 * on its own.
 */
const IRONBOW = [
  [0.0, [0x00, 0x00, 0x0a]],
  [0.15, [0x1b, 0x0a, 0x47]],
  [0.3, [0x52, 0x10, 0x7e]],
  [0.45, [0x9b, 0x1b, 0x6e]],
  [0.6, [0xd2, 0x38, 0x4a]],
  [0.72, [0xef, 0x6a, 0x1b]],
  [0.85, [0xfb, 0xb9, 0x00]],
  [0.94, [0xfd, 0xee, 0x88]],
  [1.0, [0xff, 0xff, 0xff]],
];

const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : Number.isFinite(t) ? t : 0);

/**
 * Palette lookup.
 *
 * @param {number} t 0 at the bottom of the scale, 1 at the top
 * @returns {{r:number, g:number, b:number}} each 0..1, which is what three.js wants
 */
export function ironbow(t) {
  const x = clamp01(t);
  let lo = IRONBOW[0];
  let hi = IRONBOW[IRONBOW.length - 1];
  for (let i = 0; i < IRONBOW.length - 1; i++) {
    if (x >= IRONBOW[i][0] && x <= IRONBOW[i + 1][0]) {
      lo = IRONBOW[i];
      hi = IRONBOW[i + 1];
      break;
    }
  }
  const span = hi[0] - lo[0];
  const k = span === 0 ? 0 : (x - lo[0]) / span;
  return {
    r: (lo[1][0] + (hi[1][0] - lo[1][0]) * k) / 255,
    g: (lo[1][1] + (hi[1][1] - lo[1][1]) * k) / 255,
    b: (lo[1][2] + (hi[1][2] - lo[1][2]) * k) / 255,
  };
}

/** The same colour as a CSS string, for the scale bar beside the viewport. */
export function ironbowCss(t) {
  const { r, g, b } = ironbow(t);
  const to = (v) => Math.round(v * 255);
  return `rgb(${to(r)}, ${to(g)}, ${to(b)})`;
}

/**
 * A CSS gradient across the whole palette, so the bar on screen and the motor
 * in the viewport are coloured by one function and cannot drift apart.
 */
export function ironbowGradient(steps = 24, direction = "to top") {
  const stops = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    stops.push(`${ironbowCss(t)} ${(t * 100).toFixed(1)}%`);
  }
  return `linear-gradient(${direction}, ${stops.join(", ")})`;
}

/**
 * The span the palette covers, and the published limits marked on it.
 *
 * A real camera auto-ranges on the scene. This one is pinned to the two
 * temperatures Atlas publishes, because the question on this page is not how
 * hot the motor looks, it is which limit it reaches and when.
 *
 * @param {{magnet_max_c:number, winding_max_c:number}} motor
 * @param {number} ambient_c
 */
export function thermalScale(motor, ambient_c) {
  const magnet = motor.magnet_max_c;
  const winding = motor.winding_max_c;
  const top = Math.max(magnet, winding);
  // A little headroom above the higher limit so the top mark is not jammed
  // into the corner of the bar.
  const max = top + (top - ambient_c) * 0.06;
  return {
    min_c: ambient_c,
    max_c: max,
    magnet_c: magnet,
    winding_c: winding,
    binds_c: Math.min(magnet, winding),
    /** Where a temperature sits on the bar, 0..1. */
    at: (temp_c) => clamp01((temp_c - ambient_c) / (max - ambient_c)),
  };
}

/**
 * What the model can and cannot put in a thermal picture.
 *
 * Surfaced in the interface next to the view. The ordering is the real
 * gradient's ordering, which the model knows the direction of and not the
 * size of, so no numbers are attached to it.
 */
export const FIELD_LIMITS = {
  uniform: true,
  reason:
    "The thermal model is one lump, so every part of this motor is at one temperature and the picture is flat.",
  real_order: ["windings", "stator", "magnets", "bell"],
  real_note:
    "A real camera of this run shows a gradient instead: the windings hottest, the stator behind them, the magnets lagging across the air gap, and the bell coolest. This model holds the direction of that gradient and not its size, so it is written here rather than drawn.",
  surface_note:
    "A camera also only ever sees the bell. The windings making the heat are inside it, which is why the recording Atlas published reads lower than the winding ever did.",
};

/**
 * The corner readout, built from the model rather than from a camera.
 *
 * Max, min and centre are the figures a thermal camera prints, and on a lumped
 * model all three are the same number. That is not a bug to paper over by
 * spreading them apart; it is the clearest statement of what the model is, so
 * the three are returned equal and `uniform` says why.
 *
 * Emissivity and standoff distance are deliberately absent. A camera prints
 * them because they are settings that change a measurement, and nothing here
 * is a measurement.
 */
export function readout(temp_c, scale) {
  return {
    max_c: temp_c,
    min_c: temp_c,
    centre_c: temp_c,
    uniform: true,
    at_limit: temp_c >= scale.binds_c,
    fraction: scale.at(temp_c),
  };
}
