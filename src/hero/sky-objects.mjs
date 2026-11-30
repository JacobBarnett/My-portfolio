// The transient things in the sky: meteors, and a satellite pass.
//
// No canvas and no React in here, so the geometry can be checked in node
// against published numbers rather than against a screenshot of itself.
//
// The satellite is a real pass. An observer stands on a sphere of radius RE,
// the satellite runs a circular orbit of radius RE + h, and what the page
// draws is that geometry projected the way a flat screen projects anything:
// gnomonically, through a camera pointed at a patch of sky. Everything that
// makes a pass look like a pass falls out of that rather than being faked --
// it arcs, it slows as it nears the horizon because it is further away, it
// dims with the square of the range, it can flare, and it can wink out early
// by entering the Earth's shadow.

export const RE = 6371;             // km, Earth's mean radius
export const MU = 398600.4418;      // km^3/s^2, Earth's standard gravitational parameter

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => {
  const m = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / m, v[1] / m, v[2] / m];
};

/* ───────────────────────────── orbit ───────────────────────────── */

/** Circular orbital speed at altitude h, km/s. ISS altitude gives 7.67. */
export function orbitalSpeed(h) {
  return Math.sqrt(MU / (RE + h));
}

/** Angular rate about the Earth's centre, rad/s. */
export function meanMotion(h) {
  return orbitalSpeed(h) / (RE + h);
}

/** Track arc swept between the two horizons of an overhead pass, radians. */
export function horizonArc(h) {
  return 2 * Math.acos(RE / (RE + h));
}

/** How long that takes, seconds. ISS altitude gives about ten minutes. */
export function passDuration(h) {
  return horizonArc(h) / meanMotion(h);
}

/**
 * Where the satellite is, as a unit vector from the Earth's centre, after
 * sweeping `s` radians along its track. `thetaMin` is the pass's closest
 * geocentric approach to the observer: 0 is straight overhead.
 *
 * The track is the great circle through the closest-approach point running
 * perpendicular to the observer's meridian there, which is what makes that
 * point the closest one.
 */
export function satDirection(thetaMin, s) {
  const st = Math.sin(thetaMin);
  const ct = Math.cos(thetaMin);
  return [st * Math.cos(s), Math.sin(s), ct * Math.cos(s)];
}

/**
 * The pass as the observer sees it. The frame is the observer's own:
 * x east, y north, z up, with the observer standing at (0, 0, RE).
 */
export function topocentric(h, thetaMin, s) {
  const r = RE + h;
  const d = satDirection(thetaMin, s);
  const pos = [r * d[0], r * d[1], r * d[2]];
  const v = [pos[0], pos[1], pos[2] - RE];
  const range = Math.hypot(v[0], v[1], v[2]);
  const look = [v[0] / range, v[1] / range, v[2] / range];
  return { pos, range, look, elev: Math.asin(look[2]) };
}

/**
 * The geocentric closest approach that makes a pass culminate at a given
 * elevation. Higher passes come closer to overhead, monotonically, so a
 * bisection is enough and it is exact to a thousandth of a degree.
 */
export function thetaMinForMaxElevation(h, elevMax) {
  let lo = 0;
  let hi = Math.acos(RE / (RE + h));
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (topocentric(h, mid, 0).elev > elevMax) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Gnomonic projection -- a camera aimed at the sky, which is what a flat
 * screen is. `az` is the camera's bearing and `elev` how far up it is tilted,
 * `fov` its horizontal field of view, and `cy` where the view's centre falls
 * down the screen.
 *
 * Returns null when the satellite is behind the camera, which is also what
 * stops a pass being drawn while it is on the other side of the sky.
 */
export function project(u, az, elev, fov, W, H, cy = 0.5) {
  const ca = Math.cos(az);
  const sa = Math.sin(az);
  const ce = Math.cos(elev);
  const se = Math.sin(elev);
  const L = [sa * ce, ca * ce, se];
  const right = [ca, -sa, 0];
  const up = [-sa * se, -ca * se, ce];
  const fwd = u[0] * L[0] + u[1] * L[1] + u[2] * L[2];
  if (fwd <= 0.08) return null;
  const f = W / 2 / Math.tan(fov / 2);
  return {
    x: W / 2 + (f * (u[0] * right[0] + u[1] * right[1])) / fwd,
    y: H * cy - (f * (u[0] * up[0] + u[1] * up[1] + u[2] * up[2])) / fwd,
  };
}

/**
 * Is the satellite in the Earth's shadow? Cylindrical shadow, which ignores
 * the penumbra and the Sun's finite size but gets the thing that matters:
 * a satellite crossing a dark sky can fade out mid-pass instead of reaching
 * the far horizon, because it has flown into the Earth's own shadow.
 */
export function inShadow(pos, sunDir) {
  const along = dot(pos, sunDir);
  if (along > 0) return false;                     // still on the sunlit side
  const perp = Math.sqrt(Math.max(0, dot(pos, pos) - along * along));
  return perp < RE;
}

/** The satellite's direction of travel, as a unit vector. */
export function trackDirection(thetaMin, s) {
  const st = Math.sin(thetaMin);
  const ct = Math.cos(thetaMin);
  return unit([-st * Math.sin(s), Math.cos(s), -ct * Math.sin(s)]);
}

/**
 * The outward normal of a flat panel carried tilted off nadir, rolled about
 * the direction of travel. A panel lying flat along nadir cannot glint at a
 * ground observer at night at all: the mirror condition would need the Sun
 * below the satellite too, and that is precisely when the satellite is in the
 * Earth's shadow. The real Iridium antennas were canted about 40 degrees off
 * nadir, which is what let them throw sunlight down onto a dark ground.
 */
export function panelNormal(pos, track, tilt) {
  const nadir = unit([-pos[0], -pos[1], -pos[2]]);
  const cross = unit([
    nadir[1] * track[2] - nadir[2] * track[1],
    nadir[2] * track[0] - nadir[0] * track[2],
    nadir[0] * track[1] - nadir[1] * track[0],
  ]);
  const c = Math.cos(tilt);
  const sn = Math.sin(tilt);
  return unit([
    nadir[0] * c + cross[0] * sn,
    nadir[1] * c + cross[1] * sn,
    nadir[2] * c + cross[2] * sn,
  ]);
}

/**
 * Specular glint off that panel -- the geometry behind the old Iridium
 * flares. It is bright only where the panel's normal bisects the direction to
 * the Sun and the direction to the observer, a window a fraction of a degree
 * wide, hence the large exponent.
 */
export function flare(normal, sunDir, look, sharpness = 2200) {
  const toObserver = [-look[0], -look[1], -look[2]];
  const bisector = unit([
    sunDir[0] + toObserver[0],
    sunDir[1] + toObserver[1],
    sunDir[2] + toObserver[2],
  ]);
  return Math.pow(Math.max(0, dot(bisector, normal)), sharpness);
}

/** Inverse-square fall-off, normalised so range === h reads as 1. */
export function rangeBrightness(range, h) {
  return Math.min(1, (h / range) ** 2);
}

/* ──────────────────────────── meteors ──────────────────────────── */

// The Perseids, because they are the shower most people have actually stood
// outside for. The geocentric velocity is the published figure and is what
// makes them fast: a Perseid crosses its whole visible path in well under a
// second, which is the detail most animated skies get wrong.
export const PERSEIDS = {
  name: "Perseids",
  vGeo: 59,                 // km/s
  // Screen fractions, up and to the left. Shower meteors travel directly
  // away from their radiant, so this decides where on the page they fly: out
  // of the top left and down across the open right-hand sky, rather than
  // down into the left-hand corner where the hero's scrim is darkest and a
  // meteor is veiled almost to nothing.
  radiant: [0.14, 0.08],
};

/**
 * A shower meteor's apparent path points directly away from the radiant.
 * Returns the unit direction for a meteor appearing at (x, y), in the same
 * screen fractions the radiant is given in.
 */
export function awayFromRadiant(radiant, x, y) {
  const dx = x - radiant[0];
  const dy = y - radiant[1];
  const m = Math.hypot(dx, dy) || 1;
  return [dx / m, dy / m];
}

/**
 * Foreshortening. A meteor near the radiant is coming almost straight at you,
 * so it draws a short path; one far from the radiant shows its full length.
 * The factor is sin of the angular distance from the radiant.
 */
export function foreshorten(radiant, x, y, fov = 1.05) {
  const ang = Math.hypot(x - radiant[0], y - radiant[1]) * fov;
  return Math.sin(Math.min(Math.PI / 2, ang));
}

/**
 * A meteor's light curve over its visible path, 0 to 1.
 *
 * The peak sits late. That is not a stylistic choice: a meteor ablates harder
 * as it descends into denser air, so it goes on brightening until the body is
 * spent, then drops away quickly. A symmetrical fade in and out looks wrong
 * for the same reason a symmetrical lightning bolt would.
 */
export function lightCurve(u, peak = 0.68) {
  if (u <= 0 || u >= 1) return 0;
  return u < peak
    ? (u / peak) ** 1.8
    : ((1 - u) / (1 - peak)) ** 2.6;
}

/**
 * How much of the path behind the head is still glowing.
 *
 * It can never exceed the distance already flown. A streak longer than that
 * would reach back past the point where the meteor entered the atmosphere,
 * which is the mistake that makes an animated meteor look like a passing
 * aeroplane rather than something arriving.
 */
export function tailLength(u, len, maxFraction = 0.9) {
  const travelled = Math.max(0, Math.min(1, u)) * len;
  return Math.min(travelled, len * maxFraction);
}

/* ─────────────────────────── scheduling ────────────────────────── */

/** Small deterministic PRNG, so a sky can be replayed in a test. */
export function rng(seed) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

/**
 * Gaps between meteors. Arrivals are Poisson -- meteors do not take turns --
 * so the gap is exponential. It is drawn from a *truncated* exponential
 * rather than drawn and then clamped: clamping would pile nearly a third of
 * all gaps onto the lower bound exactly, which on screen is a third of the
 * meteors arriving on a metronome.
 */
export function nextGap(rnd, meanGap, lo = 0.35, hi = 3.2) {
  const a = Math.exp(-lo);
  const b = Math.exp(-hi);
  return -meanGap * Math.log(a - rnd() * (a - b));
}
