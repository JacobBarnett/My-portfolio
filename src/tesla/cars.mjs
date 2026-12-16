// The three cars, as surfaces rather than as drawings of cars.
//
// Every dimension below is the published one, in metres. Overall length, width
// across the body, height, wheelbase and track come from Tesla's own specs; the
// wheel radii are worked out from the tyre size each car ships on, because a
// car whose wheels are the wrong diameter reads as wrong immediately even when
// nothing else is.
//
//               length   body w  height  wheelbase   tyre          wheel r
//   Model 3     4.720    1.880   1.441   2.875       235/45 R18    0.3343
//   Model Y     4.751    1.940   1.624   2.890       255/45 R19    0.3560
//   Cybertruck  5.683    2.199   1.791   3.638       285/65 R20    0.4393
//
// `width` is the BODY. Tesla's published widths — 1.933, 1.921, 2.199 — are
// measured across the folded mirrors, and taking them for the body is how the
// first draft of this ended up with both cars' tyres sticking out past their
// own bodywork: a Model 3 runs a 1.584 m track on 235-section tyres, so the
// outside of its tread is already 1.819 m across and the arches have to be
// wider than that. The mirrors are placed separately, and `acrossMirrors`
// below is the published figure with them extended.
//
// x runs from 0 at the front bumper to `length` at the tail. Heights are from
// the ground. No three.js in this file, so it runs under node.

import { curve, resample, lerp } from "./loft.mjs";

// How many points each part of a section is resampled to. Correspondence
// between stations is by index, so these are fixed for every car and every
// station: point 15 is the widest point of the flank from nose to tail.
export const LOWER_N = 16;
export const UPPER_N = 14;
export const HALF_N = LOWER_N + UPPER_N - 1;
export const RING_N = HALF_N * 2 - 2;
export const GLASS_N = 15;
export const GLASS_RING_N = GLASS_N * 2 - 1;

/**
 * Where the landmarks of a body section land in the texture's v axis.
 *
 * The loft writes v = j / RING_N, and j means the same place on the body at
 * every station, so a shut line drawn between `sillV` and `shoulderV` lands on
 * the door at every station it crosses. The right flank is the low band and the
 * left flank the high one, mirrored.
 */
export const V = {
  under: 2 / RING_N,
  sill: 4 / RING_N,
  flank: 9 / RING_N,
  wide: (LOWER_N - 1) / RING_N,
  shoulder: (LOWER_N + 4) / RING_N,
  crown: (LOWER_N + 9) / RING_N,
  top: (HALF_N - 1) / RING_N,
};
/** The same landmark on the far side of the car. */
export const mirrorV = (v) => 1 - v;

// ── section shapes ────────────────────────────────────────────────────────
//
// Authored once and shared, scaled per station by the plan and profile curves.
// `upper` runs from the top centreline out to the widest point, as [fraction of
// the station's half width, metres BELOW the beltline]. `lower` runs from the
// widest point down to the bottom centreline, as [fraction of half width,
// fraction of the way from the widest point down to the station's lower edge].

// The roll from the top surface out to the widest point is 0.175 m, not the
// 0.22 m it was. That number IS the shoulder: spread it over a hand's breadth
// and the car has a domed back like a pebble, because the flank never gets a
// chance to be flat before it starts turning over. Pulling it in leaves a
// crisp shoulder with a slab under it, which is what the real cars have.
const UPPER_CAR = [
  [0.000, 0.000],
  [0.450, 0.003],
  [0.720, 0.012],
  [0.865, 0.031],
  [0.935, 0.060],
  [0.972, 0.096],
  [0.993, 0.136],
  [1.000, 0.175],
];

// The last three points all sit at v = 1, which is what makes the underside
// FLAT. Running the section to a single point on the centreline instead domes
// the floor across the full 0.63 m from the widest point down, and a car with
// a domed underside and no straight run down its flank comes out looking like
// a bar of soap however right its silhouette is.
const LOWER_CAR = [
  [1.000, 0.000],
  [1.000, 0.330],
  [0.998, 0.580],
  [0.993, 0.760],
  [0.984, 0.865],
  [0.962, 0.930],
  [0.905, 0.975],
  [0.790, 1.000],
  [0.430, 1.000],
  [0.000, 1.000],
];

// The greenhouse, as [fraction of the glass half width, fraction of the way
// from the beltline up to the roof centreline]. Starts at the beltline edge,
// which is NOT on the centreline — a canopy has no floor.
// The side glass stays close to upright and turns over late. Rolling it in
// steadily from the beltline makes the cabin a bubble sitting on the car
// instead of a greenhouse with a roof rail along the top of it.
const GREEN_CAR = [
  [1.000, 0.000],
  [0.998, 0.300],
  [0.992, 0.540],
  [0.980, 0.700],
  [0.960, 0.820],
  [0.925, 0.900],
  [0.870, 0.950],
  [0.770, 0.982],
  [0.580, 0.996],
  [0.300, 1.000],
  [0.000, 1.000],
];

// The Cybertruck is all flats and bevels, so its sections are the same idea
// with the curvature taken out: long dead-straight runs, a chamfer at each end.
const UPPER_CT = [
  [0.000, 0.000],
  [0.560, 0.006],
  [0.880, 0.040],
  [0.975, 0.115],
  [1.000, 0.200],
];

const LOWER_CT = [
  [1.000, 0.000],
  [1.000, 0.700],
  [0.985, 0.830],
  [0.930, 0.930],
  [0.780, 1.000],
  [0.400, 1.000],
  [0.000, 1.000],
];

const GREEN_CT = [
  [1.000, 0.000],
  [0.994, 0.360],
  [0.978, 0.660],
  [0.940, 0.860],
  [0.860, 0.960],
  [0.540, 1.000],
  [0.000, 1.000],
];

/**
 * Spline handles tracing one wheel arch.
 *
 * An arch is a circle a little larger than the wheel, centred on the axle,
 * running down to axle height on each side where the body skirt takes over.
 * Hand-written handles do not get this right: a three-handle spike is back at
 * rocker height a hand's breadth either side of the axle, so the bodywork
 * hangs over the top half of the tyre, and even a generous hand-fitted curve
 * cuts the corner where the arch is steepest. Deriving it from the wheel it
 * has to clear makes that impossible to get wrong on any of the three cars.
 *
 * @param {number} axle     where the axle is, in metres from the nose
 * @param {number} wheelR   the wheel this arch has to clear
 * @param {number} rocker   the body's lower edge away from the arches
 * @param {number} over     arch radius as a multiple of the wheel's
 * @param {number} skirt    how fast the body drops back to the rocker
 */
function archHandles(axle, wheelR, rocker, over, skirt) {
  const r = wheelR * over;
  const at = [0.32, 0.59, 0.8, 0.92, 0.985].map((f) => f * r);
  const y = (d) => wheelR + Math.sqrt(Math.max(0, r * r - d * d));
  const out = [[axle - r - skirt, rocker]];
  for (let i = at.length - 1; i >= 0; i--) out.push([axle - at[i], y(at[i])]);
  out.push([axle, wheelR + r]);
  for (let i = 0; i < at.length; i++) out.push([axle + at[i], y(at[i])]);
  out.push([axle + r + skirt, rocker]);
  return out;
}

// ── the cars ──────────────────────────────────────────────────────────────

const SPECS = {
  model3: {
    name: "Model 3",
    badge: "Model 3",
    length: 4.72,
    width: 1.88,
    acrossMirrors: 2.089,
    height: 1.441,
    wheelbase: 2.875,
    frontAxle: 0.841,
    track: 1.584,
    wheelR: 0.3343,
    rimR: 0.2286,
    tyreW: 0.235,
    // What the car looks like from above: half width at each station.
    // A nose tapering to 0.47 m of half width over the last 14 cm is a BEAK.
    // Real bumpers are blunt — a Model 3 is still about 1.25 m across the
    // face of its own — and the snout was most of what made the front end
    // look like something else entirely.
    plan: [
      [0.00, 0.620], [0.18, 0.792], [0.45, 0.890], [0.70, 0.930],
      [0.841, 0.940], [1.20, 0.936], [1.80, 0.938], [2.90, 0.940],
      [3.716, 0.940], [4.10, 0.922], [4.40, 0.872], [4.62, 0.762],
      [4.72, 0.605],
    ],
    // The top of the painted body: bonnet, then the door shoulder, then the
    // boot lid. Where this meets the roofline the greenhouse closes.
    belt: [
      [0.00, 0.585], [0.20, 0.730], [0.50, 0.818], [0.85, 0.872],
      [1.15, 0.912], [1.38, 0.938], [1.60, 0.952], [2.20, 0.968],
      [3.00, 0.985], [3.55, 1.012], [3.80, 1.022], [4.02, 1.026],
      [4.28, 1.016], [4.52, 1.000], [4.72, 0.930],
    ],
    // The silhouette. The handles at 2.58 and either side of it set the roof
    // peak at the published 1.441 and nowhere higher.
    //
    // ONE BOW. A Model 3's roof is a single arc from the base of the
    // windscreen over the cabin and down to the trailing edge of the boot,
    // and the car is unrecognisable without it. The first version peaked
    // late, ran flat, then stepped down onto a long level boot lid, which is
    // a notchback saloon's roofline — and it read as a generic one.
    roof: [
      [0.00, 0.585], [0.20, 0.730], [0.50, 0.818], [0.85, 0.872],
      [1.15, 0.912], [1.38, 0.938], [1.80, 1.158], [2.15, 1.352],
      [2.42, 1.432], [2.58, 1.441], [2.80, 1.437], [3.15, 1.390],
      [3.55, 1.268], [3.80, 1.150], [4.02, 1.026], [4.28, 1.016],
      [4.52, 1.000], [4.72, 0.930],
    ],
    // The lower edge of the body, which is also where the arches are cut:
    // ahead of the front one, between them, behind the rear one, and the two
    // arches themselves traced from the wheels by `archHandles`.
    sill: {
      rocker: 0.245, over: 1.12, skirt: 0.04,
      front: [[0.00, 0.320], [0.26, 0.185]],
      mid: [[2.40, 0.245]],
      rear: [[4.40, 0.215], [4.72, 0.345]],
    },
    glass: [
      [1.38, 0.798], [1.75, 0.846], [2.15, 0.864], [2.95, 0.864],
      [3.45, 0.848], [3.82, 0.792], [4.02, 0.700],
    ],
    glassFrom: 1.38,
    glassTo: 4.02,
    upper: UPPER_CAR,
    lower: LOWER_CAR,
    green: GREEN_CAR,
    stations: 56,
    glassStations: 34,
    faceted: false,
    paint: { color: 0xf2f3f3, metalness: 0.06, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.045 },
    paintName: "Pearl White",
    // 18" Photon: a lot of narrow spokes paired round the rim.
    wheel: { spokes: 20, spokeW: 0.1, spokeIn: 0.3, face: 0x30343a, metal: 0xb9bec4, cap: 0x1b1d20, dish: 0.05 },
    head: { x: 0.14, y: 0.735, z: 0.40, w: 0.52, h: 0.075, taper: 0.55, tilt: -0.22 },
    tail: { x: 4.66, y: 0.955, z: 0.30, w: 0.56, h: 0.085, taper: 0.62, tilt: 0.08, bar: false },
    mirror: { x: 1.5, rise: 0.055, out: 1.0445, h: 0.1, d: 0.1 },
    shuts: [1.62, 2.34, 3.06],
    lids: [1.35, 3.95],
    handles: [1.90, 2.72],
    charge: 3.84,
    // A thin swept slash each side, high and tight into the corner.
    lights: {
      head: [{ u: [0.014, 0.092], v: [0.300, 0.340], color: "#e6eeff", inner: "#aec6e8" }],
      tail: [{ u: [0.952, 1.0], v: [0.312, 0.372], color: "#ff2416", inner: "#86100a" }],
    },
    pillars: [[0.0, 0.055, 0.36], [0.45, 0.495, 0.33], [0.8, 0.875, 0.36]],
  },

  modelY: {
    name: "Model Y",
    badge: "Model Y",
    length: 4.751,
    width: 1.94,
    acrossMirrors: 2.129,
    height: 1.624,
    wheelbase: 2.89,
    frontAxle: 0.898,
    track: 1.635,
    wheelR: 0.356,
    rimR: 0.2413,
    tyreW: 0.255,
    plan: [
      [0.00, 0.640], [0.18, 0.818], [0.45, 0.918], [0.70, 0.955],
      [0.898, 0.970], [1.25, 0.962], [1.90, 0.964], [3.00, 0.966],
      [3.788, 0.970], [4.12, 0.954], [4.45, 0.910], [4.68, 0.822],
      [4.751, 0.716],
    ],
    belt: [
      [0.00, 0.690], [0.22, 0.845], [0.52, 0.942], [0.90, 1.005],
      [1.32, 1.068], [1.72, 1.085], [2.35, 1.098], [3.10, 1.118],
      [3.75, 1.172], [4.25, 1.262], [4.55, 1.288], [4.751, 1.270],
    ],
    // Taller and more upright than a Model 3, with the peak further back and
    // the roof running almost level before the tailgate glass rakes down.
    //
    // The tail is the whole difference between the two cars. A Model Y's
    // tailgate is cut off high and nearly upright; letting the roof run on
    // down to 1.15 m gave it a saloon's tapering tail, and the car came out
    // looking like a generic rounded crossover rather than the taller
    // Model 3 it actually is.
    roof: [
      [0.00, 0.690], [0.22, 0.845], [0.52, 0.942], [0.90, 1.005],
      [1.32, 1.068], [1.78, 1.340], [2.18, 1.528], [2.52, 1.606],
      [2.90, 1.624], [3.40, 1.614], [3.78, 1.570], [4.15, 1.492],
      [4.45, 1.405], [4.65, 1.330], [4.751, 1.270],
    ],
    sill: {
      rocker: 0.295, over: 1.12, skirt: 0.04,
      front: [[0.00, 0.390], [0.30, 0.245]],
      mid: [[2.45, 0.295]],
      rear: [[4.45, 0.280], [4.751, 0.430]],
    },
    glass: [
      [1.32, 0.838], [1.72, 0.882], [2.12, 0.900], [3.05, 0.900],
      [3.65, 0.884], [4.15, 0.848], [4.55, 0.800], [4.751, 0.650],
    ],
    glassFrom: 1.32,
    glassTo: 4.751,
    upper: UPPER_CAR,
    lower: LOWER_CAR,
    green: GREEN_CAR,
    stations: 58,
    glassStations: 38,
    faceted: false,
    paint: { color: 0x1f3a68, metalness: 0.2, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.05 },
    paintName: "Deep Blue Metallic",
    // 19" Gemini: a few broad two-tone spokes rather than many thin ones.
    wheel: { spokes: 10, spokeW: 0.26, spokeIn: 0.26, face: 0x2b2e33, metal: 0xc2c7cc, cap: 0x1b1d20, dish: 0.045 },
    head: { x: 0.16, y: 0.845, z: 0.42, w: 0.54, h: 0.085, taper: 0.58, tilt: -0.2 },
    tail: { x: 4.69, y: 1.11, z: 0.33, w: 0.5, h: 0.12, taper: 0.7, tilt: 0.05, bar: false },
    mirror: { x: 1.55, rise: 0.06, out: 1.0645, h: 0.105, d: 0.105 },
    shuts: [1.66, 2.40, 3.18],
    lids: [1.32],
    handles: [1.96, 2.82],
    charge: 3.9,
    // Taller lamps than a Model 3's, and the rear ones wrap the corner.
    lights: {
      head: [{ u: [0.014, 0.09], v: [0.300, 0.340], color: "#e6eeff", inner: "#aec6e8" }],
      tail: [{ u: [0.928, 1.0], v: [0.282, 0.348], color: "#ff2416", inner: "#86100a" }],
    },
    pillars: [[0.0, 0.045, 0.36], [0.345, 0.385, 0.33], [0.63, 0.685, 0.34], [0.9, 0.96, 0.38]],
  },

  cybertruck: {
    name: "Cybertruck",
    badge: "Cybertruck",
    length: 5.683,
    width: 2.199,
    acrossMirrors: 2.413,
    height: 1.791,
    wheelbase: 3.638,
    frontAxle: 0.9,
    track: 1.829,
    wheelR: 0.4393,
    rimR: 0.254,
    tyreW: 0.285,
    // Flat slab sides for all but the last few centimetres at each end. The
    // prow is a BLADE: the real truck is 2.07 m across the face of its front
    // bumper, so tapering the nose to 1.76 m the way a car does gave it a
    // pointed snout and threw away the one thing its front end is.
    plan: [
      [0.00, 1.035], [0.18, 1.086], [0.50, 1.0995], [4.95, 1.0995],
      [5.45, 1.092], [5.683, 1.046],
    ],
    // Behind the cab the sail panels climb to meet the roof plane, so from
    // there back the top of the body IS the silhouette and the two curves run
    // together — hence the shared handles at 3.75 and beyond.
    belt: [
      [0.00, 1.1050], [0.50, 1.2233], [1.00, 1.3416], [1.28, 1.4078],
      [1.36, 1.3450], [1.70, 1.3280], [2.90, 1.3120], [3.40, 1.4000],
      [3.75, 1.6502], [4.20, 1.5757], [5.00, 1.4431], [5.683, 1.3300],
    ],
    // Two dead-straight lines meeting at the peak. The in-between handles are
    // collinear on purpose: a spline reproduces a straight line exactly when
    // its handles sit on one, and anything else rounds off the car's whole
    // reason for looking the way it does.
    // The rear ramp used to fall to 1.060 m at the tail — a 0.73 m drop that
    // is a fastback's, not a truck's, and the single reason this read as a
    // saloon with a bed cut into it. The real tailgate caps at about 1.33 m,
    // so the bed rail runs back almost level and the wedge stays a wedge.
    roof: [
      [0.00, 1.1050], [1.00, 1.3416], [2.00, 1.5781], [2.70, 1.7437],
      [2.90, 1.7910], [3.10, 1.7579], [3.75, 1.6502], [4.20, 1.5757],
      [5.00, 1.4431], [5.683, 1.3300],
    ],
    sill: {
      rocker: 0.345, over: 1.18, skirt: 0.045,
      front: [[0.00, 0.455], [0.22, 0.315]],
      mid: [[2.60, 0.345]],
      rear: [[5.25, 0.345], [5.683, 0.480]],
    },
    glass: [
      [1.28, 0.930], [1.80, 0.960], [2.60, 0.950], [3.20, 0.905],
      [3.75, 0.820],
    ],
    glassFrom: 1.28,
    glassTo: 3.75,
    upper: UPPER_CT,
    lower: LOWER_CT,
    green: GREEN_CT,
    stations: 46,
    glassStations: 24,
    faceted: true,
    // Brushed, not polished. At roughness 0.3 a flat panel this large takes
    // the whole specular lobe of the key light at once and the tonneau goes
    // solid white — the facets are perfectly flat, so every normal on one
    // agrees and the highlight has nowhere to fall off.
    paint: { color: 0x8d9398, metalness: 0.88, roughness: 0.62, clearcoat: 0.06, clearcoatRoughness: 0.6 },
    paintName: "Stainless Steel",
    wheel: { spokes: 6, spokeW: 0.42, spokeIn: 0.2, face: 0x23262a, metal: 0x9aa0a6, cap: 0x15171a, dish: 0.03 },
    // Both lamps are one bar right across the car, which is the whole point.
    head: { x: 0.06, y: 1.012, z: 0, w: 2.02, h: 0.055, taper: 1, tilt: 0, bar: true },
    tail: { x: 5.655, y: 1.085, z: 0, w: 2.0, h: 0.05, taper: 1, tilt: 0, bar: true },
    mirror: { x: 1.62, rise: 0.065, out: 1.2065, h: 0.11, d: 0.11 },
    shuts: [1.72, 2.62, 3.52],
    lids: [1.28, 4.32],
    handles: [2.2, 3.1],
    charge: 4.9,
    // One bar right across each end, which is the whole point of the thing.
    // It follows the top chamfer rather than a level line, because the body's
    // corners are lower than its centre — so a truly level bar would stop
    // four fifths of the way out, and the real one does not. Most of it lands
    // on the bumper cap, which is why the cap has to sample a sensible column
    // of the texture rather than whatever sits halfway along the car.
    lights: {
      head: [{ u: [0.0, 0.03], v: [0.282, 0.312], color: "#eef4ff", inner: "#eef4ff" }],
      tail: [{ u: [0.975, 1.0], v: [0.282, 0.312], color: "#ff2416", inner: "#ff2416" }],
    },
    pillars: [[0.0, 0.05, 0.38], [0.44, 0.49, 0.35], [0.89, 0.96, 0.4]],
  },
};

export const CAR_KEYS = ["model3", "modelY", "cybertruck"];

/**
 * Compile a spec into the curves and station builders the renderer needs.
 *
 * Pure: hand it a key, get back functions and numbers. Nothing is cached, so
 * calling it twice is two independent copies.
 */
export function car(key) {
  const sp = SPECS[key];
  if (!sp) throw new Error(`unknown car: ${key}`);

  const half = curve(sp.plan);
  const roof = curve(sp.roof);
  // The beltline and the roofline share their handles wherever the greenhouse
  // closes, but they are separate splines and a shared handle is not a shared
  // tangent: approaching the boot lid the roofline is still falling steeply
  // while the beltline has levelled off, so for the few centimetres after
  // they meet the spline puts the lid ABOVE the silhouette. Clamping says the
  // thing that is actually true — the top of the bodywork is never higher
  // than the top of the car.
  const beltRaw = curve(sp.belt);
  const belt = (x) => Math.min(beltRaw(x), roof(x));
  const sill = curve([
    ...sp.sill.front,
    ...archHandles(sp.frontAxle, sp.wheelR, sp.sill.rocker, sp.sill.over, sp.sill.skirt),
    ...sp.sill.mid,
    ...archHandles(sp.frontAxle + sp.wheelbase, sp.wheelR, sp.sill.rocker, sp.sill.over, sp.sill.skirt),
    ...sp.sill.rear,
  ]);
  const glassHalf = curve(sp.glass);

  const upper = resample(sp.upper, UPPER_N);
  const lower = resample(sp.lower, LOWER_N);
  const green = resample(sp.green, GLASS_N);
  const drop = upper[UPPER_N - 1][1];

  // The body, bottom centreline up to the top centreline.
  const bodyStation = (x) => {
    const w = half(x);
    const b = belt(x);
    const s = sill(x);
    // Over an axle the arch can rise past the widest point; keep the flank a
    // sliver tall rather than letting it invert.
    const wide = Math.max(s + 0.01, b - drop);
    const pts = [];
    for (let i = LOWER_N - 1; i >= 0; i--) {
      pts.push([lower[i][0] * w, lerp(wide, s, lower[i][1])]);
    }
    for (let i = UPPER_N - 2; i >= 0; i--) {
      pts.push([upper[i][0] * w, b - upper[i][1]]);
    }
    return pts;
  };

  /**
   * Where the body's surface actually is at the glass's own half width.
   *
   * `belt(x)` is the top of the body on the CENTRELINE, and the shoulder has
   * already dropped several centimetres by the time it reaches the narrower
   * glass. Standing the greenhouse on the beltline therefore floats it ~8 cm
   * clear of the shoulder it is supposed to land on, all the way along — which
   * is what made both cars look like a glass bubble perched on a body rather
   * than a cabin set into one, and let you see under the canopy at the back.
   */
  const shoulder = (x) => {
    const w = half(x);
    const b = belt(x);
    const zf = w === 0 ? 0 : Math.min(1, glassHalf(x) / w);
    for (let i = 1; i < UPPER_N; i++) {
      if (upper[i][0] >= zf) {
        const span = upper[i][0] - upper[i - 1][0];
        const t = span === 0 ? 0 : (zf - upper[i - 1][0]) / span;
        return b - lerp(upper[i - 1][1], upper[i][1], t);
      }
    }
    return b - upper[UPPER_N - 1][1];
  };

  // The greenhouse, from the shoulder it stands on up to the roof centreline.
  const glassStation = (x) => {
    const base = shoulder(x);
    const r = Math.max(base + 0.004, roof(x));
    const w = glassHalf(x);
    return green.map(([zf, v]) => [zf * w, lerp(base, r, v)]);
  };

  return {
    key,
    name: sp.name,
    badge: sp.badge,
    length: sp.length,
    width: sp.width,
    acrossMirrors: sp.acrossMirrors,
    height: sp.height,
    wheelbase: sp.wheelbase,
    frontAxle: sp.frontAxle,
    rearAxle: sp.frontAxle + sp.wheelbase,
    track: sp.track,
    wheelR: sp.wheelR,
    rimR: sp.rimR,
    tyreW: sp.tyreW,
    faceted: sp.faceted,
    paint: sp.paint,
    paintName: sp.paintName,
    wheel: sp.wheel,
    head: sp.head,
    tail: sp.tail,
    mirror: sp.mirror,
    shuts: sp.shuts,
    lids: sp.lids,
    handles: sp.handles,
    charge: sp.charge,
    lights: sp.lights,
    pillars: sp.pillars,
    stations: sp.stations,
    glassStations: sp.glassStations,
    glassFrom: sp.glassFrom,
    glassTo: sp.glassTo,
    half,
    belt,
    roof,
    sill,
    glassHalf,
    bodyStation,
    glassStation,
    shoulder,
  };
}

/** Name and headline numbers for each car, for the picker. */
export function summary(key) {
  const sp = SPECS[key];
  return {
    key,
    name: sp.name,
    paint: sp.paintName,
    length: sp.length,
    height: sp.height,
    wheel: `${Math.round(sp.rimR * 2 / 0.0254)}"`,
  };
}
