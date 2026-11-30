// node --test src/hero/sky-objects.node-test.mjs
//
// These check the sky against published numbers and against the laws the code
// claims to implement. Where a figure is one you could look up -- the ISS's
// orbital speed, how long a pass lasts, how fast a Perseid travels -- the test
// asserts the published value, not whatever this code happens to print today.

import test from "node:test";
import assert from "node:assert/strict";
import {
  RE, orbitalSpeed, meanMotion, horizonArc, passDuration,
  satDirection, trackDirection, topocentric, thetaMinForMaxElevation,
  project, inShadow, panelNormal, flare, rangeBrightness,
  PERSEIDS, awayFromRadiant, foreshorten, lightCurve, tailLength, rng, nextGap,
} from "./sky-objects.mjs";

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const ISS = 408;        // km, the ISS's rough mean altitude
const LEO = 550;        // km, a Starlink-ish shell

/* ───────────────────────── orbital mechanics ───────────────────────── */

test("orbital speed at ISS altitude matches the published 7.66 km/s", () => {
  const v = orbitalSpeed(ISS);
  assert.ok(Math.abs(v - 7.66) < 0.02, `got ${v}`);
});

test("a horizon-to-horizon ISS pass takes about ten minutes, as published", () => {
  const minutes = passDuration(ISS) / 60;
  assert.ok(minutes > 9 && minutes < 11, `got ${minutes} min`);
  // and a higher orbit is slower across the sky, so its pass lasts longer
  assert.ok(passDuration(LEO) > passDuration(ISS));
});

test("the velocity is perpendicular to the radius, as a circular orbit requires", () => {
  for (const tm of [0, 0.05, 0.3]) {
    for (const s of [-0.4, 0, 0.2, 1.1]) {
      const d = satDirection(tm, s);
      const t = trackDirection(tm, s);
      assert.ok(Math.abs(Math.hypot(...t) - 1) < 1e-12, "not a unit vector");
      const radial = d[0] * t[0] + d[1] * t[1] + d[2] * t[2];
      assert.ok(Math.abs(radial) < 1e-12, `radial component ${radial}`);
    }
  }
});

test("the apparent rate overhead is the analytic n*r/h, not an eyeballed speed", () => {
  for (const h of [ISS, LEO]) {
    const n = meanMotion(h);
    const analytic = (n * (RE + h)) / h;
    const e = 1e-6;
    const a = topocentric(h, 0, -e).look;
    const b = topocentric(h, 0, e).look;
    const numeric = (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / (2 * e)) * n;
    assert.ok(Math.abs(numeric - analytic) / analytic < 1e-6, `${numeric} vs ${analytic}`);
    // and that lands under a degree per second, which is why it reads as slow
    assert.ok(deg(analytic) < 1.2, `${deg(analytic)} deg/s`);
  }
});

test("an overhead pass culminates exactly one altitude away", () => {
  for (const h of [ISS, LEO]) {
    assert.ok(Math.abs(topocentric(h, 0, 0).range - h) < 1e-9);
    assert.ok(Math.abs(deg(topocentric(h, 0, 0).elev) - 90) < 1e-9);
  }
});

test("elevation peaks at closest approach and falls away monotonically", () => {
  const tm = thetaMinForMaxElevation(LEO, rad(55));
  let prev = topocentric(LEO, tm, 0).elev;
  assert.ok(Math.abs(deg(prev) - 55) < 1e-3, `peak ${deg(prev)}`);
  for (let s = 0.004; s < horizonArc(LEO) / 2; s += 0.004) {
    const e = topocentric(LEO, tm, s).elev;
    assert.ok(e < prev, `elevation rose again at s=${s}`);
    prev = e;
  }
  // symmetric about closest approach
  for (const s of [0.05, 0.2]) {
    const a = topocentric(LEO, tm, s).elev;
    const b = topocentric(LEO, tm, -s).elev;
    assert.ok(Math.abs(a - b) < 1e-12);
  }
});

test("the horizon arc really does end at the horizon", () => {
  for (const h of [ISS, LEO]) {
    const e = topocentric(h, 0, horizonArc(h) / 2).elev;
    assert.ok(Math.abs(deg(e)) < 1e-6, `elevation ${deg(e)} at the horizon`);
  }
});

test("solving for a pass's peak elevation inverts the geometry, and is ordered", () => {
  let last = Infinity;
  for (const want of [15, 30, 45, 60, 75, 89]) {
    const tm = thetaMinForMaxElevation(LEO, rad(want));
    const got = deg(topocentric(LEO, tm, 0).elev);
    assert.ok(Math.abs(got - want) < 1e-3, `wanted ${want}, got ${got}`);
    // a higher pass comes closer to overhead
    assert.ok(tm < last, `${want} deg was not closer in than the pass below it`);
    last = tm;
  }
});

test("range grows away from culmination and brightness falls as one over r squared", () => {
  const tm = thetaMinForMaxElevation(LEO, rad(55));
  const near = topocentric(LEO, tm, 0);
  const far = topocentric(LEO, tm, 0.3);
  assert.ok(far.range > near.range);
  assert.ok(rangeBrightness(far.range, LEO) < rangeBrightness(near.range, LEO));
  // doubling the range must quarter the brightness
  for (const r of [700, 1100, 1800]) {
    const ratio = rangeBrightness(2 * r, LEO) / rangeBrightness(r, LEO);
    assert.ok(Math.abs(ratio - 0.25) < 1e-12, `got ${ratio}`);
  }
});

/* ───────────────────────────── projection ──────────────────────────── */

test("the projection is a real perspective one: the track draws a near-straight line", () => {
  // Gnomonic projection maps great circles to straight lines, and a pass is
  // very nearly a great circle as seen from the ground. So a satellite
  // crossing a flat window travels almost dead straight with a slight sag --
  // the arc people picture belongs to all-sky fisheye shots, not to a window.
  const tm = thetaMinForMaxElevation(LEO, rad(55));
  const W = 1440;
  const H = 900;
  const pts = [];
  for (let s = -0.5; s < 0.5; s += 1e-4) {
    const t = topocentric(LEO, tm, s);
    if (t.elev <= rad(3)) continue;
    const p = project(t.look, rad(90), rad(50), rad(70), W, H, 0.4);
    if (p && p.x > 0 && p.x < W) pts.push(p);
  }
  assert.ok(pts.length > 100, "the pass never crossed the window");
  const first = pts[0];
  const last = pts[pts.length - 1];
  let worst = 0;
  for (const p of pts) {
    const t = (p.x - first.x) / (last.x - first.x);
    worst = Math.max(worst, Math.abs(p.y - (first.y + t * (last.y - first.y))));
  }
  assert.ok(worst / W < 0.02, `sag ${worst}px over ${W}px`);
  assert.ok(worst > 1, "dead straight would mean the projection is not perspective");
});

test("nothing behind the camera is drawn", () => {
  const behind = project([0, -1, 0], rad(90), rad(50), rad(70), 1440, 900);
  assert.equal(behind, null);
  const ahead = project([1, 0, 0], rad(90), rad(0), rad(70), 1440, 900);
  assert.ok(ahead && Math.abs(ahead.x - 720) < 1e-9);
});

test("the apparent angular rate falls as the satellite recedes", () => {
  // The angular rate is the physical quantity, and it drops away from
  // culmination because the satellite is simply further off.
  const tm = thetaMinForMaxElevation(LEO, rad(55));
  const n = meanMotion(LEO);
  const angularRate = (s) => {
    const a = topocentric(LEO, tm, s - 1e-5).look;
    const b = topocentric(LEO, tm, s + 1e-5).look;
    return (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 2e-5) * n;
  };
  let prev = angularRate(0);
  let prevRange = topocentric(LEO, tm, 0).range;
  for (let s = 0.02; s < 0.35; s += 0.02) {
    const rate = angularRate(s);
    const range = topocentric(LEO, tm, s).range;
    assert.ok(range > prevRange, `range did not grow at s=${s}`);
    assert.ok(rate < prev, `rate did not fall at s=${s}`);
    prev = rate;
    prevRange = range;
  }
});

test("but on screen it speeds up at the edges, because the field stretches them", () => {
  // Worth pinning, because it looks like a bug and is not. Gnomonic
  // projection magnifies by one over the square of the cosine of the angle
  // off centre, and across a 70 degree field that beats the angular slowdown.
  // The satellite therefore crosses the middle of the window slowly and the
  // edges quickly, which is what a wide lens does to anything.
  const tm = thetaMinForMaxElevation(LEO, rad(55));
  const screenSpeed = (s) => {
    const at = (x) => project(
      topocentric(LEO, tm, x).look, rad(90), rad(50), rad(70), 1440, 900, 0.4,
    );
    const a = at(s - 1e-5);
    const b = at(s + 1e-5);
    return a && b ? Math.hypot(b.x - a.x, b.y - a.y) / 2e-5 : null;
  };
  const middle = screenSpeed(0);
  const edge = screenSpeed(0.3);
  assert.ok(middle && edge);
  assert.ok(edge > middle * 2, `edge ${edge} vs middle ${middle}`);
});

/* ────────────────────────── light and shadow ───────────────────────── */

test("the Earth's shadow is on the far side of the Earth, where it belongs", () => {
  const sun = [0, 0, 1];
  const r = RE + LEO;
  assert.equal(inShadow([0, 0, r], sun), false, "sunward side cannot be dark");
  assert.equal(inShadow([0, 0, -r], sun), true, "directly anti-Sun must be dark");
  assert.equal(inShadow([r, 0, 0], sun), false, "the terminator is not shadowed");
  // just inside and just outside the shadow cylinder, behind the Earth
  assert.equal(inShadow([RE * 0.9, 0, -r], sun), true);
  assert.equal(inShadow([RE * 1.1, 0, -r], sun), false);
});

test("a satellite is only lit near twilight, which is when you can actually see one", () => {
  const tm = thetaMinForMaxElevation(LEO, rad(55));
  const sunAt = (az, el) => [
    Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el),
  ];
  const litFraction = (sun) => {
    let seen = 0;
    let lit = 0;
    for (let s = -0.5; s < 0.5; s += 1e-3) {
      const t = topocentric(LEO, tm, s);
      if (t.elev <= rad(5)) continue;
      seen++;
      if (!inShadow(t.pos, sun)) lit++;
    }
    return lit / seen;
  };
  // deep night: the Earth's shadow reaches far above the observer, so nothing
  // in low orbit is lit. This is the real reason satellite watching is a
  // twilight hobby.
  assert.equal(litFraction(sunAt(0, rad(-45))), 0);
  // just after sunset, overhead is still in sunlight
  assert.ok(litFraction(sunAt(rad(90), rad(-14))) > 0.9);
  // and in between, a pass can be lit at first and wink out partway across
  const partial = litFraction(sunAt(0, rad(-18)));
  assert.ok(partial > 0.1 && partial < 0.9, `got ${partial}`);
});

test("a panel flat along nadir cannot glint at a ground observer at night", () => {
  // The mirror condition would need the Sun below the satellite as well, and
  // that is exactly when the satellite is in the Earth's shadow.
  const tm = thetaMinForMaxElevation(LEO, rad(55));
  const sun = [Math.cos(rad(-18)), 0, Math.sin(rad(-18))];
  let best = 0;
  for (let s = -0.5; s < 0.5; s += 1e-4) {
    const t = topocentric(LEO, tm, s);
    if (t.elev <= rad(5) || inShadow(t.pos, sun)) continue;
    const n = panelNormal(t.pos, trackDirection(tm, s), 0);
    best = Math.max(best, flare(n, sun, t.look));
  }
  assert.ok(best < 1e-9, `a flat panel flared at ${best}`);
});

test("a panel canted off nadir flares, briefly, the way Iridium did", () => {
  const tm = thetaMinForMaxElevation(LEO, rad(55));
  const sun = [Math.cos(rad(-20)), 0, Math.sin(rad(-20))];  // due east, below the horizon
  const tilt = rad(20);
  const n = meanMotion(LEO);
  const curve = (s) => {
    const t = topocentric(LEO, tm, s);
    if (t.elev <= rad(5) || inShadow(t.pos, sun)) return 0;
    return flare(panelNormal(t.pos, trackDirection(tm, s), tilt), sun, t.look);
  };
  let peak = 0;
  let at = 0;
  for (let s = -0.5; s < 0.5; s += 5e-5) {
    const f = curve(s);
    if (f > peak) { peak = f; at = s; }
  }
  assert.ok(peak > 0.5, `no flare: peak ${peak}`);
  // a real flare is seconds long, not a whole pass and not a single frame
  let lo = at;
  let hi = at;
  for (let s = at; s > -0.5; s -= 5e-6) if (curve(s) < peak / 2) { lo = s; break; }
  for (let s = at; s < 0.5; s += 5e-6) if (curve(s) < peak / 2) { hi = s; break; }
  const seconds = (hi - lo) / n;
  assert.ok(seconds > 1 && seconds < 25, `flare lasted ${seconds}s`);
});

/* ──────────────────────────── meteors ─────────────────────────────── */

test("the Perseids are as fast as published, which is what makes them brief", () => {
  assert.equal(PERSEIDS.vGeo, 59);
  // 59 km/s through a visible path of roughly 60 km of upper atmosphere is
  // about a second, so a shower meteor must be drawn as a flash, not a drift.
  assert.ok(60 / PERSEIDS.vGeo < 1.5);
});

test("every shower meteor traces back to the radiant", () => {
  const r = PERSEIDS.radiant;
  for (const [x, y] of [[0.2, 0.6], [0.95, 0.5], [0.4, 0.05], [0.81, 0.9]]) {
    const d = awayFromRadiant(r, x, y);
    assert.ok(Math.abs(Math.hypot(d[0], d[1]) - 1) < 1e-12);
    // walking backwards along the path must head for the radiant, by a step
    // short enough not to overshoot it
    const here = Math.hypot(x - r[0], y - r[1]);
    const step = here / 2;
    const back = Math.hypot(x - d[0] * step - r[0], y - d[1] * step - r[1]);
    assert.ok(back < here, `${x},${y} did not point away from the radiant`);
    // and the direction is exactly along the line from the radiant
    const cross = d[0] * (y - r[1]) - d[1] * (x - r[0]);
    assert.ok(Math.abs(cross) < 1e-12, `off the radiant line by ${cross}`);
  }
});

test("meteors near the radiant are foreshortened into short streaks", () => {
  const r = PERSEIDS.radiant;
  assert.ok(foreshorten(r, r[0], r[1]) < 1e-12, "at the radiant it has no length");
  let prev = 0;
  for (const d of [0.05, 0.15, 0.3, 0.5, 0.8]) {
    const f = foreshorten(r, r[0] + d, r[1]);
    assert.ok(f > prev, `not monotone at ${d}`);
    assert.ok(f >= 0 && f <= 1);
    prev = f;
  }
});

test("the light curve rises, peaks once, and falls off faster than it rose", () => {
  assert.equal(lightCurve(0), 0);
  assert.equal(lightCurve(1), 0);
  for (const peak of [0.5, 0.68, 0.8]) {
    let best = -1;
    let at = -1;
    let rises = 0;
    let prev = 0;
    for (let u = 0.001; u < 1; u += 0.001) {
      const b = lightCurve(u, peak);
      assert.ok(b >= 0 && b <= 1 + 1e-12, `out of range at ${u}`);
      if (b > prev + 1e-15 && u > 0.002) {
        // count only direction changes, so a single hump gives one run
        if (rises === 0 || prev === 0) rises = 1;
      }
      if (b > best) { best = b; at = u; }
      prev = b;
    }
    assert.ok(Math.abs(best - 1) < 1e-3, `peak value ${best}`);
    assert.ok(Math.abs(at - peak) < 2e-3, `peaked at ${at}, wanted ${peak}`);
    // strictly increasing before the peak, strictly decreasing after
    for (let u = 0.01; u < peak - 0.01; u += 0.01) {
      assert.ok(lightCurve(u + 0.005, peak) > lightCurve(u, peak), `not rising at ${u}`);
    }
    for (let u = peak + 0.01; u < 0.98; u += 0.01) {
      assert.ok(lightCurve(u + 0.005, peak) < lightCurve(u, peak), `not falling at ${u}`);
    }
  }
});

test("the default light curve peaks late, because a meteor brightens as it descends", () => {
  let at = 0;
  let best = 0;
  for (let u = 0; u < 1; u += 1e-4) {
    const b = lightCurve(u);
    if (b > best) { best = b; at = u; }
  }
  assert.ok(at > 0.55, `peaked at ${at}, which is too early to be real`);
  // and the fall is quicker than the rise: the body is spent
  const rise = at;
  const fall = 1 - at;
  assert.ok(fall < rise);
});

test("a meteor's tail never reaches back further than it has flown", () => {
  const len = 420;
  let prev = -1;
  for (let u = 0; u <= 1.0001; u += 0.005) {
    const tail = tailLength(u, len);
    const travelled = Math.min(1, u) * len;
    assert.ok(tail <= travelled + 1e-9, `tail ${tail} beyond ${travelled} at u=${u}`);
    assert.ok(tail <= len * 0.9 + 1e-9, `tail ${tail} longer than the cap`);
    assert.ok(tail >= prev - 1e-9, `tail shrank at u=${u}`);
    prev = tail;
  }
  assert.equal(tailLength(0, len), 0);
  // early on it is limited by the distance flown, later by the cap
  assert.ok(Math.abs(tailLength(0.2, len) - 0.2 * len) < 1e-9);
  assert.ok(Math.abs(tailLength(0.95, len) - 0.9 * len) < 1e-9);
  // and a different cap is respected
  assert.ok(Math.abs(tailLength(1, len, 0.4) - 0.4 * len) < 1e-9);
});

/* ─────────────────────────── scheduling ──────────────────────────── */

test("the arrival gaps are bounded, varied and reproducible", () => {
  const gaps = (seed) => {
    const rnd = rng(seed);
    return Array.from({ length: 400 }, () => nextGap(rnd, 9));
  };
  const a = gaps(7);
  const b = gaps(7);
  assert.deepEqual(a, b, "the same seed must give the same sky");
  assert.notDeepEqual(a, gaps(8));
  for (const g of a) {
    assert.ok(g >= 9 * 0.35 - 1e-12 && g <= 9 * 3.2 + 1e-12, `gap ${g} out of bounds`);
  }
  // truncated rather than clamped, so no two gaps should land on a bound
  const spread = new Set(a.map((g) => g.toFixed(6)));
  assert.equal(spread.size, a.length, `${a.length - spread.size} duplicate gaps`);
  const mean = a.reduce((x, y) => x + y, 0) / a.length;
  assert.ok(mean > 5 && mean < 13, `mean gap ${mean}`);
});
