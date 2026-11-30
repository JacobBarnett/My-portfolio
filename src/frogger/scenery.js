// Everything you can see: the street, the traffic and the frogs.
//
// Kept out of Frogger.jsx so the game loop stays a game loop. Nothing in here
// knows about the rules; it is handed a world and asked for meshes.
//
// Two decisions shape the whole file.
//
// A vehicle is an extruded side elevation, not a box. Shape a car's profile --
// the wedge of the nose, the rake of the windscreen, the drop of the boot --
// extrude it across the car's width, and the silhouette does the work. From a
// camera leaning back sixty degrees that silhouette is most of what you see,
// which is why this is worth more than any amount of surface detail.
//
// And each vehicle is welded into one mesh per material before it is ever
// cloned. A car drawn honestly is seventeen pieces, there are up to thirty
// cars on the board, and five hundred draw calls a frame is how a board this
// small ends up stuttering on a laptop. Merging at template time costs the
// wheels their spin -- which, at this camera angle, nobody can see anyway --
// and buys back three quarters of the frame.

import * as THREE from "three";
import { COLS, ROWS, SAFE_ROWS, GOAL_ROW } from "./sim.mjs";
import { CELL, laneZ } from "./layout.mjs";

/** How far the kerb, the median and the far bank stand above the road. */
export const RAISE = 0.075;

/** The height of the ground under a given row. Frogs hop up onto the kerb. */
export function surfaceY(row) {
  return SAFE_ROWS.has(row) ? RAISE : 0;
}

/** The rows that are tarmac, as a single contiguous span. */
const ROAD_FROM = 1;
const ROAD_TO = ROWS - 2;

/**
 * How wide the street is drawn, against the nine columns that are playable.
 *
 * The camera frame is fitted to the board's height on anything wider than a
 * phone, which leaves it showing rather more than nine cells across. Ending
 * the tarmac at the ninth put traffic out on the page background for the last
 * half a car. The overrun is beyond the widest frame this is framed at, so a
 * car runs off the edge of the picture rather than off the edge of the road.
 *
 * It does mean a car leaving on the right and its wrapped copy arriving on
 * the left are on screen together for a moment. That is what a street looks
 * like, so it is left alone.
 */
const STREET_W = (COLS + 3) * CELL;

// ── a canvas that may not exist ─────────────────────────────────────────
// Textures are drawn once and cached for the life of the page: a rebuild on a
// new seed reuses them, so changing the board does not re-noise the asphalt.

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

/** A fixed noise source, so the road looks the same on every visit. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cache = new Map();
function texture(key, make) {
  if (cache.has(key)) return cache.get(key);
  const t = make();
  if (t) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
  }
  cache.set(key, t);
  return t;
}

/** Worn asphalt: aggregate, patches, the odd crack, and darker wheel tracks. */
function asphaltTexture() {
  return texture("asphalt", () => {
    const made = canvas2d(512, 512);
    if (!made) return null;
    const { c, ctx } = made;
    const rand = rng(99);
    ctx.fillStyle = "#23272c";
    ctx.fillRect(0, 0, 512, 512);

    // Large slow blotches first: a road is never one colour, and without this
    // the aggregate below reads as uniform sandpaper.
    for (let i = 0; i < 90; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const r = 30 + rand() * 120;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const light = rand() > 0.5;
      g.addColorStop(0, light ? "rgba(62,68,76,0.16)" : "rgba(12,14,17,0.2)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // Aggregate. Small, plentiful and low contrast; chippings read as grain
    // rather than as a pattern only if no single one of them is visible.
    for (let i = 0; i < 26000; i++) {
      const v = rand();
      const s = 0.7 + rand() * 1.5;
      ctx.fillStyle = v > 0.72
        ? `rgba(118,124,132,${0.1 + rand() * 0.16})`
        : `rgba(8,10,13,${0.1 + rand() * 0.2})`;
      ctx.fillRect(rand() * 512, rand() * 512, s, s);
    }

    // A few repairs and cracks. Three of each: enough that the eye finds one,
    // few enough that the tiling does not announce itself.
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = "rgba(14,16,20,0.5)";
      ctx.lineWidth = 1 + rand() * 1.6;
      ctx.beginPath();
      let x = rand() * 512;
      let y = rand() * 512;
      ctx.moveTo(x, y);
      for (let k = 0; k < 7; k++) {
        x += (rand() - 0.5) * 90;
        y += (rand() - 0.5) * 90;
        ctx.lineTo(x, y);
      }
      ctx.stroke();

      ctx.fillStyle = "rgba(44,48,54,0.22)";
      const pw = 50 + rand() * 90;
      const ph = 40 + rand() * 70;
      ctx.fillRect(rand() * 512, rand() * 512, pw, ph);
    }
    return new THREE.CanvasTexture(c);
  });
}

/** Paving slabs for the kerb and the median. */
function concreteTexture() {
  return texture("concrete", () => {
    const made = canvas2d(256, 256);
    if (!made) return null;
    const { c, ctx } = made;
    const rand = rng(7);
    ctx.fillStyle = "#555e68";
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = rand() > 0.5
        ? `rgba(130,140,152,${0.06 + rand() * 0.14})`
        : `rgba(30,34,40,${0.06 + rand() * 0.14})`;
      ctx.fillRect(rand() * 256, rand() * 256, 1.2, 1.2);
    }
    // Slab seams. Four across, two down, offset, so the sidewalk reads as laid
    // rather than poured.
    ctx.strokeStyle = "rgba(24,28,33,0.55)";
    ctx.lineWidth = 2;
    for (let i = 0; i <= 4; i++) {
      const x = (i * 256) / 4;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, 128);
    ctx.lineTo(256, 128);
    ctx.stroke();
    return new THREE.CanvasTexture(c);
  });
}

/** The far bank: grass, mown, with clumps. */
function grassTexture() {
  return texture("grass", () => {
    const made = canvas2d(256, 256);
    if (!made) return null;
    const { c, ctx } = made;
    const rand = rng(31);
    ctx.fillStyle = "#2f4026";
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 60; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const r = 14 + rand() * 46;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rand() > 0.5 ? "rgba(74,98,52,0.3)" : "rgba(22,32,18,0.3)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Blades, leaning one way, because mown grass has a nap.
    for (let i = 0; i < 9000; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      ctx.strokeStyle = rand() > 0.45
        ? `rgba(96,126,66,${0.1 + rand() * 0.3})`
        : `rgba(26,38,22,${0.1 + rand() * 0.3})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 1 + rand() * 2, y - 2 - rand() * 3);
      ctx.stroke();
    }
    return new THREE.CanvasTexture(c);
  });
}

/** A dashed lane divider, baked with its gaps so one plane draws the lot. */
function dashTexture() {
  return texture("dash", () => {
    const made = canvas2d(64, 16);
    if (!made) return null;
    const { c, ctx } = made;
    ctx.clearRect(0, 0, 64, 16);
    const g = ctx.createLinearGradient(0, 0, 0, 16);
    g.addColorStop(0, "rgba(226,232,238,0.5)");
    g.addColorStop(0.5, "rgba(236,241,246,1)");
    g.addColorStop(1, "rgba(226,232,238,0.5)");
    ctx.fillStyle = g;
    ctx.fillRect(2, 0, 36, 16);
    return new THREE.CanvasTexture(c);
  });
}

/** A soft round pool of light, for the street lamps. */
function poolTexture() {
  return texture("pool", () => {
    const made = canvas2d(128, 128);
    if (!made) return null;
    const { c, ctx } = made;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,244,222,0.95)");
    g.addColorStop(0.35, "rgba(255,230,186,0.42)");
    g.addColorStop(1, "rgba(255,220,170,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  });
}

/** A headlight cone, brightest at the bumper and fading down the road. */
function beamTexture() {
  return texture("beam", () => {
    const made = canvas2d(192, 128);
    if (!made) return null;
    const { c, ctx } = made;
    ctx.clearRect(0, 0, 192, 128);
    if ("filter" in ctx) ctx.filter = "blur(11px)";
    ctx.fillStyle = "rgba(255,246,226,0.95)";
    ctx.beginPath();
    ctx.moveTo(0, 54);
    ctx.lineTo(0, 74);
    ctx.lineTo(188, 10);
    ctx.lineTo(188, 118);
    ctx.closePath();
    ctx.fill();
    if ("filter" in ctx) ctx.filter = "none";
    const fade = ctx.createLinearGradient(0, 0, 192, 0);
    fade.addColorStop(0, "rgba(0,0,0,0)");
    fade.addColorStop(0.45, "rgba(0,0,0,0.3)");
    fade.addColorStop(1, "rgba(0,0,0,1)");
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 192, 128);
    ctx.globalCompositeOperation = "source-over";
    return new THREE.CanvasTexture(c);
  });
}

/** Mottled frog skin. Blotches, and a paler belly band low down. */
function skinTexture(key, base, blotch, pale) {
  return texture(`skin-${key}`, () => {
    const made = canvas2d(256, 128);
    if (!made) return null;
    const { c, ctx } = made;
    const rand = rng(17);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 128);
    // Sphere UVs put v=0 at the top, so the lower band is the underside.
    const belly = ctx.createLinearGradient(0, 64, 0, 128);
    belly.addColorStop(0, "rgba(0,0,0,0)");
    belly.addColorStop(1, pale);
    ctx.fillStyle = belly;
    ctx.fillRect(0, 64, 256, 64);
    // v = 0 is the top of a sphere's UVs, so the band across the top of the
    // image is the frog's back -- the only part of it the camera ever sees.
    ctx.fillStyle = blotch;
    ctx.globalAlpha = 0.22;
    ctx.fillRect(0, 0, 256, 16);
    for (let i = 0; i < 170; i++) {
      const x = rand() * 256;
      const y = rand() * 70;
      const r = 4 + rand() * 13;
      ctx.fillStyle = blotch;
      ctx.globalAlpha = 0.26 + rand() * 0.42;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * (0.45 + rand() * 0.6), rand() * 3.14, 0, 6.283);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    return new THREE.CanvasTexture(c);
  });
}

// ── the sky, for reflections ────────────────────────────────────────────

/**
 * A dusk sky, pre-filtered into an environment map.
 *
 * This is what makes the paint read as paint. One directional light gives a
 * clearcoat exactly one highlight, which looks like plastic; an environment
 * gives it a horizon to reflect, and the cars stop looking moulded.
 */
export function installEnvironment(renderer) {
  const made = canvas2d(512, 256);
  if (!made) return null;
  const { c, ctx } = made;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#2b3d58");
  g.addColorStop(0.44, "#445a78");
  g.addColorStop(0.53, "#78787c");
  g.addColorStop(0.58, "#8a7258");
  g.addColorStop(0.64, "#3a3d42");
  g.addColorStop(1, "#1c2026");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);
  // The sun, low and off to one side, matching the directional light.
  const s = ctx.createRadialGradient(118, 138, 0, 118, 138, 74);
  s.addColorStop(0, "rgba(255,242,214,0.9)");
  s.addColorStop(1, "rgba(255,210,150,0)");
  ctx.fillStyle = s;
  ctx.fillRect(44, 64, 148, 148);

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const env = pmrem.fromEquirectangular(tex).texture;
  pmrem.dispose();
  tex.dispose();
  return env;
}

// ── materials ───────────────────────────────────────────────────────────

const mat = {};

function materials() {
  if (mat.ready) return mat;

  const asphalt = asphaltTexture();
  if (asphalt) {
    asphalt.repeat.set(STREET_W / 3.2, (ROAD_TO - ROAD_FROM + 1) / 3.2);
  }
  mat.asphalt = new THREE.MeshStandardMaterial({
    color: asphalt ? 0xffffff : 0x24282e,
    map: asphalt,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.3,
  });

  const concrete = concreteTexture();
  if (concrete) concrete.repeat.set(STREET_W / 1.5, 1);
  mat.concrete = new THREE.MeshStandardMaterial({
    color: concrete ? 0xffffff : 0x565f69,
    map: concrete,
    roughness: 0.92,
    metalness: 0,
    envMapIntensity: 0.3,
  });

  const grass = grassTexture();
  if (grass) grass.repeat.set(STREET_W / 1.8, 1);
  mat.grass = new THREE.MeshStandardMaterial({
    color: grass ? 0xffffff : 0x31412a,
    map: grass,
    roughness: 1,
    metalness: 0,
    envMapIntensity: 0.22,
  });

  mat.kerb = new THREE.MeshStandardMaterial({ color: 0x4a535e, roughness: 0.88, envMapIntensity: 0.3 });
  mat.kerbTop = new THREE.MeshStandardMaterial({ color: 0x78838f, roughness: 0.8, envMapIntensity: 0.4 });
  mat.planter = new THREE.MeshStandardMaterial({ color: 0x2b3a24, roughness: 1 });

  const dash = dashTexture();
  mat.dash = new THREE.MeshBasicMaterial({
    map: dash,
    color: 0xe6ecf2,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  });
  mat.paintLine = new THREE.MeshBasicMaterial({
    color: 0xdde4ea,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  // Worn almost away. At full strength it is the brightest thing on the board
  // and the eye goes to it instead of to the traffic.
  mat.zebra = new THREE.MeshBasicMaterial({
    color: 0xbcc6cf,
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
  });

  const pool = poolTexture();
  mat.pool = new THREE.MeshBasicMaterial({
    map: pool,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.2,
  });
  const beam = beamTexture();
  mat.beam = new THREE.MeshBasicMaterial({
    map: beam,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.17,
  });

  // Rough rather than mirror-smooth, and barely touched by the environment.
  // At envMapIntensity 1.5 the near-black glass reflected the whole warm
  // horizon band on any face turned towards it, which painted a tan panel
  // down the side of every car and swallowed the paint colour underneath.
  mat.glass = new THREE.MeshPhysicalMaterial({
    color: 0x0c131c,
    roughness: 0.42,
    metalness: 0,
    transparent: true,
    opacity: 0.92,
    envMapIntensity: 0.4,
    clearcoat: 0.6,
    clearcoatRoughness: 0.3,
  });
  mat.dark = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.72, metalness: 0.12 });
  mat.rubber = new THREE.MeshStandardMaterial({ color: 0x0e1012, roughness: 0.95, metalness: 0 });
  mat.chrome = new THREE.MeshStandardMaterial({ color: 0x9aa2a9, roughness: 0.42, metalness: 0.8, envMapIntensity: 0.55 });
  mat.lampWhite = new THREE.MeshStandardMaterial({
    color: 0xfff3dc, emissive: 0xfff0cc, emissiveIntensity: 2.6, roughness: 0.3,
  });
  mat.lampRed = new THREE.MeshStandardMaterial({
    color: 0xff5a46, emissive: 0xff3b24, emissiveIntensity: 1.9, roughness: 0.35,
  });
  mat.sign = new THREE.MeshStandardMaterial({
    color: 0xd8c38c, emissive: 0xc8a35a, emissiveIntensity: 0.5, roughness: 0.5,
  });

  mat.ready = true;
  return mat;
}

/** City traffic: mostly greys and dark blues, with the odd bit of colour. */
const PAINTS = [
  0x252d36, 0x7a838c, 0xa8b0b7, 0x44556a, 0x161c23,
  0x5e322c, 0x27454f, 0x33432f, 0x656c73, 0x44302a,
];

const paintCache = new Map();
function paintMaterial(color) {
  if (!paintCache.has(color)) {
    // Metalness 0.36 with a near-mirror clearcoat was reflecting the sky
    // harder than the paint was showing through it: every roof took the dark
    // blue of the zenith and every end panel took the warm band at the
    // horizon, so a light grey van came out navy on top and tan at the ends.
    // Paint is a dielectric. Almost no metalness, a soft clear layer, and an
    // environment that fills rather than colours.
    paintCache.set(color, new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.45,
      metalness: 0.05,
      clearcoat: 0.3,
      clearcoatRoughness: 0.28,
      envMapIntensity: 0.4,
    }));
  }
  return paintCache.get(color);
}

// ── extruding a side elevation ──────────────────────────────────────────

/** A rectangle, as a profile, so a slab and a wedge are written the same way. */
const rect = (x0, x1, y0, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/**
 * Turn a side elevation into a solid.
 *
 * `yScale` squashes the elevation before extruding. The camera leans back
 * sixty degrees, which costs a lane most of its depth on screen -- cos 58 of a
 * cell -- while giving anything standing in it sin 58 of its height. So a box
 * van drawn at a truthful height covers nearly two lanes of screen and hides
 * the traffic behind it. The tall vehicles are squashed until each one sits
 * inside roughly one lane, which is the projection's price and worth paying.
 *
 * Profiles are written nose-first, because that is how you picture a car, and
 * flipped here so the finished model faces +x. Flipping reverses the polygon's
 * winding, which would turn the end caps inside out, so the signed area is
 * measured and the points put back in order if it came out negative.
 */
function extrude(profile, length, width, bevel = 0.012, yScale = 1) {
  const pts = profile.map(([x, y]) => [length / 2 - x, y * yScale]);
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    area += x1 * y2 - x2 * y1;
  }
  if (area < 0) pts.reverse();

  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();

  const useBevel = bevel > 0;
  const depth = useBevel ? Math.max(0.01, width - bevel * 2) : width;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: useBevel,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: 0,
    bevelSegments: 1,
    curveSegments: 1,
    steps: 1,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

// ── the vehicles ────────────────────────────────────────────────────────
//
// Every profile is written nose at x = 0, tail at x = length, heights in cells
// above the road. A wheel radius near a fifth of the body height is what stops
// these reading as toys: get that ratio wrong and no amount of silhouette saves
// it.

const KINDS = {
  sedan: {
    length: 0.94, width: 0.56, wheelR: 0.085, axles: [0.2, 0.75],
    parts: [
      { m: "paint", w: 1, p: [[0, 0.115], [0.012, 0.2], [0.05, 0.228], [0.23, 0.246], [0.9, 0.246], [0.94, 0.2], [0.94, 0.112]] },
      { m: "glass", w: 0.88, bevel: 0, p: [[0.33, 0.242], [0.405, 0.372], [0.645, 0.374], [0.765, 0.25]] },
      { m: "paint", w: 0.9, bevel: 0, p: rect(0.4, 0.65, 0.366, 0.378) },
      { m: "dark", w: 1.01, bevel: 0, p: rect(0.015, 0.06, 0.13, 0.175) },
      { m: "dark", w: 1.01, bevel: 0, p: rect(0.9, 0.935, 0.135, 0.185) },
      { m: "chrome", w: 0.72, bevel: 0, p: rect(0.24, 0.9, 0.243, 0.252) },
    ],
    lights: { front: 0.03, rear: 0.915, y: 0.19, spread: 0.33, h: 0.042, w: 0.075 },
  },
  hatch: {
    length: 0.9, width: 0.55, wheelR: 0.084, axles: [0.19, 0.72],
    parts: [
      { m: "paint", w: 1, p: [[0, 0.118], [0.012, 0.2], [0.05, 0.23], [0.22, 0.25], [0.885, 0.254], [0.9, 0.21], [0.9, 0.115]] },
      { m: "glass", w: 0.88, bevel: 0, p: [[0.3, 0.246], [0.375, 0.382], [0.775, 0.386], [0.88, 0.256]] },
      { m: "paint", w: 0.9, bevel: 0, p: rect(0.38, 0.72, 0.378, 0.39) },
      { m: "dark", w: 1.01, bevel: 0, p: rect(0.015, 0.06, 0.132, 0.178) },
      { m: "dark", w: 1.01, bevel: 0, p: rect(0.86, 0.9, 0.14, 0.2) },
    ],
    lights: { front: 0.03, rear: 0.875, y: 0.192, spread: 0.32, h: 0.044, w: 0.07 },
  },
  coupe: {
    length: 0.95, width: 0.56, wheelR: 0.082, axles: [0.21, 0.77],
    parts: [
      { m: "paint", w: 1, p: [[0, 0.1], [0.01, 0.175], [0.05, 0.2], [0.22, 0.222], [0.9, 0.226], [0.95, 0.19], [0.95, 0.098]] },
      { m: "glass", w: 0.88, bevel: 0, p: [[0.29, 0.218], [0.4, 0.336], [0.58, 0.34], [0.87, 0.232]] },
      { m: "paint", w: 0.9, bevel: 0, p: rect(0.4, 0.58, 0.332, 0.344) },
      { m: "dark", w: 1.01, bevel: 0, p: rect(0.012, 0.055, 0.112, 0.152) },
      { m: "chrome", w: 0.7, bevel: 0, p: rect(0.22, 0.92, 0.222, 0.231) },
    ],
    lights: { front: 0.028, rear: 0.925, y: 0.168, spread: 0.34, h: 0.034, w: 0.085 },
  },
  suv: {
    yScale: 0.94,
    length: 0.96, width: 0.585, wheelR: 0.097, axles: [0.21, 0.76],
    parts: [
      { m: "paint", w: 1, p: [[0, 0.13], [0.014, 0.235], [0.055, 0.272], [0.235, 0.292], [0.94, 0.296], [0.96, 0.25], [0.96, 0.128]] },
      { m: "glass", w: 0.88, bevel: 0, p: [[0.3, 0.288], [0.375, 0.44], [0.815, 0.444], [0.925, 0.3]] },
      { m: "paint", w: 0.9, bevel: 0, p: rect(0.38, 0.81, 0.436, 0.45) },
      { m: "dark", w: 0.52, bevel: 0, p: rect(0.42, 0.78, 0.45, 0.466) },
      { m: "dark", w: 1.01, bevel: 0, p: rect(0.016, 0.065, 0.14, 0.2) },
      { m: "dark", w: 1.01, bevel: 0, p: rect(0.92, 0.96, 0.145, 0.21) },
    ],
    lights: { front: 0.035, rear: 0.93, y: 0.222, spread: 0.33, h: 0.046, w: 0.08 },
  },
  cab: {
    yScale: 0.95,
    length: 0.95, width: 0.57, wheelR: 0.086, axles: [0.2, 0.76],
    paintLock: 0xdca82e,
    parts: [
      { m: "paint", w: 1, p: [[0, 0.118], [0.012, 0.202], [0.05, 0.232], [0.23, 0.25], [0.91, 0.25], [0.95, 0.205], [0.95, 0.115]] },
      { m: "glass", w: 0.88, bevel: 0, p: [[0.32, 0.246], [0.4, 0.378], [0.65, 0.38], [0.775, 0.254]] },
      { m: "paint", w: 0.9, bevel: 0, p: rect(0.4, 0.65, 0.372, 0.384) },
      // The roof sign, which is the whole reason a yellow car reads as a taxi.
      { m: "sign", w: 0.26, bevel: 0, p: rect(0.47, 0.585, 0.384, 0.418) },
      { m: "dark", w: 1.01, bevel: 0, p: rect(0.015, 0.06, 0.132, 0.18) },
      { m: "dark", w: 1.01, bevel: 0, p: rect(0.91, 0.945, 0.138, 0.19) },
    ],
    lights: { front: 0.03, rear: 0.92, y: 0.192, spread: 0.33, h: 0.042, w: 0.075 },
  },
  van: {
    yScale: 0.7,
    length: 1.82, width: 0.58, wheelR: 0.098, axles: [0.32, 1.5],
    parts: [
      { m: "paint", w: 1, p: [[0, 0.135], [0.018, 0.26], [0.075, 0.315], [0.2, 0.35], [1.8, 0.355], [1.82, 0.3], [1.82, 0.132]] },
      { m: "paint", w: 0.99, p: [[0.3, 0.348], [0.335, 0.6], [1.78, 0.605], [1.8, 0.352]] },
      { m: "glass", w: 0.9, bevel: 0, p: [[0.09, 0.346], [0.17, 0.59], [0.295, 0.598], [0.295, 0.346]] },
      { m: "glass", w: 1.03, bevel: 0, p: rect(0.36, 0.72, 0.4, 0.55) },
      { m: "paint", w: 0.96, bevel: 0, p: rect(0.33, 1.78, 0.6, 0.614) },
      { m: "dark", w: 1.008, bevel: 0, p: rect(0.02, 0.08, 0.15, 0.215) },
      { m: "dark", w: 1.008, bevel: 0, p: rect(0.2, 1.8, 0.345, 0.362) },
    ],
    lights: { front: 0.04, rear: 1.78, y: 0.235, spread: 0.34, h: 0.05, w: 0.085 },
  },
  pickup: {
    yScale: 0.74,
    length: 1.84, width: 0.59, wheelR: 0.1, axles: [0.34, 1.48],
    parts: [
      { m: "paint", w: 1, p: [[0, 0.14], [0.02, 0.26], [0.08, 0.31], [0.26, 0.345], [1.84, 0.35], [1.84, 0.138]] },
      { m: "paint", w: 0.99, p: [[0.33, 0.343], [0.43, 0.575], [0.82, 0.58], [0.88, 0.346]] },
      { m: "glass", w: 1.03, bevel: 0, p: [[0.375, 0.36], [0.45, 0.555], [0.8, 0.56], [0.85, 0.362]] },
      { m: "paint", w: 0.96, bevel: 0, p: rect(0.44, 0.81, 0.572, 0.586) },
      { m: "paint", w: 1, p: rect(0.9, 1.84, 0.345, 0.45) },
      { m: "dark", w: 0.84, bevel: 0, p: rect(0.95, 1.78, 0.348, 0.372) },
      { m: "dark", w: 1.008, bevel: 0, p: rect(0.022, 0.085, 0.155, 0.225) },
      { m: "chrome", w: 0.9, bevel: 0, p: rect(0, 0.03, 0.17, 0.26) },
    ],
    lights: { front: 0.05, rear: 1.805, y: 0.245, spread: 0.33, h: 0.055, w: 0.09 },
  },
  boxTruck: {
    yScale: 0.62,
    length: 1.86, width: 0.6, wheelR: 0.102, axles: [0.33, 1.44],
    paintLock: 0xb9c0c6,
    parts: [
      { m: "paint", w: 1, p: [[0, 0.145], [0.022, 0.27], [0.08, 0.32], [0.28, 0.35], [1.86, 0.355], [1.86, 0.142]] },
      { m: "paint", w: 0.99, p: [[0.3, 0.348], [0.38, 0.555], [0.66, 0.56], [0.7, 0.35]] },
      { m: "glass", w: 1.03, bevel: 0, p: [[0.33, 0.362], [0.395, 0.535], [0.645, 0.54], [0.675, 0.362]] },
      { m: "paint", w: 1, p: rect(0.72, 1.86, 0.348, 0.72) },
      { m: "dark", w: 1.006, bevel: 0, p: rect(0.73, 1.85, 0.69, 0.725) },
      { m: "dark", w: 1.006, bevel: 0, p: rect(0.73, 1.85, 0.35, 0.378) },
      { m: "dark", w: 1.008, bevel: 0, p: rect(0.024, 0.09, 0.16, 0.235) },
    ],
    lights: { front: 0.05, rear: 1.83, y: 0.255, spread: 0.33, h: 0.056, w: 0.09 },
  },
  bus: {
    yScale: 0.66,
    length: 1.88, width: 0.615, wheelR: 0.105, axles: [0.36, 1.56],
    paintLock: 0x3b5a76,
    parts: [
      { m: "paint", w: 1, p: [[0, 0.16], [0.03, 0.42], [0.04, 0.66], [1.85, 0.665], [1.88, 0.42], [1.88, 0.155]] },
      { m: "glass", w: 1.03, bevel: 0, p: rect(0.05, 0.2, 0.33, 0.6) },
      { m: "glass", w: 1.03, bevel: 0, p: rect(0.25, 1.82, 0.38, 0.575) },
      { m: "paint", w: 0.96, bevel: 0, p: rect(0.06, 1.84, 0.66, 0.676) },
      { m: "dark", w: 1.008, bevel: 0, p: rect(0.03, 1.86, 0.19, 0.225) },
      { m: "dark", w: 0.3, bevel: 0, p: rect(0.62, 0.66, 0.2, 0.6) },
    ],
    lights: { front: 0.055, rear: 1.845, y: 0.21, spread: 0.32, h: 0.05, w: 0.1 },
  },
};

/**
 * The two pools, weighted by repetition.
 *
 * A flat list made one short vehicle in five a taxi, which on easy mode -- all
 * short vehicles -- put five yellow cabs on screen at once. Repeating the
 * ordinary cars is the cheapest way to say "and one of these now and then"
 * without a second mechanism for it.
 */
const SHORT_KINDS = ["sedan", "hatch", "suv", "coupe", "sedan", "hatch", "suv", "coupe", "cab"];
const LONG_KINDS = ["van", "pickup", "boxTruck", "van", "pickup", "bus"];

/**
 * Which vehicle sits in a given slot.
 *
 * Mixed from the seed, the row and the slot, so the same board always looks
 * the same -- a rebuild on the same seed must not reshuffle the traffic -- and
 * so two lanes do not come out as the same convoy.
 */
export function vehicleKindFor(seed, row, index, len) {
  let h = (seed * 2654435761 + row * 40503 + index * 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0;
  const pool = len >= 2 ? LONG_KINDS : SHORT_KINDS;
  return pool[h % pool.length];
}

/** Paint for a slot, unless the kind insists (a taxi is yellow or it is not). */
export function paintFor(seed, row, index, kind) {
  const locked = KINDS[kind]?.paintLock;
  if (locked !== undefined) return locked;
  let h = (seed * 374761393 + row * 668265263 + index * 2654435761) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x27d4eb2d) >>> 0;
  return PAINTS[h % PAINTS.length];
}

/** The three attributes every geometry here has, and the size of each item. */
const WELD_ATTRS = [["position", 3], ["normal", 3], ["uv", 2]];

/**
 * Concatenate geometries into one.
 *
 * three ships `mergeGeometries` in its examples folder, which is an ES module
 * that the test runner does not transform, so importing it takes the whole
 * page down under jest while working perfectly in the browser. Thirty lines
 * here is cheaper than teaching the shared jest config about node_modules,
 * and all these geometries are the same three attributes anyway.
 */
function weld(geos) {
  const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  if (parts.length === 1) {
    if (parts[0] !== geos[0]) geos[0].dispose();
    return parts[0];
  }

  const vertices = parts.reduce((a, g) => a + g.getAttribute("position").count, 0);
  const out = new THREE.BufferGeometry();
  for (const [name, size] of WELD_ATTRS) {
    const data = new Float32Array(vertices * size);
    let at = 0;
    for (const g of parts) {
      const src = g.getAttribute(name);
      const count = g.getAttribute("position").count;
      // A geometry without this attribute still has to occupy its own slice,
      // or everything after it in the buffer shifts and the mesh shears.
      if (src) data.set(src.array.subarray(0, count * size), at);
      at += count * size;
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  parts.forEach((g) => g.dispose());
  geos.forEach((g) => g.dispose());
  out.computeBoundingSphere();
  return out;
}

const templates = new Map();

/** Build one of each kind, once. Instances are clones of these. */
function template(kind) {
  if (templates.has(kind)) return templates.get(kind);
  const m = materials();
  const spec = KINDS[kind];
  const buckets = new Map();
  const push = (name, geo) => {
    if (!buckets.has(name)) buckets.set(name, []);
    buckets.get(name).push(geo);
  };

  const ys = spec.yScale ?? 1;
  for (const part of spec.parts) {
    push(part.m, extrude(part.p, spec.length, spec.width * part.w, part.bevel ?? 0.012, ys));
  }

  // Wheels. Four tyres and four hub faces, all welded in with everything else
  // of their material: at this camera you see the top third of a tyre, and a
  // spinning one is indistinguishable from a still one.
  const r = spec.wheelR * Math.sqrt(ys);
  const tyreW = Math.min(0.1, spec.width * 0.17);
  const zOut = spec.width / 2 - tyreW * 0.45;
  for (const ax of spec.axles) {
    for (const side of [-1, 1]) {
      const tyre = new THREE.CylinderGeometry(r, r, tyreW, 16);
      tyre.rotateX(Math.PI / 2);
      tyre.translate(spec.length / 2 - ax, r, side * zOut);
      push("rubber", tyre);

      const hub = new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.014, 14);
      hub.rotateX(Math.PI / 2);
      hub.translate(spec.length / 2 - ax, r, side * (zOut + tyreW / 2));
      push("chrome", hub);
    }
  }

  // Lamps.
  const L = spec.lights;
  for (const side of [-1, 1]) {
    const hz = side * spec.width * L.spread;
    const head = new THREE.BoxGeometry(0.03, L.h * ys, L.w);
    head.translate(spec.length / 2 - L.front, L.y * ys, hz);
    push("lampWhite", head);

    const tail = new THREE.BoxGeometry(0.028, L.h * 0.85 * ys, L.w * 0.9);
    tail.translate(spec.length / 2 - L.rear, L.y * ys, hz);
    push("lampRed", tail);
  }

  const group = new THREE.Group();
  for (const [name, geos] of buckets) {
    const mesh = new THREE.Mesh(weld(geos), m[name]);
    if (name === "paint") {
      mesh.userData.paint = true;
      mesh.castShadow = true;
      // Deliberately not receiving. One shadow-map texel covers about two
      // centimetres of a car at this board's coverage, which is coarser than
      // the features it would be shadowing, so self-shadowing produced acne
      // in bands down the side of every van and shaded nothing worth having.
      // The road receives; the traffic only casts.
      mesh.receiveShadow = false;
    }
    group.add(mesh);
  }

  // The light the car throws down the road. Flat on the tarmac, additive, and
  // bright enough to be the thing that says the street is lit at dusk.
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.38), m.beam);
  beam.rotation.x = -Math.PI / 2;
  beam.position.set(spec.length / 2 + 0.3, 0.008, 0);
  beam.renderOrder = 2;
  group.add(beam);

  group.userData.spec = spec;
  templates.set(kind, group);
  return group;
}

/** An instance of a kind, painted, facing +x. */
export function buildVehicle(kind, color) {
  const inst = template(kind).clone();
  const paint = paintMaterial(color);
  inst.traverse((o) => {
    if (o.userData.paint) o.material = paint;
  });
  return inst;
}

// ── the street ──────────────────────────────────────────────────────────

/** A flat marking lying on the tarmac. */
function marking(material, w, d, x, z, y = 0.004) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, y, z);
  mesh.renderOrder = 1;
  return mesh;
}

/**
 * A raised slab with a kerb face: the sidewalk, the median and the far bank.
 *
 * Box faces take their own material, so the top can be paving or grass while
 * the four sides stay concrete. That is the whole trick to a kerb that reads
 * as a kerb rather than as a coloured step.
 */
function slab(row, topMaterial, m) {
  const geo = new THREE.BoxGeometry(STREET_W, RAISE, CELL);
  const mesh = new THREE.Mesh(geo, [m.kerb, m.kerb, topMaterial, m.kerb, m.kerb, m.kerb]);
  mesh.position.set(0, RAISE / 2, laneZ(row));
  mesh.receiveShadow = true;
  return mesh;
}

/** The bright worn lip along the top of a kerb, facing the road. */
function kerbLip(z, m) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(STREET_W, 0.016, 0.055), m.kerbTop);
  mesh.position.set(0, RAISE - 0.004, z);
  return mesh;
}

/**
 * Build the street a world is crossed on.
 *
 * Returns the group plus the lane furniture the game loop never touches, so
 * the caller can dispose it and rebuild on a new seed.
 */
export function buildStreet() {
  const m = materials();
  const g = new THREE.Group();

  const roadDepth = (ROAD_TO - ROAD_FROM + 1) * CELL;
  const roadZ = (laneZ(ROAD_FROM) + laneZ(ROAD_TO)) / 2;
  const tarmac = new THREE.Mesh(new THREE.PlaneGeometry(STREET_W, roadDepth), m.asphalt);
  tarmac.rotation.x = -Math.PI / 2;
  tarmac.position.set(0, 0, roadZ);
  tarmac.receiveShadow = true;
  g.add(tarmac);

  // Markings. Solid at the kerbs and the median, dashed between lanes running
  // the same way as each other.
  const edges = [laneZ(ROAD_FROM) - CELL / 2, laneZ(5) + CELL / 2, laneZ(7) - CELL / 2, laneZ(ROAD_TO) + CELL / 2];
  for (const z of edges) g.add(marking(m.paintLine, STREET_W, 0.05, 0, z));

  for (const row of [1, 2, 3, 4, 7, 8, 9, 10]) {
    const z = laneZ(row) + CELL / 2;
    const dashes = new THREE.Mesh(new THREE.PlaneGeometry(STREET_W, 0.05), m.dash.clone());
    dashes.material.map = m.dash.map;
    dashes.rotation.x = -Math.PI / 2;
    dashes.position.set(0, 0.004, z);
    dashes.renderOrder = 1;
    if (dashes.material.map) {
      dashes.material.map = dashes.material.map.clone();
      dashes.material.map.needsUpdate = true;
      dashes.material.map.wrapS = THREE.RepeatWrapping;
      dashes.material.map.repeat.set(STREET_W / 1.1, 1);
    }
    g.add(dashes);
  }

  // A zebra crossing down the middle three columns. It changes nothing about
  // the rules -- you may cross anywhere -- but it is the one marking that says
  // what this road is for, and it happens to point at the start square.
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.3;
    for (const [from, to] of [[ROAD_FROM, 5], [7, ROAD_TO]]) {
      const depth = (to - from + 1) * CELL - 0.1;
      const z = (laneZ(from) + laneZ(to)) / 2;
      g.add(marking(m.zebra, 0.13, depth, x, z, 0.005));
    }
  }

  // The kerb, the median and the far bank.
  g.add(slab(ROWS - 1, m.concrete, m));
  g.add(kerbLip(laneZ(ROWS - 1) - CELL / 2 + 0.03, m));

  g.add(slab(6, m.concrete, m));
  g.add(kerbLip(laneZ(6) - CELL / 2 + 0.03, m));
  g.add(kerbLip(laneZ(6) + CELL / 2 - 0.03, m));
  const planter = new THREE.Mesh(new THREE.PlaneGeometry(STREET_W - 0.5, 0.34), m.planter);
  planter.rotation.x = -Math.PI / 2;
  planter.position.set(0, RAISE + 0.002, laneZ(6));
  g.add(planter);

  g.add(slab(GOAL_ROW, m.grass, m));
  g.add(kerbLip(laneZ(GOAL_ROW) + CELL / 2 - 0.03, m));

  // Lamplight, from lamps standing off the board. A pole tall enough to be a
  // real street lamp is tall enough to lean across two lanes of traffic in
  // this projection and hide a car behind it, so what is drawn is the pool of
  // light rather than the thing casting it.
  for (const z of [laneZ(6), laneZ(ROWS - 1) - 0.2, laneZ(GOAL_ROW) + 0.2]) {
    for (const x of [-3.1, 0, 3.1]) {
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), m.pool);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(x, 0.006, z);
      pool.renderOrder = 1;
      g.add(pool);
    }
  }

  return g;
}

// ── the frogs ───────────────────────────────────────────────────────────

let sphereGeo = null;
function sphere() {
  if (!sphereGeo) sphereGeo = new THREE.SphereGeometry(1, 20, 14);
  return sphereGeo;
}

/**
 * A capsule running from one point to another.
 *
 * Limbs were first written as capsules placed at a position and turned by a
 * pair of eyeballed Euler angles, and they came out as sausages floating
 * beside the frog with daylight at every joint. Giving the two ends instead
 * and solving for the rotation makes a joint something the geometry cannot
 * miss.
 */
function bone(ax, ay, az, bx, by, bz, r) {
  const dir = new THREE.Vector3(bx - ax, by - ay, bz - az);
  const len = Math.max(0.001, dir.length());
  const geo = new THREE.CapsuleGeometry(r, len, 3, 8);
  geo.translate(0, len / 2, 0);
  geo.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()),
  );
  geo.translate(ax, ay, az);
  return geo;
}

/**
 * A frog.
 *
 * Built facing -z, which is the way to the far bank, and built for the one
 * view it is ever seen from: a camera thirty degrees above the horizon, behind
 * it. That is what decides the whole shape. The eyes sit proud on top of the
 * skull with the pupils on their upper outer faces, because a pupil on the
 * front of the head is a pupil the player never sees, and two dark dots on
 * top of a shape is the entire difference between a frog and a bean. The hind
 * legs are folded knees-up-and-out beside the body for the same reason: from
 * behind, the folded knee is the frog's most recognisable outline.
 *
 * `userData.setHop(k)` swings the hips back and straightens the knees as k
 * goes from nought to one, so a leap is a leap rather than a slide.
 */
export function buildFrog({ key, base, blotch, pale, iris }) {
  const g = new THREE.Group();
  const skin = skinTexture(key, base, blotch, pale);
  const body = new THREE.MeshStandardMaterial({
    color: skin ? 0xffffff : new THREE.Color(base),
    map: skin,
    roughness: 0.44,
    metalness: 0.02,
    envMapIntensity: 0.6,
  });
  const dark = new THREE.MeshStandardMaterial({ color: 0x0d0b08, roughness: 0.26, envMapIntensity: 0.8 });
  const eye = new THREE.MeshStandardMaterial({
    color: iris, roughness: 0.2, metalness: 0.05,
    emissive: iris, emissiveIntensity: 0.3, envMapIntensity: 0.9,
  });
  const glint = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const mesh = (geo, material, pos, scale) => {
    const o = new THREE.Mesh(geo, material);
    if (pos) o.position.set(...pos);
    if (scale) o.scale.set(...scale);
    o.castShadow = true;
    return o;
  };

  const trunk = new THREE.Group();
  // Rump, back and head as three overlapping ovoids, so the silhouette
  // narrows towards the snout instead of being one egg.
  trunk.add(mesh(sphere(), body, [0, 0.105, 0.065], [0.168, 0.104, 0.175]));
  trunk.add(mesh(sphere(), body, [0, 0.108, -0.07], [0.152, 0.1, 0.135]));
  trunk.add(mesh(sphere(), body, [0, 0.098, -0.185], [0.134, 0.086, 0.115]));
  trunk.add(mesh(sphere(), body, [0, 0.088, -0.262], [0.1, 0.066, 0.072]));
  trunk.add(mesh(sphere(), dark, [0, 0.058, -0.283], [0.082, 0.011, 0.027]));

  for (const side of [-1, 1]) {
    const ex = side * 0.073;
    trunk.add(mesh(sphere(), body, [ex, 0.158, -0.162], [0.066, 0.062, 0.064]));
    trunk.add(mesh(sphere(), eye, [ex * 1.08, 0.192, -0.172], [0.05, 0.046, 0.046]));
    trunk.add(mesh(sphere(), dark, [ex * 1.16, 0.213, -0.182], [0.036, 0.03, 0.031]));
    trunk.add(mesh(sphere(), glint, [ex * 0.86, 0.222, -0.196], [0.013, 0.011, 0.009]));
    // Front legs, folded under the chest. Barely visible, and the chest looks
    // propped rather than beached without them.
    trunk.add(mesh(bone(side * 0.086, 0.078, -0.128, side * 0.113, 0.028, -0.205, 0.021), body));
    trunk.add(mesh(sphere(), body, [side * 0.118, 0.02, -0.225], [0.04, 0.014, 0.05]));
  }
  g.add(trunk);

  const joints = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.112, 0.098, 0.048);

    const knee = new THREE.Group();
    // Out, back and a little up: the knee stands above the hip on a resting
    // frog, which is what makes the folded leg read.
    knee.position.set(side * 0.078, 0.016, 0.108);
    hip.add(mesh(bone(0, 0, 0, knee.position.x, knee.position.y, knee.position.z, 0.032), body));

    const ankle = new THREE.Vector3(side * -0.014, -0.078, -0.118);
    knee.add(mesh(bone(0, 0, 0, ankle.x, ankle.y, ankle.z, 0.023), body));
    // A webbed hind foot, splayed outwards and flat on the ground.
    const foot = mesh(sphere(), body, [ankle.x + side * 0.012, ankle.y + 0.004, ankle.z - 0.045], [0.052, 0.015, 0.07]);
    foot.rotation.y = side * -0.3;
    knee.add(foot);

    hip.add(knee);
    g.add(hip);
    joints.push({ hip, knee, side });
  }

  g.userData.setHop = (k) => {
    const e = Math.max(0, Math.min(1, k));
    for (const j of joints) {
      j.hip.rotation.x = e * 0.75;
      j.hip.rotation.z = j.side * e * -0.3;
      j.knee.rotation.x = -e * 1.05;
    }
    trunk.scale.set(1 - e * 0.06, 1 - e * 0.1, 1 + e * 0.14);
    trunk.rotation.x = -e * 0.2;
  };
  g.userData.materials = [body, dark, eye, glint];
  g.scale.setScalar(1.12);
  return g;
}

export const FROG_SKINS = {
  // A golden poison frog and a green tree frog. Both real animals, and they
  // happen to be the two colours the rest of the page is already using.
  player: { key: "player", base: "#d7ab5d", blotch: "#7d5a1e", pale: "rgba(246,226,176,0.9)", iris: 0xf2cf72 },
  ai: { key: "ai", base: "#6ecf96", blotch: "#235f3d", pale: "rgba(206,240,206,0.85)", iris: 0xf0c85e },
};

/** Free everything a group owns. Materials are shared, so they are left alone. */
export function disposeTree(root) {
  root.traverse((o) => {
    o.geometry?.dispose?.();
  });
}

/**
 * Throw away every cached texture, material and template.
 *
 * The caches are what make a rebuild on a new seed cheap, and they are also
 * what makes unmounting dangerous: the page's teardown walks the scene and
 * disposes whatever it finds, and what it finds includes geometry that a
 * template still holds a reference to. Mount the board a second time -- which
 * React does by itself in development -- and it would hand the GPU buffers
 * that no longer exist. So the caches are emptied with the scene, together,
 * and the next mount pays to build them again.
 */
export function resetScenery() {
  for (const t of cache.values()) t?.dispose?.();
  cache.clear();
  for (const g of templates.values()) disposeTree(g);
  templates.clear();
  for (const m of paintCache.values()) m.dispose();
  paintCache.clear();
  for (const key of Object.keys(mat)) {
    if (key === "ready") continue;
    mat[key]?.dispose?.();
    delete mat[key];
  }
  mat.ready = false;
  sphereGeo?.dispose();
  sphereGeo = null;
}
