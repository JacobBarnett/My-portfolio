// Sculpting a rock.
//
// Four things were wrong with the old shape and each needs a different fix.
//
//   1. The displacement was three sin/cos products, which is a standing wave,
//      not noise. Sine has no sharp features and only one scale, so it can
//      only ever produce a few smooth lobes. Replaced by fractal Brownian
//      motion: octaves of real gradient noise at halving amplitude and
//      doubling frequency, which is how natural surfaces are rough at every
//      scale you look at.
//   2. Roughness came from `Math.random()` per vertex, which is white noise
//      and spatially incoherent: neighbours got unrelated offsets, so it read
//      as a dusting of spikes and hid the silhouette rather than detailing it.
//      Replaced by a high-frequency coherent octave.
//   3. There were no craters, which is most of why it read as a potato.
//      Craters are the dominant landform on every small body ever imaged.
//   4. Surface colour came from a Moon photograph used as both albedo and bump
//      map. Dark is not the same as low, so bump-from-albedo produces mush,
//      and sphere UVs smear across a displaced sphere. Replaced by per-vertex
//      colour derived from the geometry that is actually there.
//
// Pure arithmetic, no three.js, so it can be tested under `node --test`.

// ── seeded gradient noise ────────────────────────────────────────────────────

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** Classic Perlin gradient noise in three dimensions, seeded. Range ~[-1,1]. */
export function makeNoise3(seed) {
  const rand = mulberry32(seed);
  const perm = new Uint8Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  // The twelve edge-midpoint gradients of a cube. Using a fixed set rather
  // than random vectors is what keeps Perlin free of directional clumping.
  const G = [
    [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
    [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
    [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
  ];

  const grad = (hash, x, y, z) => {
    const g = G[hash % 12];
    return g[0] * x + g[1] * y + g[2] * z;
  };

  return function noise(x, y, z) {
    const xi = Math.floor(x) & 255;
    const yi = Math.floor(y) & 255;
    const zi = Math.floor(z) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const zf = z - Math.floor(z);
    const u = fade(xf);
    const v = fade(yf);
    const w = fade(zf);

    const a = perm[xi] + yi;
    const aa = perm[a & 255] + zi;
    const ab = perm[(a + 1) & 255] + zi;
    const b = perm[(xi + 1) & 255] + yi;
    const ba = perm[b & 255] + zi;
    const bb = perm[(b + 1) & 255] + zi;

    const lerp = (t, p, q) => p + t * (q - p);

    const x1 = lerp(u, grad(perm[aa & 255], xf, yf, zf), grad(perm[ba & 255], xf - 1, yf, zf));
    const x2 = lerp(u, grad(perm[ab & 255], xf, yf - 1, zf), grad(perm[bb & 255], xf - 1, yf - 1, zf));
    const y1 = lerp(v, x1, x2);

    const x3 = lerp(u, grad(perm[(aa + 1) & 255], xf, yf, zf - 1), grad(perm[(ba + 1) & 255], xf - 1, yf, zf - 1));
    const x4 = lerp(u, grad(perm[(ab + 1) & 255], xf, yf - 1, zf - 1), grad(perm[(bb + 1) & 255], xf - 1, yf - 1, zf - 1));
    const y2 = lerp(v, x3, x4);

    return lerp(w, y1, y2);
  };
}

/**
 * Fractal Brownian motion: the sum that makes a surface rough at every scale.
 * Each octave is rotated as well as scaled, because stacking octaves on the
 * same axes lets Perlin's cubic lattice show through as a faint grid.
 */
export function fbm(noise, x, y, z, octaves = 5, gain = 0.5, lacunarity = 2.0) {
  const C = 0.5403; // cos(1)
  const S = 0.8415; // sin(1)
  // Perlin is exactly zero at every integer lattice point, so an octave
  // sampled on the lattice contributes nothing and the grid shows through as
  // flat spots. Offsetting by an irrational amount means no octave can ever
  // land on it, whatever the caller passes in.
  const O = 0.3183098861837907; // 1/pi
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let fx = x;
  let fy = y;
  let fz = z;
  for (let i = 0; i < octaves; i++) {
    sum += noise(fx + O, fy + O * 2, fz + O * 3) * amp;
    norm += amp;
    amp *= gain;
    // Rotate a radian about Y, then a radian about X, then scale up. Two axes
    // are needed: rotating about one leaves that axis aligned with the lattice
    // in every octave, and the grid shows through along it.
    const ry = fx * C - fz * S;
    const rz = fx * S + fz * C;
    const ux = ry;
    const uy = fy * C - rz * S;
    const uz = fy * S + rz * C;
    fx = ux * lacunarity;
    fy = uy * lacunarity;
    fz = uz * lacunarity;
  }
  return sum / norm;
}

/**
 * Ridged noise: `1 - |n|` squared, which turns the zero crossings into sharp
 * crests. Asteroids are angular and faceted, not billowy, and this is what
 * supplies the edges that fbm alone cannot.
 */
export function ridged(noise, x, y, z, octaves = 4, gain = 0.5, lacunarity = 2.1) {
  const C = 0.5403;
  const S = 0.8415;
  const O = 0.3183098861837907;
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let fx = x;
  let fy = y;
  let fz = z;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise(fx + O, fy + O * 2, fz + O * 3));
    sum += n * n * amp;
    norm += amp;
    amp *= gain;
    // Scaling frequency alone, as this did before, leaves every octave aligned
    // to the same lattice and stacks the grid artifact instead of hiding it.
    const ry = fx * C - fz * S;
    const rz = fx * S + fz * C;
    const uy = fy * C - rz * S;
    const uz = fy * S + rz * C;
    fx = ry * lacunarity;
    fy = uy * lacunarity;
    fz = uz * lacunarity;
  }
  return sum / norm;
}

// ── craters ─────────────────────────────────────────────────────────────────

/**
 * Height of a crater at angular distance `u`, as a fraction of its depth.
 *
 * A bowl out to 0.85 of the radius, then a raised rim that peaks just outside
 * it and eases back to zero. The rim matters more than the bowl: it is what
 * catches the light and makes a crater read as a crater rather than a dent.
 */
export function craterProfile(u) {
  if (u < 0.86) {
    const t = u / 0.86;
    return -(1 - t * t);
  }
  if (u < 1.18) {
    const t = (u - 0.86) / 0.32;
    return 0.38 * Math.sin(Math.PI * t);
  }
  return 0;
}

/**
 * Lay out craters over the sphere.
 *
 * Radii follow a power law, because on every real cratered surface small
 * craters vastly outnumber large ones. Depth is tied to radius at the ~0.2
 * depth-to-diameter ratio simple craters actually have, rather than chosen
 * independently, so a big crater is a broad shallow basin and not a pit.
 */
export function makeCraters(seed, count = 64, maxRadius = 0.5) {
  const rand = mulberry32(seed ^ 0x9e3779b9);
  const craters = [];
  for (let i = 0; i < count; i++) {
    // Uniform on the sphere needs z uniform in [-1,1]; using an angle instead
    // is the classic mistake and clusters everything at the poles.
    const z = rand() * 2 - 1;
    const phi = rand() * Math.PI * 2;
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    const radius = maxRadius * Math.pow(rand(), 2.2) + 0.03;
    craters.push({
      cx: r * Math.cos(phi),
      cy: r * Math.sin(phi),
      cz: z,
      radius,
      depth: radius * 0.42,
    });
  }
  return craters;
}

// ── the rock ────────────────────────────────────────────────────────────────

/**
 * Displace a unit sphere into an asteroid.
 *
 * `positions` must be unit length (what `icosphere` returns), and is written in
 * place. Returns the per-vertex data the renderer colours with, so the shading
 * is derived from the geometry that is really there instead of a photograph of
 * a different body.
 */
export function sculpt(positions, count, opts = {}) {
  const {
    seed = 1,
    radius = 1.4,
    // Real near-Earth asteroids are commonly elongated, several of them
    // extremely so. A sphere is the one shape almost none of them are.
    elongation = 0.42,
    lobes = 0.2,
    facets = 0.085,
    // These four were chosen by rendering the alternatives and looking at
    // them, not by reasoning. Finer gravel than this is below what the mesh
    // can resolve and reads as clay; coarser craters than this stop looking
    // like craters and start looking like bites out of the silhouette.
    gravel = 0.03,
    gravelFreq = 26,
    craterCount = 140,
    craterMax = 0.3,
    profile = craterProfile,
  } = opts;

  const rand = mulberry32(seed);
  const noise = makeNoise3(seed);
  const albedoNoise = makeNoise3(seed ^ 0x5bf03635);

  // Three independent draws usually land close together and give a sphere,
  // which is the one shape almost no near-Earth asteroid is. So pick which
  // axis is the long one, stretch it, and squash the other two to keep the
  // volume roughly put.
  const stretch = 1 + elongation * (0.45 + rand() * 0.55);
  const squash = 1 / Math.sqrt(stretch);
  const jitter = () => 1 + (rand() - 0.5) * 0.12;
  const longAxis = Math.floor(rand() * 3);
  const ax = (longAxis === 0 ? stretch : squash) * jitter();
  const ay = (longAxis === 1 ? stretch : squash) * jitter();
  const az = (longAxis === 2 ? stretch : squash) * jitter();

  const craters = makeCraters(seed, craterCount, craterMax);

  const craterDepth = new Float32Array(count);
  const albedo = new Float32Array(count);
  let min = Infinity;
  let max = -Infinity;

  for (let i = 0; i < count; i++) {
    const dx = positions[i * 3];
    const dy = positions[i * 3 + 1];
    const dz = positions[i * 3 + 2];

    const big = fbm(noise, dx * 1.5, dy * 1.5, dz * 1.5, 5) * lobes;
    const edge = (ridged(noise, dx * 3.1 + 11, dy * 3.1 + 7, dz * 3.1 + 3, 4) - 0.5) * facets;
    const fine = fbm(noise, dx * gravelFreq, dy * gravelFreq, dz * gravelFreq, 3) * gravel;

    let dent = 0;
    for (const c of craters) {
      // Both vectors are unit length, so the dot product is the cosine of the
      // angle between them and acos gives the great-circle distance directly.
      const dot = dx * c.cx + dy * c.cy + dz * c.cz;
      if (dot <= Math.cos(c.radius * 1.25)) continue;
      const theta = Math.acos(Math.min(1, Math.max(-1, dot)));
      dent += profile(theta / c.radius) * c.depth;
    }

    craterDepth[i] = dent;
    const scale = 1 + big + edge + fine + dent;

    positions[i * 3] = dx * scale * radius * ax;
    positions[i * 3 + 1] = dy * scale * radius * ay;
    positions[i * 3 + 2] = dz * scale * radius * az;

    // Crater floors are shadowed and dust-filled, so they sit darker; rims are
    // freshly exposed and sit brighter. A slow noise on top gives the broad
    // light and dark patches small bodies genuinely have.
    const patch = albedoNoise(dx * 2.2, dy * 2.2, dz * 2.2) * 0.1;
    albedo[i] = Math.max(0.45, 1 + dent * 1.15 + patch);
    if (albedo[i] < min) min = albedo[i];
    if (albedo[i] > max) max = albedo[i];
  }

  return { craterDepth, albedo, albedoRange: [min, max], axes: [ax, ay, az], craters };
}
