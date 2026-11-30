// Surfacing maths for the cars on the Tesla screen.
//
// A car body is not a box with a nose. It is a skin stretched over a set of
// cross-sections, and that is how real surfacing works too: a plan view (how
// wide the car is at each point along its length), a profile view (how tall),
// and a section shape that says what the body does between the two. Give those
// three and you get tumblehome, a crowned shoulder and a tapered nose for free,
// none of which an extruded side profile can produce.
//
// Nothing here touches three.js, so it runs under plain node and can be tested
// on its own. The output is raw typed arrays an any renderer can take.

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * A smooth curve through a handful of handles, sampled by x.
 *
 * Used for every longitudinal curve on a car: the roofline, the beltline, the
 * rocker, the plan-view width. Cubic Hermite with Fritsch-Carlson limiting,
 * which matters for exactly one reason: a plain Catmull-Rom spline overshoots
 * past its handles, so a roofline given a peak handle bulges ABOVE the peak and
 * the car ends up taller than the number you typed. The limiter also flattens
 * the tangent at a turning point, which is what a roof peak actually does.
 *
 * @param {[number, number][]} points handles, x strictly increasing
 * @returns {(x: number) => number}
 */
export function curve(points) {
  const n = points.length;
  if (!n) throw new Error("curve needs at least one handle");
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  for (let i = 1; i < n; i++) {
    if (!(xs[i] > xs[i - 1])) throw new Error(`curve handles must increase in x (at ${i})`);
  }
  if (n === 1) return () => ys[0];

  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));

  const m = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    // Opposite-signed secants mean this handle is a peak or a trough. Zero the
    // tangent so the curve turns here rather than sailing past.
    m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  }
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }

  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[i] +
      (t3 - 2 * t2 + t) * h * m[i] +
      (-2 * t3 + 3 * t2) * ys[i + 1] +
      (t3 - t2) * h * m[i + 1]
    );
  };
}

/** Total length of a polyline of [a, b] pairs. */
export function pathLength(pts) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0];
    const dy = pts[i][1] - pts[i - 1][1];
    total += Math.hypot(dx, dy);
  }
  return total;
}

/**
 * Resample a polyline to exactly n points, evenly spaced along its length.
 *
 * Two sections can only be blended or lofted together if their points
 * correspond, and hand-authored sections never have matching point counts. This
 * is what makes the topology regular, which in turn is what lets the normals
 * come out smooth.
 */
export function resample(pts, n) {
  if (n < 2) throw new Error("resample needs at least 2 points");
  if (pts.length < 2) throw new Error("resample needs a polyline");
  const at = [0];
  for (let i = 1; i < pts.length; i++) {
    at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const total = at[at.length - 1];
  if (total === 0) return new Array(n).fill(0).map(() => [pts[0][0], pts[0][1]]);

  const out = [];
  let seg = 0;
  for (let k = 0; k < n; k++) {
    const want = (total * k) / (n - 1);
    while (seg < at.length - 2 && at[seg + 1] < want) seg++;
    const span = at[seg + 1] - at[seg];
    const t = span === 0 ? 0 : (want - at[seg]) / span;
    out.push([lerp(pts[seg][0], pts[seg + 1][0], t), lerp(pts[seg][1], pts[seg + 1][1], t)]);
  }
  return out;
}

/** Blend two equal-length sections point by point. */
export function blend(a, b, t) {
  if (a.length !== b.length) throw new Error("blend needs equal-length sections");
  return a.map((p, i) => [lerp(p[0], b[i][0], t), lerp(p[1], b[i][1], t)]);
}

/**
 * Turn a right-half section into a closed loop.
 *
 * The half runs from the centreline at the bottom to the centreline at the top.
 * The mirrored copy comes back down the other side, skipping both centreline
 * points so they are not duplicated — a duplicate would split the normals and
 * leave a seam down the middle of the roof.
 */
export function mirror(half) {
  const out = half.map((p) => [p[0], p[1]]);
  for (let i = half.length - 2; i >= 1; i--) out.push([-half[i][0], half[i][1]]);
  return out;
}

/**
 * Stitch a stack of rings into a skin.
 *
 * Every ring must have the same number of points, ordered the same way round.
 * Winding is chosen so the faces point outwards for rings ordered bottom →
 * right → top → left and stacked along +x; `flip` is there for the one case
 * where a surface is built inside-out on purpose.
 *
 * @param {number[][][]} rings  ring[i][j] = [x, y, z]
 * @param {object} opts
 * @param {number[]} [opts.us]  u coordinate per ring; defaults to even spacing
 * @param {boolean} [opts.flip]
 * @param {boolean} [opts.wrap]  false for an open arc, e.g. a canopy
 */
export function loft(rings, { us = null, flip = false, wrap = true } = {}) {
  const R = rings.length;
  if (R < 2) throw new Error("loft needs at least 2 rings");
  const K = rings[0].length;
  for (const ring of rings) {
    if (ring.length !== K) throw new Error("loft needs rings of equal length");
  }

  const position = new Float32Array(R * K * 3);
  const uv = new Float32Array(R * K * 2);
  for (let i = 0; i < R; i++) {
    const u = us ? us[i] : i / (R - 1);
    for (let j = 0; j < K; j++) {
      const o = (i * K + j) * 3;
      position[o] = rings[i][j][0];
      position[o + 1] = rings[i][j][1];
      position[o + 2] = rings[i][j][2];
      const p = (i * K + j) * 2;
      uv[p] = u;
      uv[p + 1] = j / K;
    }
  }

  const index = [];
  const span = wrap ? K : K - 1;
  for (let i = 0; i < R - 1; i++) {
    for (let j = 0; j < span; j++) {
      const j2 = (j + 1) % K;
      const a = i * K + j;
      const b = i * K + j2;
      const c = (i + 1) * K + j2;
      const d = (i + 1) * K + j;
      if (flip) index.push(a, b, c, a, c, d);
      else index.push(a, c, b, a, d, c);
    }
  }
  return { position, uv, index };
}

/**
 * Close one end of a skin, with the texture following height instead of
 * fanning out from the middle.
 *
 * `cap` gives its centre vertex one texture coordinate and each rim vertex
 * another, so every triangle samples a LINE across the sheet and the end
 * panel comes out in radial streaks of whatever the flank happens to be
 * wearing — a chevron of taillight smeared across the boot. Mapping each
 * vertex by its height instead means a band painted at a given height on the
 * body carries straight across the end panel at the same height, which is
 * exactly what a light bar across the nose needs.
 */
export function capByHeight(ring, { flip = false, u = 0.5, steps = 4 } = {}) {
  const K = ring.length;
  // Read height against v off the ring itself, along the run that climbs.
  let start = 0;
  for (let j = 1; j < K; j++) if (ring[j][1] < ring[start][1]) start = j;
  const climb = [];
  for (let n = 0; n < K; n++) {
    const j = (start + n) % K;
    if (climb.length && ring[j][1] < climb[climb.length - 1][0]) break;
    climb.push([ring[j][1], j / K]);
  }
  const last = climb[climb.length - 1];
  const vOf = (y) => {
    if (y <= climb[0][0]) return climb[0][1];
    if (y >= last[0]) return last[1];
    for (let i = 1; i < climb.length; i++) {
      if (climb[i][0] >= y) {
        const span = climb[i][0] - climb[i - 1][0];
        return lerp(climb[i - 1][1], climb[i][1], span === 0 ? 0 : (y - climb[i - 1][0]) / span);
      }
    }
    return last[1];
  };

  const mid = [0, 0, 0];
  for (const p of ring) {
    mid[0] += p[0] / K;
    mid[1] += p[1] / K;
    mid[2] += p[2] / K;
  }

  // Concentric rings shrinking toward the middle, not one fan. Height maps to
  // v along a curve, and a triangle interpolates both linearly, so one long
  // thin fan triangle running from the rim to the centre bends a level band
  // into a chevron across the bumper. Four rings keep each triangle short
  // enough that the two agree.
  const R = Math.max(2, steps);
  const position = new Float32Array((R * K + 1) * 3);
  const uv = new Float32Array((R * K + 1) * 2);
  const put = (i, x, y, z) => {
    position[i * 3] = x;
    position[i * 3 + 1] = y;
    position[i * 3 + 2] = z;
    uv[i * 2] = u;
    uv[i * 2 + 1] = vOf(y);
  };
  for (let i = 0; i < R; i++) {
    const t = i / R;
    for (let j = 0; j < K; j++) {
      put(i * K + j,
        lerp(ring[j][0], mid[0], t),
        lerp(ring[j][1], mid[1], t),
        lerp(ring[j][2], mid[2], t));
    }
  }
  const centre = R * K;
  put(centre, mid[0], mid[1], mid[2]);

  const index = [];
  for (let i = 0; i < R - 1; i++) {
    for (let j = 0; j < K; j++) {
      const j2 = (j + 1) % K;
      const a = i * K + j;
      const b = i * K + j2;
      const cc = (i + 1) * K + j2;
      const d = (i + 1) * K + j;
      if (flip) index.push(a, cc, b, a, d, cc);
      else index.push(a, b, cc, a, cc, d);
    }
  }
  for (let j = 0; j < K; j++) {
    const a = (R - 1) * K + j;
    const b = (R - 1) * K + ((j + 1) % K);
    if (flip) index.push(centre, b, a);
    else index.push(centre, a, b);
  }
  return { position, uv, index };
}

/** Join several {position, uv, index} parts into one. */
export function join(parts) {
  let verts = 0;
  let tris = 0;
  for (const p of parts) {
    verts += p.position.length / 3;
    tris += p.index.length;
  }
  const position = new Float32Array(verts * 3);
  const uv = new Float32Array(verts * 2);
  const index = new Uint32Array(tris);
  let vo = 0;
  let io = 0;
  for (const p of parts) {
    position.set(p.position, vo * 3);
    uv.set(p.uv, vo * 2);
    for (let i = 0; i < p.index.length; i++) index[io + i] = p.index[i] + vo;
    vo += p.position.length / 3;
    io += p.index.length;
  }
  return { position, uv, index };
}

/**
 * Face normals of a built part, as [cx, cy, cz, nx, ny, nz] per triangle.
 * Tests use this to prove a skin faces outwards; nothing in the app calls it.
 */
export function faces({ position, index }) {
  const out = [];
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3;
    const b = index[i + 1] * 3;
    const c = index[i + 2] * 3;
    const ux = position[b] - position[a];
    const uy = position[b + 1] - position[a + 1];
    const uz = position[b + 2] - position[a + 2];
    const vx = position[c] - position[a];
    const vy = position[c + 1] - position[a + 1];
    const vz = position[c + 2] - position[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-12) continue;
    out.push([
      (position[a] + position[b] + position[c]) / 3,
      (position[a + 1] + position[b + 1] + position[c + 1]) / 3,
      (position[a + 2] + position[b + 2] + position[c + 2]) / 3,
      nx / len,
      ny / len,
      nz / len,
    ]);
  }
  return out;
}

/**
 * Build the rings for a lofted surface by walking the length of the car.
 *
 * `station(x)` returns the right half of the cross-section at x, as [z, y] in
 * metres, ordered from the bottom centreline up to the top centreline. It
 * returns absolute heights rather than fractions of the station's own height
 * for one reason: a wheel arch is cut by raising the bottom edge of the body,
 * and if the section were normalised between its bottom and its top then
 * raising the bottom would drag the whole flank up with it and the car would
 * balloon over each axle instead of tucking into it.
 *
 * Every station must return the same number of points. Correspondence is by
 * index, and each index means the same place on the body at every station —
 * point 15 is the widest point of the flank from nose to tail — so a feature
 * drawn into the texture stays on the part it belongs to.
 */
export function rings({ from, to, stations, station }) {
  const out = [];
  const us = [];
  for (let i = 0; i < stations; i++) {
    const t = i / (stations - 1);
    const x = lerp(from, to, t);
    out.push(mirror(station(x)).map(([z, y]) => [x, y, z]));
    us.push(t);
  }
  return { rings: out, us };
}

/**
 * Turn a right-half arc into an open loop, for a surface with no floor.
 *
 * A greenhouse is a canopy: it starts at the beltline on one side, goes over
 * the roof and comes down to the beltline on the other, and there is nothing
 * across the bottom. `mirror` would weld the two beltline edges together and
 * floor the cabin over.
 */
export function arc(half) {
  const out = half.map((p) => [p[0], p[1]]);
  for (let i = half.length - 2; i >= 0; i--) out.push([-half[i][0], half[i][1]]);
  return out;
}

/** Rings for an open canopy; see `rings` for the rest of the contract. */
export function archedRings({ from, to, stations, station }) {
  const out = [];
  const us = [];
  for (let i = 0; i < stations; i++) {
    const t = i / (stations - 1);
    const x = lerp(from, to, t);
    out.push(arc(station(x)).map(([z, y]) => [x, y, z]));
    us.push(t);
  }
  return { rings: out, us };
}
