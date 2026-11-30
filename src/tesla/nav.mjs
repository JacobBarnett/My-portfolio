// Turning a route into something you can draw.
//
// Two things need the same route in two different shapes. The map wants it in
// latitude and longitude. The driving view on the left of the screen wants it
// in metres ahead and metres to the side of wherever the car is right now,
// because that is what a windscreen shows you. Everything here is the second
// shape falling out of the first.
//
// No React, no canvas and no Leaflet, so all of it runs under `node --test`.
// That matters more here than it looks: a sign error in a bearing is a road
// that bends the wrong way, which is obvious in a picture and invisible in a
// diff.

/** Mean Earth radius, metres. */
export const EARTH_R = 6371008.8;

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

/**
 * Great-circle distance between two [lat, lon] points, in metres.
 *
 * Haversine rather than the law of cosines, because at the scale that
 * actually matters here -- consecutive points on a route, often under ten
 * metres apart -- the law of cosines loses most of its precision to
 * catastrophic cancellation and starts returning zero.
 */
export function distance(a, b) {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Initial bearing from a to b, in degrees clockwise from north. */
export function bearing(a, b) {
  const phi1 = rad(a[0]);
  const phi2 = rad(b[0]);
  const dLon = rad(b[1] - a[1]);
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** The smaller of the two ways round, in degrees, signed: + is to the right. */
export function turn(from, to) {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

/**
 * Walk a polyline once, recording how far along each point sits.
 *
 * Everything downstream asks "where am I at 412 metres?", so the cumulative
 * distances are computed once here rather than re-walked on every frame.
 */
export function measure(points) {
  const at = new Float64Array(points.length);
  for (let i = 1; i < points.length; i++) {
    at[i] = at[i - 1] + distance(points[i - 1], points[i]);
  }
  return { points, at, total: points.length ? at[points.length - 1] : 0 };
}

/** The index of the last point at or before `d`. Binary search. */
function segmentAt(route, d) {
  const { at } = route;
  let lo = 0;
  let hi = at.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (at[mid] <= d) lo = mid;
    else hi = mid - 1;
  }
  return Math.min(lo, at.length - 2);
}

/**
 * Where the car is, and which way it is pointing, `d` metres along the route.
 *
 * Interpolated linearly inside a segment. At the scale of one segment of a
 * road the difference between a straight line and a great circle is far below
 * a pixel, and the alternative costs two trigonometric calls a frame.
 */
export function positionAt(route, d) {
  const { points, at, total } = route;
  if (!points.length) return null;
  if (points.length === 1) return { lat: points[0][0], lon: points[0][1], heading: 0, index: 0 };
  const clamped = Math.max(0, Math.min(total, d));
  const i = segmentAt(route, clamped);
  const a = points[i];
  const b = points[i + 1];
  const span = at[i + 1] - at[i];
  const t = span > 0 ? (clamped - at[i]) / span : 0;
  return {
    lat: a[0] + (b[0] - a[0]) * t,
    lon: a[1] + (b[1] - a[1]) * t,
    heading: bearing(a, b),
    index: i,
  };
}

/**
 * The route ahead, in the car's own frame: +z straight ahead, +x to the right,
 * both in metres.
 *
 * This is the whole input to the driving view. A road that bends right has to
 * come back as x going positive, and the only way to be sure of that is to
 * check it against a route that is known to bend right, which the tests do.
 */
export function pathAhead(route, d, span = 140, samples = 24) {
  const here = positionAt(route, d);
  if (!here) return [];
  const cosLat = Math.cos(rad(here.lat));
  const sinH = Math.sin(rad(here.heading));
  const cosH = Math.cos(rad(here.heading));
  const out = [];
  for (let i = 0; i <= samples; i++) {
    const p = positionAt(route, d + (span * i) / samples);
    if (!p) break;
    // Flat-Earth east/north offsets. Over a hundred and forty metres the
    // curvature of the planet is worth about a millimetre.
    const east = rad(p.lon - here.lon) * cosLat * EARTH_R;
    const north = rad(p.lat - here.lat) * EARTH_R;
    out.push({
      x: east * cosH - north * sinH,
      z: north * cosH + east * sinH,
    });
  }
  return out;
}

/**
 * The two edges of a ribbon `half` metres either side of a path.
 *
 * Offsetting a polyline is the step that quietly goes wrong: take the normal
 * of each segment and the edges kink at every joint; take the normal of the
 * chord through the joint and they stay parallel, which is what a road does.
 * Both edges come back in the same order as the input so they can be walked
 * forwards and backwards to close a polygon.
 */
export function offsetPath(path, half) {
  const left = [];
  const right = [];
  for (let i = 0; i < path.length; i++) {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(path.length - 1, i + 1)];
    let dx = b.x - a.x;
    let dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    // Normal to the tangent, pointing right of travel.
    const nx = dz;
    const nz = -dx;
    left.push({ x: path[i].x - nx * half, z: path[i].z - nz * half });
    right.push({ x: path[i].x + nx * half, z: path[i].z + nz * half });
  }
  return { left, right };
}

/** Steps tagged with how far along the route each one begins. */
export function measureSteps(steps) {
  let at = 0;
  return steps.map((s) => {
    const row = { ...s, at };
    at += s.distance || 0;
    return row;
  });
}

/**
 * The manoeuvre the driver is being asked to make next.
 *
 * A step's `at` is where it begins and its `distance` is how long it runs, so
 * the instruction in force is the one whose run contains the car, and the
 * distance shown is how far to the END of it -- which is where the turn is.
 * Reading it the other way round counts down to the turn you have just made.
 */
export function nextManoeuvre(steps, d) {
  for (const s of steps) {
    const end = s.at + (s.distance || 0);
    if (end > d + 1) return { ...s, remaining: end - d };
  }
  const last = steps[steps.length - 1];
  return last ? { ...last, remaining: 0 } : null;
}

/**
 * Seconds still to run, from the part of the current step that is left plus
 * all the steps after it.
 *
 * Scaling the whole route's duration by the fraction of its length still to
 * go would be simpler and wrong: a route is not driven at one speed, and the
 * last mile of a trip that ends in a car park takes far longer than the mile
 * of motorway before it.
 */
export function remainingDuration(steps, d) {
  let left = 0;
  for (const s of steps) {
    const span = s.distance || 0;
    const end = s.at + span;
    if (end <= d) continue;
    const part = span > 0 ? Math.min(1, (end - Math.max(d, s.at)) / span) : 1;
    left += (s.duration || 0) * part;
  }
  return left;
}

/** Plain English for an OSRM manoeuvre. */
export function manoeuvreText(step) {
  if (!step) return { verb: "Continue", road: "" };
  const m = step.maneuver || {};
  const mod = m.modifier || "";
  const road = step.name || "";
  const table = {
    depart: "Head out",
    arrive: "Arrive",
    merge: "Merge",
    "on ramp": "Take the ramp",
    "off ramp": "Take the exit",
    fork: "Keep",
    "end of road": "Turn",
    roundabout: "At the roundabout",
    rotary: "At the roundabout",
    continue: "Continue",
    turn: "Turn",
    "new name": "Continue",
  };
  const side = {
    left: "left", right: "right",
    "slight left": "slight left", "slight right": "slight right",
    "sharp left": "sharp left", "sharp right": "sharp right",
    straight: "straight on", uturn: "make a U-turn",
  };
  const base = table[m.type] || "Continue";
  const where = side[mod];
  if (m.type === "arrive") return { verb: "Arrive", road };
  if (!where) return { verb: base, road };
  if (base === "Continue" || base === "Head out") return { verb: base, road };
  return { verb: `${base} ${where}`, road };
}

/** Which way the next turn goes, for the arrow. */
export function manoeuvreSide(step) {
  const mod = step?.maneuver?.modifier || "";
  if (mod.includes("left")) return "left";
  if (mod.includes("right")) return "right";
  if (mod === "uturn") return "uturn";
  return "straight";
}

/** Distance the way a car says it: feet up close, then tenths of a mile. */
export function sayDistance(metres, units = "mi") {
  if (units === "km") {
    if (metres < 950) return `${Math.max(10, Math.round(metres / 10) * 10)} m`;
    return `${(metres / 1000).toFixed(metres < 10000 ? 1 : 0)} km`;
  }
  const feet = metres * 3.280839895;
  if (feet < 1000) return `${Math.max(50, Math.round(feet / 50) * 50)} ft`;
  const miles = metres / 1609.344;
  return `${miles.toFixed(miles < 10 ? 1 : 0)} mi`;
}

/** "11 min", "1 hr 4 min". */
export function sayDuration(seconds) {
  const m = Math.max(1, Math.round(seconds / 60));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} hr ${m % 60} min`;
}

/** The clock time you would arrive at, given seconds still to run. */
export function arrivalTime(now, seconds) {
  return new Date(now.getTime() + seconds * 1000)
    .toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/* ── the driving view's camera ───────────────────────────────────────── */

/**
 * Trim a path to the part worth drawing.
 *
 * Two things ruin a road drawn straight from `pathAhead`. Samples closer
 * together than a tyre give a tangent made of rounding error, and offsetting
 * by that normal throws the kerb off to infinity. And a route that turns a
 * corner inside the look-ahead folds the ribbon back over itself, which is
 * why a junction a hundred metres away came out as a blue blob beside the
 * car. Past a certain bend there is nothing useful left to show, so the
 * drawing stops at the corner -- which is also what the car does.
 */
export function trimPath(path, maxTurnDeg = 55, minStep = 0.8) {
  if (path.length < 2) return path.slice();
  const out = [path[0]];
  let heading = null;
  let swung = 0;
  for (let i = 1; i < path.length; i++) {
    const prev = out[out.length - 1];
    const dx = path[i].x - prev.x;
    const dz = path[i].z - prev.z;
    if (Math.hypot(dx, dz) < minStep) continue;
    const h = deg(Math.atan2(dx, dz));
    if (heading !== null) {
      swung += Math.abs(turn(heading, h));
      if (swung > maxTurnDeg) break;
    }
    heading = h;
    out.push(path[i]);
  }
  return out;
}

/**
 * A pinhole projection for the view out of the windscreen.
 *
 * `z` is metres ahead, `x` metres to the right, `y` metres above the road.
 * Anything at or behind the camera comes back null rather than wrapping
 * round to the far side of the picture, which is what projecting a negative
 * z does if you let it.
 */
export function project(x, z, y, cam) {
  if (z <= cam.near) return null;
  return {
    sx: cam.width / 2 + (cam.f * x) / z,
    sy: cam.horizon + (cam.f * (cam.eye - y)) / z,
    scale: cam.f / z,
  };
}

/**
 * A camera fitted to a canvas of a given size.
 *
 * Two details decide whether this looks like a windscreen or like a mistake.
 *
 * The focal length comes from the WIDTH and a chosen horizontal field of
 * view. Scaling it by the height instead means a tall narrow panel -- which
 * is exactly the shape of the card this is drawn in -- magnifies everything
 * sideways until the car is wider than the road.
 *
 * And the camera's own height is solved for rather than chosen, from two
 * things that matter about the composition: the car sits a fixed fraction of
 * the way down the frame, and the horizon sits a fixed fraction down it too.
 * Fixing the height instead and clamping whatever came out put the car below
 * the bottom edge of a short panel, which is the one place it must never be.
 */
export function camera(width, height, opts = {}) {
  const {
    hfovDeg = 58, near = 0.6,
    anchorZ = 11, anchorAt = 0.76, horizonAt = 0.3,
    minEye = 2.2, maxEye = 16,
  } = opts;
  const f = width / 2 / Math.tan((hfovDeg * Math.PI) / 360);
  // car at anchorAt and horizon at horizonAt give f*eye/anchorZ = H*(gap)
  const want = (anchorZ * height * (anchorAt - horizonAt)) / f;
  const eye = Math.max(minEye, Math.min(maxEye, want));
  // Keeping the car anchored is the constraint that survives a clamp; the
  // horizon moves instead.
  return { width, height, eye, near, f, horizon: height * anchorAt - (f * eye) / anchorZ };
}
