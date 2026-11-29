import test from "node:test";
import assert from "node:assert/strict";
import { icosphere, computeNormals } from "./icosphere.mjs";
import { makeNoise3, fbm, ridged, craterProfile, makeCraters, sculpt } from "./shape.mjs";

test("the icosphere is uniform, welded and unit length", () => {
  for (const d of [0, 2, 4, 5]) {
    const s = icosphere(d);
    // Euler for a subdivided icosahedron. If midpoints were not shared the
    // count would be three per triangle instead, which is the bug that leaves
    // the mesh unwelded and shades every edge as a crack.
    assert.equal(s.count, 10 * 4 ** d + 2, `detail ${d} vertex count`);
    assert.equal(s.indices.length / 3, 20 * 4 ** d, `detail ${d} triangle count`);
    for (let i = 0; i < s.count; i++) {
      const l = Math.hypot(s.positions[i * 3], s.positions[i * 3 + 1], s.positions[i * 3 + 2]);
      assert.ok(Math.abs(l - 1) < 1e-6, `vertex ${i} is not on the unit sphere`);
    }
  }
});

test("triangles wind consistently, so normals face outward", () => {
  const s = icosphere(3);
  const n = computeNormals(s.positions, s.indices);
  for (let i = 0; i < s.count; i++) {
    const dot =
      n[i * 3] * s.positions[i * 3] +
      n[i * 3 + 1] * s.positions[i * 3 + 1] +
      n[i * 3 + 2] * s.positions[i * 3 + 2];
    assert.ok(dot > 0.99, `vertex ${i} normal points inward (dot ${dot})`);
  }
});

test("perlin noise is centred, bounded and smooth", () => {
  const n = makeNoise3(12345);
  let lo = Infinity;
  let hi = -Infinity;
  let sum = 0;
  const N = 40000;
  for (let i = 0; i < N; i++) {
    const v = n(Math.random() * 60 - 30, Math.random() * 60 - 30, Math.random() * 60 - 30);
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
    sum += v;
  }
  assert.ok(lo > -1.01 && hi < 1.01, `range ${lo} .. ${hi} escaped [-1,1]`);
  assert.ok(Math.abs(sum / N) < 0.02, `mean ${sum / N} is not centred`);

  // Smooth means nearby samples are nearby values. White noise, which is what
  // the old rock used for roughness, fails this badly.
  let worst = 0;
  for (let i = 0; i < 2000; i++) {
    const x = Math.random() * 20;
    const y = Math.random() * 20;
    const z = Math.random() * 20;
    worst = Math.max(worst, Math.abs(n(x, y, z) - n(x + 0.004, y, z)));
  }
  assert.ok(worst < 0.02, `a 0.004 step changed the value by ${worst}`);
});

test("fbm octaves cannot land on the lattice", () => {
  // Perlin is exactly zero at integer coordinates. If any octave stays aligned
  // the grid shows through as flat spots, so lattice points must not be
  // systematically quieter than the space between them.
  const n = makeNoise3(7);
  let on = 0;
  let off = 0;
  for (let i = 1; i <= 1500; i++) {
    on += Math.abs(fbm(n, i, i + 3, i + 7, 5));
    off += Math.abs(fbm(n, i + 0.5, i + 3.5, i + 7.5, 5));
  }
  const ratio = on / off;
  assert.ok(ratio > 0.8 && ratio < 1.25, `lattice/off-lattice energy ratio was ${ratio}`);
});

test("ridged noise stays positive and bounded", () => {
  const n = makeNoise3(3);
  for (let i = 0; i < 5000; i++) {
    const v = ridged(n, Math.random() * 30, Math.random() * 30, Math.random() * 30);
    assert.ok(v >= 0 && v <= 1.01, `ridged returned ${v}`);
  }
});

test("the crater profile is a bowl with a rim, and closes", () => {
  assert.equal(craterProfile(0), -1);
  assert.ok(craterProfile(0.4) < 0, "still inside the bowl");
  assert.ok(craterProfile(1.0) > 0, "the rim stands above the surface");
  assert.equal(craterProfile(1.5), 0, "no effect beyond the rim");
  // It has to reach zero by the time it stops, or every crater leaves a step
  // in the surface at its edge.
  assert.ok(Math.abs(craterProfile(1.179)) < 0.02, "the rim does not ease out");
  let prev = craterProfile(0);
  for (let u = 0; u <= 1.4; u += 0.002) {
    const v = craterProfile(u);
    assert.ok(Math.abs(v - prev) < 0.05, `profile jumps at u=${u}`);
    prev = v;
  }
});

test("craters are spread evenly over the sphere, not bunched at the poles", () => {
  const craters = makeCraters(99, 4000, 0.3);
  // For a uniform spread, z is uniform on [-1,1], so each third of the z range
  // holds about a third of them. Sampling an angle instead of z is the classic
  // error and piles them at both poles.
  const bands = [0, 0, 0];
  for (const c of craters) {
    bands[Math.min(2, Math.floor(((c.cz + 1) / 2) * 3))]++;
    assert.ok(Math.abs(Math.hypot(c.cx, c.cy, c.cz) - 1) < 1e-9, "centre is off the sphere");
  }
  for (const b of bands) {
    assert.ok(Math.abs(b / craters.length - 1 / 3) < 0.04, `bands uneven: ${bands.join(", ")}`);
  }
  // Power law: the distribution has to lean hard toward small craters, the way
  // every real cratered surface does. Stated as skew rather than as a count
  // under some fixed radius, which only ever encodes the exponent back at
  // itself.
  const radii = craters.map((c) => c.radius).sort((a, b) => a - b);
  const biggest = radii[radii.length - 1];
  const median = radii[Math.floor(radii.length / 2)];
  assert.ok(median < 0.4 * biggest, `median ${median.toFixed(3)} is not small against ${biggest.toFixed(3)}`);
  const belowHalf = radii.filter((r) => r < biggest / 2).length / radii.length;
  assert.ok(belowHalf > 0.6, `only ${(belowHalf * 100).toFixed(0)}% are under half the largest`);
});

test("the same seed always gives the same rock, and different seeds do not", () => {
  const run = (seed) => {
    const s = icosphere(3);
    sculpt(s.positions, s.count, { seed });
    return s.positions;
  };
  const a = run(433303);
  const b = run(433303);
  const c = run(99942);
  assert.deepEqual(Array.from(a), Array.from(b), "the same seed drifted");
  let differing = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - c[i]) > 1e-6) differing++;
  assert.ok(differing > a.length * 0.95, `two seeds produced the same shape (${differing})`);
});

test("a sculpted rock is finite, closed and actually elongated", () => {
  for (const seed of [1, 42, 433303, 99942, 163899]) {
    const s = icosphere(4);
    const d = sculpt(s.positions, s.count, { seed });
    let min = Infinity;
    let max = 0;
    for (let i = 0; i < s.positions.length; i++) {
      assert.ok(Number.isFinite(s.positions[i]), `seed ${seed} produced a non-finite coordinate`);
    }
    for (let i = 0; i < s.count; i++) {
      const l = Math.hypot(s.positions[i * 3], s.positions[i * 3 + 1], s.positions[i * 3 + 2]);
      min = Math.min(min, l);
      max = Math.max(max, l);
    }
    // No vertex may pass through the centre, which is what a crater deeper
    // than the body would do.
    assert.ok(min > 0.15, `seed ${seed} has a vertex at radius ${min}`);
    assert.ok(max < 4, `seed ${seed} has a spike at radius ${max}`);
    const [ax, ay, az] = d.axes;
    const ratio = Math.max(ax, ay, az) / Math.min(ax, ay, az);
    assert.ok(ratio > 1.15, `seed ${seed} came out near spherical (${ratio.toFixed(2)}:1)`);
    for (const v of d.albedo) assert.ok(v > 0.4 && v < 2, `albedo ${v} out of range`);
  }
});
