// The ships, as three.js geometry.
//
// One builder per `model` key in mining-physics/data/ships.json. Each is built
// from primitives and procedurally drawn textures, so there are no model files
// to download and nothing to licence, and each is shaped so you can tell which
// ship you picked from the silhouette alone: OSIRIS-REx has its hexagonal bus
// and sampler arm, Hayabusa2 is flat with a horn underneath and flat planar
// antennas instead of a dish, Psyche carries the five panel arrays, Vestri is
// a box on legs.
//
// Four things do most of the work of making a primitive read as a machine:
//
//   * Multi-layer insulation. Real spacecraft are wrapped in crinkled foil,
//     which is why so many of them are gold. Drawn here as a texture with a
//     matching bump map, so it catches light unevenly instead of reading as
//     flat paint.
//   * Solar cells. A cell grid with busbars under a clearcoat, rather than
//     one blue rectangle.
//   * Structural framing. Thin rails along every bus edge. This is most of
//     what stops a box from looking like a box.
//   * Greebles. Small scattered hardware. Irregular detail at a size you can
//     only just make out is what gives a model its sense of scale.
//
// Conventions inherited from the simulator, which animates these:
//   * +z points home. The ship flies toward negative z and returns.
//   * `userData.thruster` is the mesh whose emissiveIntensity the mission code
//     drives, so every ship must have one.
//   * `userData.isPanel` marks the solar panels, which the render loop
//     shimmers without knowing which child index they landed at.
//   * Roughly 0.5 units across keeps a ship readable beside the asteroid.
//
// Thruster colour follows the physics rather than taste: a chemical engine
// glows orange, an electric one blue, because that is what distinguishes these
// ships in the numbers too.
//
// Everything here has to survive a test run under jsdom, which has no WebGL
// and no 2d canvas context. So textures are built lazily and every one of them
// may legitimately be null; materials simply go without their maps.

import * as THREE from "three";

/** Chemical burns orange, electric burns blue. */
export const PLUME = {
  chemical: { color: 0xff6600, emissive: 0xff3300 },
  electric: { color: 0x7fd3ff, emissive: 0x3aa0ff },
};

/* ─────────────────────────── procedural textures ────────────────────────── */

/**
 * Null under jsdom, which has no 2d context. Every caller handles that.
 *
 * The answer is cached after the first attempt, because jsdom logs a
 * not-implemented notice on every getContext call and six of them per test
 * run is six lines of noise for one fact.
 */
let canvasWorks = null;
function canvas2d(w, h) {
  if (typeof document === "undefined" || !document.createElement) return null;
  if (canvasWorks === false) return null;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  let ctx = null;
  try {
    ctx = typeof c.getContext === "function" ? c.getContext("2d") : null;
  } catch {
    ctx = null;
  }
  canvasWorks = Boolean(ctx);
  return ctx ? { c, ctx } : null;
}

/** Small deterministic PRNG, so a ship looks the same on every build. */
function rng(seed) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

/**
 * Multi-layer insulation: crinkled, quilted foil.
 *
 * The facets have to be small and low contrast. Large elongated ones read as
 * brushed metal or wood grain rather than as a crumpled blanket.
 */
function foilCanvas(base, light, dark, seed) {
  const made = canvas2d(512, 512);
  if (!made) return null;
  const { c, ctx } = made;
  const r = rng(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 1300; i++) {
    const w = 11 + r() * 34;
    const h = 9 + r() * 26;
    ctx.save();
    ctx.translate(r() * 512, r() * 512);
    ctx.rotate(r() * Math.PI);
    ctx.globalAlpha = 0.04 + r() * 0.07;
    ctx.fillStyle = r() < 0.5 ? light : dark;
    ctx.beginPath();
    ctx.moveTo(-w / 2, 0);
    ctx.lineTo(0, -h / 2);
    ctx.lineTo(w / 2, 0);
    ctx.lineTo(0, h / 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  // the quilting that holds the layers together
  ctx.globalAlpha = 0.09;
  ctx.strokeStyle = dark;
  ctx.lineWidth = 1.2;
  for (let k = 0; k < 512; k += 96) {
    ctx.beginPath(); ctx.moveTo(0, k); ctx.lineTo(512, k); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k, 512); ctx.stroke();
  }
  return c;
}

function foilBumpCanvas(seed) {
  const made = canvas2d(512, 512);
  if (!made) return null;
  const { c, ctx } = made;
  const r = rng(seed);
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 1500; i++) {
    const w = 10 + r() * 30;
    const h = 8 + r() * 24;
    ctx.save();
    ctx.translate(r() * 512, r() * 512);
    ctx.rotate(r() * Math.PI);
    ctx.globalAlpha = 0.13;
    ctx.fillStyle = r() < 0.5 ? "#ffffff" : "#1c1c1c";
    ctx.beginPath();
    ctx.moveTo(-w / 2, 0);
    ctx.lineTo(0, -h / 2);
    ctx.lineTo(w / 2, 0);
    ctx.lineTo(0, h / 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  return c;
}

/** Solar cells, with the silver busbars that carry the current off them. */
function cellCanvas() {
  const made = canvas2d(512, 512);
  if (!made) return null;
  const { c, ctx } = made;
  const r = rng(4242);
  ctx.fillStyle = "#0b1426";
  ctx.fillRect(0, 0, 512, 512);
  const n = 8;
  const pad = 4;
  const size = 512 / n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const v = 0.84 + r() * 0.16;
      ctx.fillStyle = `rgb(${Math.round(26 * v)},${Math.round(52 * v)},${Math.round(104 * v)})`;
      ctx.fillRect(i * size + pad, j * size + pad, size - pad * 2, size - pad * 2);
      // Kept dim on purpose. Bright busbars average into the cells under
      // minification and the whole array turns grey at a distance, which is
      // where these ships are usually seen.
      ctx.fillStyle = "rgba(170,192,224,.3)";
      for (let b = 1; b <= 2; b++) {
        ctx.fillRect(i * size + pad + (size - pad * 2) * (b / 3) - 0.8, j * size + pad, 1.6, size - pad * 2);
      }
      ctx.fillStyle = "rgba(170,192,224,.18)";
      ctx.fillRect(i * size + pad, j * size + size / 2 - 0.8, size - pad * 2, 1.6);
    }
  }
  return c;
}

/** The face of a flat planar antenna, which is what Hayabusa2 flies. */
function planarCanvas() {
  const made = canvas2d(256, 256);
  if (!made) return null;
  const { c, ctx } = made;
  ctx.fillStyle = "#cdd6e4";
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = "rgba(60,72,92,.55)";
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 16; j++) {
      ctx.beginPath();
      ctx.arc(i * 16 + 8, j * 16 + 8, 4.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return c;
}

/** Somewhere for the metal to find a reflection: a sun, earthshine, stars. */
function spaceCanvas() {
  const made = canvas2d(1024, 512);
  if (!made) return null;
  const { c, ctx } = made;
  const r = rng(9091);
  const sky = ctx.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0, "#05080f");
  sky.addColorStop(0.62, "#070d18");
  sky.addColorStop(1, "#13243f");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 700; i++) {
    const a = Math.pow(r(), 3);
    ctx.fillStyle = `rgba(220,232,255,${(0.15 + a * 0.75).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(r() * 1024, r() * 512, 0.4 + a * 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
  const earth = ctx.createRadialGradient(512, 560, 40, 512, 560, 440);
  earth.addColorStop(0, "rgba(72,126,196,.75)");
  earth.addColorStop(1, "rgba(16,36,70,0)");
  ctx.fillStyle = earth;
  ctx.fillRect(0, 230, 1024, 282);
  const sun = ctx.createRadialGradient(210, 150, 0, 210, 150, 150);
  sun.addColorStop(0, "#ffffff");
  sun.addColorStop(0.1, "#fff6e0");
  sun.addColorStop(1, "rgba(255,240,208,0)");
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(210, 150, 150, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

const TEX = { built: false };
function textures() {
  if (TEX.built) return TEX;
  TEX.built = true;
  const wrap = (canvas, srgb) => {
    if (!canvas) return null;
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  TEX.gold = wrap(foilCanvas("#b98f3e", "#ffe9b0", "#4a3310", 17), true);
  TEX.goldBump = wrap(foilBumpCanvas(17), false);
  TEX.silver = wrap(foilCanvas("#9aa6b8", "#ffffff", "#2b3341", 93), true);
  TEX.silverBump = wrap(foilBumpCanvas(93), false);
  TEX.cells = wrap(cellCanvas(), true);
  TEX.planar = wrap(planarCanvas(), true);
  return TEX;
}

/**
 * Build a reflection probe and hand it back.
 *
 * Deliberately not assigned to `scene.environment`: that would relight the
 * asteroid as well, and the asteroid is already lit the way it should be.
 * Pass the result to buildShip instead, so it reaches the ships only.
 */
export function installEnvironment(renderer) {
  const canvas = spaceCanvas();
  if (!renderer || !canvas) return null;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const src = new THREE.CanvasTexture(canvas);
  src.mapping = THREE.EquirectangularReflectionMapping;
  const env = pmrem.fromEquirectangular(src).texture;
  src.dispose();
  pmrem.dispose();
  return env;
}

/* ──────────────────────────────── materials ─────────────────────────────── */

const withMaps = (base, map, bumpMap, bumpScale) => {
  const spec = { ...base };
  if (map) spec.map = map;
  if (bumpMap) {
    spec.bumpMap = bumpMap;
    spec.bumpScale = bumpScale;
  }
  return spec;
};

const hull = (extra) => {
  const t = textures();
  return new THREE.MeshPhysicalMaterial({
    ...withMaps(
      { color: 0xe8eef8, metalness: 0.78, roughness: 0.34, clearcoat: 0.35, clearcoatRoughness: 0.45 },
      t.silver, t.silverBump, 0.0035,
    ),
    ...extra,
  });
};

const warmMat = () => {
  const t = textures();
  return new THREE.MeshPhysicalMaterial(withMaps(
    { color: 0xd8c49a, metalness: 0.62, roughness: 0.5 },
    t.gold, t.goldBump, 0.004,
  ));
};

const goldMat = () => {
  const t = textures();
  return new THREE.MeshPhysicalMaterial(withMaps(
    { color: 0xf0cf8e, metalness: 0.88, roughness: 0.3, clearcoat: 0.55, clearcoatRoughness: 0.38 },
    t.gold, t.goldBump, 0.0055,
  ));
};

// DoubleSide because open cones and dish faces are seen from inside as often
// as from outside, and a single-sided one simply vanishes when you pass it.
const darkMat = () =>
  new THREE.MeshPhysicalMaterial({
    color: 0x242b36, metalness: 0.55, roughness: 0.72, side: THREE.DoubleSide,
  });

const panelMat = () => {
  const t = textures();
  return new THREE.MeshPhysicalMaterial(withMaps(
    { color: t.cells ? 0xffffff : 0x1a3a6a, metalness: 0.42, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.07 },
    t.cells, null, 0,
  ));
};

const dishMat = () =>
  new THREE.MeshPhysicalMaterial({
    color: 0xf2f5fa, metalness: 0.35, roughness: 0.42, clearcoat: 0.6, side: THREE.DoubleSide,
  });

const planarMat = () => {
  const t = textures();
  return new THREE.MeshPhysicalMaterial(withMaps(
    { color: t.planar ? 0xffffff : 0xcdd6e4, metalness: 0.5, roughness: 0.4 },
    t.planar, null, 0,
  ));
};

/* ─────────────────────────── geometry helpers ───────────────────────────── */

function thrusterMesh(kind = "chemical", radius = 0.05, length = 0.1) {
  const { color, emissive } = PLUME[kind] ?? PLUME.chemical;
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.7, radius, length, 10),
    new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 0 }),
  );
  mesh.rotation.x = Math.PI / 2;
  return mesh;
}

/** A nozzle ring, so a thruster reads as hardware and not as a glowing stub. */
function thrusterRing(radius, mat) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.16, 8, 18), mat);
  return ring;
}

/**
 * Thin rails along a box's twelve edges. A spacecraft bus is a frame with
 * panels on it, and showing the frame is most of what stops it reading as a
 * plain cube.
 */
function frame(w, h, d, mat, r = 0.005) {
  const g = new THREE.Group();
  const geo = new THREE.CylinderGeometry(r, r, 1, 6);
  const bar = (len, pos, axis) => {
    const m = new THREE.Mesh(geo, mat);
    m.scale.y = len;
    if (axis === "x") m.rotation.z = Math.PI / 2;
    if (axis === "z") m.rotation.x = Math.PI / 2;
    m.position.set(pos[0], pos[1], pos[2]);
    g.add(m);
  };
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      bar(w, [0, (a * h) / 2, (b * d) / 2], "x");
      bar(h, [(a * w) / 2, 0, (b * d) / 2], "y");
      bar(d, [(a * w) / 2, (b * h) / 2, 0], "z");
    }
  }
  return g;
}

/**
 * Small irregular hardware scattered over a face: thrusters, star trackers,
 * louvers, cable runs. Seeded, so the same ship is greebled the same way
 * every time it is built.
 */
function greebles(w, h, axis, offset, seed, matA, matB, count) {
  const g = new THREE.Group();
  const r = rng(seed);
  for (let i = 0; i < count; i++) {
    const sx = 0.006 + r() * 0.022;
    const sy = 0.006 + r() * 0.02;
    const sz = 0.004 + r() * 0.014;
    let m;
    if (r() < 0.3) {
      m = new THREE.Mesh(new THREE.CylinderGeometry(sx * 0.5, sx * 0.5, sz * 2.2, 8), r() < 0.5 ? matA : matB);
      m.rotation.x = Math.PI / 2;
    } else {
      m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), r() < 0.5 ? matA : matB);
    }
    const u = (r() - 0.5) * w * 0.84;
    const v = (r() - 0.5) * h * 0.84;
    if (axis === "z") m.position.set(u, v, offset);
    else if (axis === "x") { m.position.set(offset, v, u); m.rotation.y = Math.PI / 2; }
    else { m.position.set(u, offset, v); m.rotation.z = Math.PI / 2; }
    g.add(m);
  }
  return g;
}

/** A solar wing: cells, a frame around them and a spine down the middle. */
function wing(width, depth, { tilt = 0 } = {}) {
  const g = new THREE.Group();
  const p = new THREE.Mesh(new THREE.BoxGeometry(width, 0.006, depth), panelMat());
  // Tagged so the render loop can shimmer the arrays without knowing which
  // child index they landed at on which ship.
  p.userData.isPanel = true;
  g.add(p);
  g.add(frame(width, 0.008, depth, hull(), 0.0028));
  g.add(new THREE.Mesh(new THREE.BoxGeometry(width, 0.012, 0.012), hull()));
  g.rotation.z = tilt;
  return g;
}

/**
 * A dish: a parabola of revolution, with its rim and a feed horn on struts.
 *
 * Not a slice of a sphere. A sphere slice deep enough to read as a dish reads
 * as an egg instead, and a shallow one disappears when you look into it.
 */
function dish(radius = 0.09) {
  const g = new THREE.Group();
  const pts = [];
  for (let i = 0; i <= 16; i++) {
    const x = (i / 16) * radius;
    pts.push(new THREE.Vector2(Math.max(0.0001, x), (x * x) / (2.1 * radius)));
  }
  g.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 32), dishMat()));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.045, 8, 32), hull());
  rim.rotation.x = Math.PI / 2;
  rim.position.y = radius / 2.1;
  g.add(rim);
  const horn = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.13, radius * 0.19, radius * 0.3, 12), hull(),
  );
  horn.position.y = radius * 0.62;
  g.add(horn);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const strut = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.022, radius * 0.022, radius * 0.72, 6), hull(),
    );
    strut.position.set(Math.cos(a) * radius * 0.46, radius * 0.34, Math.sin(a) * radius * 0.46);
    strut.rotation.z = Math.cos(a) * 0.72;
    strut.rotation.x = -Math.sin(a) * 0.72;
    g.add(strut);
  }
  return g;
}

// ─────────────────────────────────────────────── the four real spacecraft

/** NASA OSIRIS-REx: hexagonal bus, two wings, the TAGSAM arm out front. */
function osirisRex() {
  const g = new THREE.Group();

  const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.26, 6), goldMat());
  bus.rotation.x = Math.PI / 2;
  g.add(bus);

  // the longerons running the length of the hexagonal bus
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.008, 0.27), hull());
    rib.position.set(Math.cos(a) * 0.0865, Math.sin(a) * 0.0865, 0);
    g.add(rib);
  }

  [-1, 1].forEach((side) => {
    const w = wing(0.34, 0.16, { tilt: side * 0.25 });
    w.position.set(side * 0.27, 0, 0);
    g.add(w);
    const yoke = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.11, 8), hull());
    yoke.rotation.z = Math.PI / 2;
    yoke.position.set(side * 0.15, 0, 0);
    g.add(yoke);
  });

  // TAGSAM, the sampler arm, in segments with a visible elbow. It is the
  // thing everyone recognises, so it is worth the extra few meshes.
  const seg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.16, 10), hull());
  seg1.rotation.x = Math.PI / 2;
  seg1.position.set(0, -0.04, -0.15);
  g.add(seg1);

  const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.017, 12, 10), darkMat());
  elbow.position.set(0, -0.04, -0.235);
  g.add(elbow);

  const seg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.1, 10), hull());
  seg2.rotation.x = Math.PI / 2;
  seg2.position.set(0, -0.04, -0.29);
  g.add(seg2);

  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.028, 20), warmMat());
  head.position.set(0, -0.04, -0.35);
  head.rotation.x = Math.PI / 2;
  g.add(head);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.005, 8, 24), darkMat());
  collar.position.set(0, -0.04, -0.336);
  g.add(collar);

  // the sample return capsule, the part that actually came home
  const src = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.055, 0.042, 20), dishMat());
  src.rotation.x = Math.PI / 2;
  src.position.set(0.055, 0.04, 0.11);
  g.add(src);

  const ant = dish(0.082);
  ant.rotation.x = -0.34;
  ant.position.set(0, 0.1, 0.03);
  g.add(ant);

  g.add(greebles(0.14, 0.14, "z", -0.135, 31, darkMat(), hull(), 14));
  g.add(greebles(0.14, 0.14, "z", 0.135, 77, darkMat(), hull(), 10));

  const t = thrusterMesh("chemical", 0.045, 0.09);
  t.position.set(0, 0, 0.16);
  g.add(t);
  // the attitude control quads
  [[0.08, 0.05], [-0.08, 0.05], [0.08, -0.05], [-0.08, -0.05]].forEach(([x, y]) => {
    const q = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.022, 8), darkMat());
    q.rotation.x = Math.PI / 2;
    q.position.set(x, y, 0.145);
    g.add(q);
  });
  g.userData.thruster = t;
  return g;
}

/** JAXA Hayabusa2: flat box, flush panels, sampler horn below, ion thrusters. */
function hayabusa2() {
  const g = new THREE.Group();

  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.09, 0.24), goldMat()));
  g.add(frame(0.2, 0.09, 0.24, hull(), 0.0042));

  [-1, 1].forEach((side) => {
    const w = wing(0.3, 0.2);
    w.position.set(side * 0.25, 0.01, 0);
    g.add(w);
  });

  // Two flat planar antennas, which is what Hayabusa2 flies in place of a
  // dish. Getting this wrong is the quickest way to draw the wrong probe.
  [-1, 1].forEach((side) => {
    const pa = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.01, 0.075), planarMat());
    pa.position.set(side * 0.045, 0.055, 0.02);
    g.add(pa);
  });

  // The sampler horn it lowered onto Ryugu, open at the bottom.
  const horn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.036, 0.14, 16, 1, true), darkMat(),
  );
  horn.position.set(0, -0.11, -0.02);
  g.add(horn);

  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.004, 8, 22), hull());
  lip.rotation.x = Math.PI / 2;
  lip.position.set(0, -0.18, -0.02);
  g.add(lip);

  // The impactor it fired into the surface.
  const impactor = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.05), warmMat());
  impactor.position.set(0, -0.02, -0.145);
  g.add(impactor);
  const cage = frame(0.06, 0.05, 0.05, hull(), 0.0025);
  cage.position.set(0, -0.02, -0.145);
  g.add(cage);

  // Four mu10 thrusters, the real arrangement, each behind its grid.
  const bank = new THREE.Group();
  [-1, 1].forEach((x) =>
    [-1, 1].forEach((y) => {
      const t = thrusterMesh("electric", 0.022, 0.05);
      t.position.set(x * 0.045, y * 0.025, 0.14);
      bank.add(t);
      const ring = thrusterRing(0.023, darkMat());
      ring.position.set(x * 0.045, y * 0.025, 0.163);
      g.add(ring);
    }),
  );
  g.add(bank);

  g.add(greebles(0.18, 0.2, "y", 0.047, 55, darkMat(), hull(), 16));
  g.add(greebles(0.09, 0.2, "x", 0.102, 12, darkMat(), hull(), 9));

  g.userData.thruster = bank.children[0];
  g.userData.thrusterBank = bank.children;
  return g;
}

/** NASA Psyche: the five panel arrays are the whole silhouette. */
function psyche() {
  const g = new THREE.Group();

  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.17, 0.2), goldMat()));
  g.add(frame(0.17, 0.17, 0.2, hull(), 0.005));

  // Two arrays of five panels each, in the cross shape Psyche actually flies,
  // hinged where the panels fold against each other for launch.
  [-1, 1].forEach((side) => {
    const arm = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const p = wing(0.13, 0.19);
      p.position.set(side * (0.12 + i * 0.13), 0, 0);
      arm.add(p);
      if (i < 4) {
        const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.19, 8), darkMat());
        hinge.rotation.x = Math.PI / 2;
        hinge.position.set(side * (0.185 + i * 0.13), 0, 0);
        arm.add(hinge);
      }
    }
    const yoke = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.07, 8), hull());
    yoke.rotation.z = Math.PI / 2;
    yoke.position.set(side * 0.085, 0, 0);
    arm.add(yoke);
    arm.rotation.z = side * 0.12;
    g.add(arm);
  });

  const ant = dish(0.095);
  ant.rotation.x = -0.3;
  ant.position.set(0, 0.115, 0.02);
  g.add(ant);

  // Four SPT-140 Hall thrusters. They glow that colour because xenon does.
  const bank = new THREE.Group();
  [-1, 1].forEach((x) =>
    [-1, 1].forEach((y) => {
      const t = thrusterMesh("electric", 0.028, 0.06);
      t.position.set(x * 0.05, y * 0.05, 0.12);
      bank.add(t);
      const ring = thrusterRing(0.029, darkMat());
      ring.position.set(x * 0.05, y * 0.05, 0.148);
      g.add(ring);
    }),
  );
  g.add(bank);

  g.add(greebles(0.15, 0.15, "z", -0.105, 64, darkMat(), hull(), 15));
  g.add(greebles(0.15, 0.17, "y", -0.09, 21, darkMat(), hull(), 10));

  g.userData.thruster = bank.children[0];
  g.userData.thrusterBank = bank.children;
  return g;
}

/**
 * AstroForge Vestri: a box on landing legs.
 *
 * Deliberately sparse, and it stays that way. Almost nothing about this
 * spacecraft is public, and the upgrade here is materials and structure only.
 * Greebling it to match the others would be dressing a guess as a
 * specification, which is the one thing this project does not do.
 */
function vestri() {
  const g = new THREE.Group();

  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.14, 0.15), warmMat()));
  g.add(frame(0.15, 0.14, 0.15, hull(), 0.0045));

  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, 0.13, 10), hull());
    leg.position.set(Math.cos(angle) * 0.08, -0.11, Math.sin(angle) * 0.08);
    leg.rotation.z = Math.cos(angle) * 0.5;
    leg.rotation.x = -Math.sin(angle) * 0.5;
    g.add(leg);

    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.02, 0.012, 14), darkMat());
    foot.position.set(Math.cos(angle) * 0.12, -0.17, Math.sin(angle) * 0.12);
    g.add(foot);

    const pad = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0035, 8, 16), hull());
    pad.rotation.x = Math.PI / 2;
    pad.position.set(Math.cos(angle) * 0.12, -0.175, Math.sin(angle) * 0.12);
    g.add(pad);
  }

  [-1, 1].forEach((side) => {
    const w = wing(0.16, 0.12);
    w.position.set(side * 0.16, 0.03, 0);
    g.add(w);
  });

  const t = thrusterMesh("electric", 0.025, 0.05);
  t.position.set(0, 0, 0.1);
  g.add(t);
  g.userData.thruster = t;
  return g;
}

// ──────────────────────────────────────────── the three invented haulers
//
// These are not real ships, so there is no reference to be faithful to. They
// get the same materials and framing as the rest of the fleet, because a
// hauler that looked cruder than the probe beside it would read as an
// oversight rather than as a different class of vehicle.

/** Chemical hauler: mostly tank, with a bell nozzle and an ore hopper. */
function methaloxShuttle() {
  const g = new THREE.Group();

  const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.26, 8, 16), hull());
  tank.rotation.x = Math.PI / 2;
  g.add(tank);

  // strakes along the tank, which is what gives a smooth capsule a scale
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const strake = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.26), darkMat());
    strake.position.set(Math.cos(a) * 0.112, Math.sin(a) * 0.112, 0);
    g.add(strake);
  }

  const hopper = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.13, 0.15), warmMat());
  hopper.position.set(0, 0, -0.22);
  g.add(hopper);
  const cage = frame(0.19, 0.13, 0.15, hull(), 0.004);
  cage.position.set(0, 0, -0.22);
  g.add(cage);

  const nozzle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.1, 0.14, 16, 1, true), darkMat(),
  );
  nozzle.rotation.x = Math.PI / 2;
  nozzle.position.set(0, 0, 0.28);
  g.add(nozzle);

  // the regenerative cooling loops around the bell
  [0.24, 0.3].forEach((z, i) => {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.062 + i * 0.03, 0.005, 6, 20), hull());
    hoop.position.set(0, 0, z);
    g.add(hoop);
  });

  g.add(greebles(0.18, 0.12, "y", 0.067, 88, darkMat(), hull(), 10));

  const t = thrusterMesh("chemical", 0.07, 0.1);
  t.position.set(0, 0, 0.3);
  g.add(t);
  g.userData.thruster = t;
  return g;
}

/** Hall tug: a bus between two cargo pods, with a bank of four thrusters. */
function hallTug() {
  const g = new THREE.Group();

  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.4), hull());
  g.add(spine);
  g.add(frame(0.12, 0.1, 0.4, hull(), 0.004));

  [-1, 1].forEach((side) => {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.26, 12), warmMat());
    pod.rotation.x = Math.PI / 2;
    pod.position.set(side * 0.13, -0.02, -0.04);
    g.add(pod);

    [-0.09, 0.09].forEach((z) => {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.071, 0.005, 6, 18), darkMat());
      band.position.set(side * 0.13, -0.02, -0.04 + z);
      g.add(band);
    });

    const w = wing(0.26, 0.18, { tilt: side * 0.1 });
    w.position.set(side * 0.3, 0.07, 0.04);
    g.add(w);
  });

  const bank = new THREE.Group();
  [-1, 1].forEach((x) =>
    [-1, 1].forEach((y) => {
      const t = thrusterMesh("electric", 0.03, 0.07);
      t.position.set(x * 0.04, y * 0.035, 0.23);
      bank.add(t);
      const ring = thrusterRing(0.031, darkMat());
      ring.position.set(x * 0.04, y * 0.035, 0.262);
      g.add(ring);
    }),
  );
  g.add(bank);

  g.add(greebles(0.1, 0.36, "x", 0.062, 44, darkMat(), hull(), 12));

  g.userData.thruster = bank.children[0];
  g.userData.thrusterBank = bank.children;
  return g;
}

/** Ion freighter: a long spine, a cargo drum and the biggest arrays here. */
function ionFreighter() {
  const g = new THREE.Group();

  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.55, 10), hull());
  spine.rotation.x = Math.PI / 2;
  g.add(spine);

  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.22, 16), warmMat());
  drum.rotation.x = Math.PI / 2;
  drum.position.set(0, 0, -0.18);
  g.add(drum);

  // Hoops on the drum, so a full hold reads as cargo rather than as a tank.
  [-0.09, 0, 0.09].forEach((z) => {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.152, 0.008, 6, 20), darkMat());
    hoop.position.set(0, 0, -0.18 + z);
    g.add(hoop);
  });

  // ribs down the drum, between the hoops
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.008, 0.21), hull());
    rib.position.set(Math.cos(a) * 0.153, Math.sin(a) * 0.153, -0.18);
    g.add(rib);
  }

  [-1, 1].forEach((side) => {
    for (let i = 0; i < 2; i++) {
      const w = wing(0.34, 0.26, { tilt: side * 0.06 });
      w.position.set(side * (0.22 + i * 0.35), 0.02, 0.08);
      g.add(w);
    }
  });

  const bank = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const t = thrusterMesh("electric", 0.024, 0.06);
    const angle = (i / 6) * Math.PI * 2;
    t.position.set(Math.cos(angle) * 0.055, Math.sin(angle) * 0.055, 0.3);
    bank.add(t);
    const ring = thrusterRing(0.025, darkMat());
    ring.position.set(Math.cos(angle) * 0.055, Math.sin(angle) * 0.055, 0.332);
    g.add(ring);
  }
  g.add(bank);

  g.userData.thruster = bank.children[0];
  g.userData.thrusterBank = bank.children;
  return g;
}

const BUILDERS = {
  "osiris-rex": osirisRex,
  hayabusa2,
  psyche,
  vestri,
  "methalox-shuttle": methaloxShuttle,
  "hall-tug": hallTug,
  "ion-freighter": ionFreighter,
};

export const SHIP_MODEL_KEYS = Object.keys(BUILDERS);

/**
 * A size difference you can see without the probe vanishing.
 *
 * OSIRIS-REx is 880 kg and the freighter is 28 tons, a factor of 32, and at
 * true relative scale the probe would be a speck. The cube root keeps the
 * ordering honest while staying visible, and the panel beside the viewport
 * prints the real masses.
 */
export function scaleForDryMassTons(tons) {
  if (!tons || tons <= 0) return 1;
  const s = Math.cbrt(tons / 2) * 0.9;
  return Math.min(Math.max(s, 0.55), 1.6);
}

/**
 * Build one ship.
 *
 * @param {string} modelKey the `model` field from the ship catalogue
 * @param {{ dryMassTons?: number, environment?: THREE.Texture }} [opts]
 *   `environment` is the probe from installEnvironment. Without something to
 *   reflect, a metallic material has nothing to be metallic with and reads as
 *   grey plastic, so pass it where there is a renderer to build one.
 * @returns {THREE.Group} with userData.thruster set
 */
export function buildShip(modelKey, opts = {}) {
  const builder = BUILDERS[modelKey] ?? BUILDERS["hall-tug"];
  const group = builder();
  group.scale.setScalar(scaleForDryMassTons(opts.dryMassTons));
  group.userData.modelKey = modelKey;
  const panels = [];
  group.traverse((n) => {
    if (n.userData?.isPanel) panels.push(n);
    // Applied per material rather than through scene.environment, which would
    // relight the asteroid too.
    if (opts.environment && n.material && "envMap" in n.material) {
      n.material.envMap = opts.environment;
      n.material.envMapIntensity = n.userData?.isPanel ? 1.3 : 1.05;
      n.material.needsUpdate = true;
    }
  });
  group.userData.panels = panels;
  // Everything the simulator animates goes through here, so fail loudly in
  // development if a new ship forgets it.
  if (!group.userData.thruster) {
    throw new Error(`ship model ${modelKey} has no thruster mesh`);
  }
  return group;
}

/** Light every thruster on a ship, including the banked ones. */
export function setThrust(ship, intensity) {
  const meshes = ship?.userData?.thrusterBank ?? [ship?.userData?.thruster];
  for (const m of meshes) {
    if (m?.material) m.material.emissiveIntensity = intensity;
  }
}

/** Free the geometry and materials of a ship we are replacing. */
export function disposeShip(ship) {
  ship?.traverse?.((node) => {
    node.geometry?.dispose?.();
    if (Array.isArray(node.material)) node.material.forEach((m) => m.dispose?.());
    else node.material?.dispose?.();
  });
}
