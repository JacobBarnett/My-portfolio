// Turning a car spec into something three.js can draw.
//
// The split is deliberate: cars.mjs knows what the cars are and loft.mjs knows
// how a skin is built, both without three.js and both under test. This file
// only does assembly — geometry objects, materials, textures, placement — and
// it is the one part that has to be judged by looking at it.
//
// Panel gaps, door handles, the charge port, the window frame and the lamps are
// all painted into textures rather than modelled. That is not a shortcut: a
// shut line is a 3 mm feature on a 4.7 m car, so modelling it would need a
// mesh fine enough to resolve it everywhere, and at the size this card is drawn
// a painted line and a modelled one are the same pixels for a thousandth of
// the cost. It is also how the real screen does it.

import * as THREE from "three";
import { rings, archedRings, loft, capByHeight, join } from "./loft.mjs";
import { car as compile, V, mirrorV } from "./cars.mjs";

const TEX_W = 2048;
const TEX_H = 512;

function buffer({ position, uv, index }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(index instanceof Uint32Array ? index : new Uint32Array(index), 1));
  g.computeVertexNormals();
  g.computeBoundingBox();
  return g;
}

function canvas(w, h) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  return [el, el.getContext("2d")];
}

function texture(el, { srgb = true } = {}) {
  const tex = new THREE.CanvasTexture(el);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// ── the paint ─────────────────────────────────────────────────────────────

/**
 * Everything written on the bodywork, in the body's own texture space.
 *
 * u runs nose to tail. v runs around the section: the loft writes v = j/RING_N
 * and index j is the same place on the body at every station, so the landmarks
 * in `V` hold all the way along and a line drawn between two of them stays on
 * the panel it belongs to. The near side of the car is the low half of v and
 * the far side the high half, mirrored.
 *
 * The colour map is a multiplier over the paint, so white leaves the paint
 * alone and grey darkens it. That is why the gaps disappear on a black car:
 * they do on a real one too.
 */
function paintMaps(c, dayMode) {
  const [colEl, col] = canvas(TEX_W, TEX_H);
  const [emEl, em] = canvas(TEX_W, TEX_H);
  const U = (x) => (x / c.length) * TEX_W;
  const Y = (v) => v * TEX_H;

  col.fillStyle = "#ffffff";
  col.fillRect(0, 0, TEX_W, TEX_H);
  em.fillStyle = "#000000";
  em.fillRect(0, 0, TEX_W, TEX_H);

  // Both sides of the car, so a feature is written once.
  const both = (draw) => {
    draw(Y, 1);
    draw((v) => Y(mirrorV(v)), -1);
  };

  // The underside and the lower valances are never lit, and leaving them in
  // body colour is the single biggest giveaway that a car is a shell.
  both((y) => {
    const grad = col.createLinearGradient(0, y(0), 0, y(V.sill + 0.012));
    grad.addColorStop(0, "#1c1c1c");
    grad.addColorStop(0.55, "#3a3a3a");
    grad.addColorStop(1, "#ffffff");
    col.fillStyle = grad;
    col.fillRect(0, Math.min(y(0), y(V.sill + 0.012)), TEX_W, Math.abs(y(V.sill + 0.012) - y(0)));
  });

  // Bumper intakes, front and rear, in matte black.
  const intake = (u0, u1) => both((y) => {
    col.fillStyle = "#2a2c2e";
    const top = y(V.flank - 0.004);
    const bot = y(V.sill);
    col.fillRect(U(u0), Math.min(top, bot), U(u1) - U(u0), Math.abs(bot - top));
  });
  intake(0, 0.055 * c.length);
  intake(0.955 * c.length, c.length);

  // The seal where the bodywork meets the glass. It goes at the shoulder,
  // where the narrower canopy actually lands on the body — not at V.top,
  // which is the centreline of the hidden cabin floor and never visible.
  both((y) => {
    col.fillStyle = "#2b2e33";
    col.fillRect(U(c.glassFrom), y(0.3) - 2, U(c.glassTo) - U(c.glassFrom), 4);
  });

  // Panel gaps. A gap is a dark line with a lighter edge beside it, because
  // the panel edge catches light while the gap itself does not.
  const gap = (x, v0, v1) => {
    const a = Y(v0);
    const b = Y(v1);
    const y0 = Math.min(a, b);
    const h = Math.abs(b - a);
    col.fillStyle = "rgba(255,255,255,0.3)";
    col.fillRect(U(x) - 4, y0, 3, h);
    col.fillStyle = "#8d8d8d";
    col.fillRect(U(x) - 1, y0, 2, h);
  };
  // Doors: down the side, stopping at the glass.
  for (const x of c.shuts) {
    gap(x, V.under, 0.306);
    gap(x, mirrorV(0.306), mirrorV(V.under));
  }
  // Bonnet and boot: across the top, and NOT down the flank — run them the
  // full way round and the boot shut cuts straight through the rear wheel
  // arch, which is where this came from.
  for (const x of c.lids) gap(x, V.wide, mirrorV(V.wide));
  // A character line down the flank. Every one of these cars has one; it is
  // what stops the side reading as a single slab.
  both((y) => {
    col.fillStyle = "rgba(0,0,0,0.1)";
    col.fillRect(U(0.08 * c.length), y(V.flank) - 2, U(0.86 * c.length) - U(0.08 * c.length), 4);
    col.fillStyle = "rgba(255,255,255,0.22)";
    col.fillRect(U(0.08 * c.length), y(V.flank) + 2, U(0.86 * c.length) - U(0.08 * c.length), 3);
  });

  // Flush door handles and the charge port.
  for (const x of c.handles) {
    both((y) => {
      col.fillStyle = "#2f3134";
      const h = 13;
      col.fillRect(U(x) - 34, y(V.shoulder) - h / 2, 68, h);
      col.fillStyle = "rgba(255,255,255,0.3)";
      col.fillRect(U(x) - 34, y(V.shoulder) - h / 2, 68, 3);
    });
  }
  // The port is on one side only — the car's near-side rear quarter.
  col.fillStyle = "#26282b";
  col.fillRect(U(c.charge) - 20, Y(mirrorV(V.shoulder)) - 26, 40, 52);

  // The lamps: dark lens in the colour map so the paint does not show
  // through, and the light itself in the emissive map.
  const lamp = (spec) => {
    const x0 = U(spec.u[0] * c.length);
    const x1 = U(spec.u[1] * c.length);
    both((y, side) => {
      void side;
      const a = y(spec.v[0]);
      const b = y(spec.v[1]);
      const top = Math.min(a, b);
      const h = Math.abs(b - a);
      col.fillStyle = "#15171a";
      col.fillRect(x0, top, x1 - x0, h);
      // The lens is brightest where the reflector is and fades to its ends.
      const grad = em.createLinearGradient(x0, 0, x1, 0);
      grad.addColorStop(0, spec.inner ?? spec.color);
      grad.addColorStop(0.5, spec.color);
      grad.addColorStop(1, "#000000");
      em.fillStyle = grad;
      em.fillRect(x0, top + h * 0.16, x1 - x0, h * 0.68);
    });
  };
  for (const spec of c.lights.head) lamp(spec);
  for (const spec of c.lights.tail) lamp(spec);

  // Parked in the dark the car shows its position lights and not much else.
  if (!dayMode) {
    em.globalCompositeOperation = "source-over";
  }

  return {
    map: texture(colEl),
    emissiveMap: texture(emEl),
  };
}

/**
 * The window frame, in the greenhouse's own texture space.
 *
 * u runs from the base of the windscreen to the back of the cabin, v around
 * the canopy: v = 0 is the near-side beltline, v ≈ 0.5 the roof centreline and
 * v ≈ 1 the far-side beltline. So a pillar is a stripe of constant u limited to
 * the low and high bands — stopping it short of the middle is what keeps it
 * off a glass roof.
 */
function glassMaps(c) {
  const W = 1536;
  const H = 512;
  const [colEl, col] = canvas(W, H);
  const [rghEl, rgh] = canvas(W, H);

  col.fillStyle = "#121a24";
  col.fillRect(0, 0, W, H);
  // One texture carrying two maps: three reads .r for the clearcoat and .g
  // for the roughness, so the greenhouse needs one upload rather than two.
  // Glass is full lacquer and mirror-smooth; trim is bare matte plastic.
  //
  // The clearcoat channel is what matters. A lacquer layer reflects the
  // studio whatever colour sits under it, so with clearcoat left at 1
  // everywhere the black cowl panel at the base of the windscreen — which
  // faces almost straight up — came back a pale grey band across the glass
  // however black it was painted.
  rgh.fillStyle = "rgb(255, 18, 0)";
  rgh.fillRect(0, 0, W, H);

  // Glass is darkest where it is most steeply raked and lifts across the flat
  // of the roof, which is where the sky lands on it.
  const sheen = col.createLinearGradient(0, 0, 0, H);
  sheen.addColorStop(0, "rgba(150,185,225,0)");
  sheen.addColorStop(0.33, "rgba(150,185,225,0.18)");
  sheen.addColorStop(0.5, "rgba(180,210,240,0.3)");
  sheen.addColorStop(0.67, "rgba(150,185,225,0.18)");
  sheen.addColorStop(1, "rgba(150,185,225,0)");
  col.fillStyle = sheen;
  col.fillRect(0, 0, W, H);

  // Seals, frame and pillars.
  //
  // These are gloss black on a real car, so at this size they do not read by
  // being darker than the glass — they are not darker than the glass. They
  // read by being MATTE where the glass is a mirror. Painting them into the
  // colour map alone is why the first attempt came out as one smooth dark
  // bubble with no cabin in it; the roughness is what separates them.
  const frame = (x, y, w, h) => {
    col.fillStyle = "#05070a";
    col.fillRect(x, y, w, h);
    // Little lacquer, moderately matte. Any rougher and the trim stops
    // reflecting one direction and starts integrating the whole studio,
    // which is brighter than the one direction the glass beside it is
    // reflecting — so the pillars come out as pale patches on a dark roof,
    // the exact opposite of a car.
    rgh.fillStyle = "rgb(34, 86, 0)";
    rgh.fillRect(x, y, w, h);
  };
  frame(0, 0, W * 0.034, H);
  frame(W * 0.972, 0, W * 0.028, H);
  frame(0, 0, W, H * 0.062);
  frame(0, H * 0.938, W, H * 0.062);
  for (const [u0, u1, reach] of c.pillars) {
    frame(W * u0, 0, W * (u1 - u0), H * reach);
    frame(W * u0, H * (1 - reach), W * (u1 - u0), H * reach);
  }
  // No seam across the roof pane. There is one on the real car, but any
  // trim laid across a roof catches the studio's zenith and reads as a pale
  // bar, and a pale bar across the roof is worse than no bar at all.

  return { map: texture(colEl), rough: texture(rghEl, { srgb: false }) };
}

// ── the wheels ────────────────────────────────────────────────────────────

function buildWheel(c, mats) {
  const g = new THREE.Group();
  const R = c.wheelR;
  const rim = c.rimR;
  const w = c.tyreW;
  const spec = c.wheel;

  // The tyre as a revolved profile: sidewalls that bulge, shoulders that turn
  // over, a flat-ish tread. A plain cylinder reads as a wheel off a toy.
  const prof = [
    [rim, -w / 2],
    [rim + (R - rim) * 0.3, -w * 0.52],
    [R * 0.93, -w * 0.5],
    [R * 0.995, -w * 0.38],
    [R, -w * 0.3],
    [R, w * 0.3],
    [R * 0.995, w * 0.38],
    [R * 0.93, w * 0.5],
    [rim + (R - rim) * 0.3, w * 0.52],
    [rim, w / 2],
  ].map(([r, z]) => new THREE.Vector2(r, z));
  const tyre = new THREE.Mesh(new THREE.LatheGeometry(prof, 56), mats.tyre);
  tyre.rotation.x = Math.PI / 2;
  g.add(tyre);

  const face = w / 2 - spec.dish;

  // The barrel behind the spokes, so you see dark depth between them rather
  // than straight through the car.
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(rim * 0.99, rim * 0.99, w * 0.9, 40, 1, true), mats.wheelFace);
  barrel.rotation.x = Math.PI / 2;
  g.add(barrel);

  const back = new THREE.Mesh(new THREE.CircleGeometry(rim * 0.99, 40), mats.wheelFace);
  back.position.z = -w * 0.3;
  g.add(back);

  // Brake disc and caliper, visible between the spokes.
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(rim * 0.74, rim * 0.74, 0.022, 36), mats.disc);
  disc.rotation.x = Math.PI / 2;
  disc.position.z = -w * 0.12;
  g.add(disc);
  const caliper = new THREE.Mesh(new THREE.BoxGeometry(rim * 0.3, rim * 0.52, 0.05), mats.caliper);
  caliper.position.set(-rim * 0.42, rim * 0.3, -w * 0.12);
  caliper.rotation.z = 0.6;
  g.add(caliper);

  // Spokes, laid in the plane of the wheel.
  const inner = rim * spec.spokeIn;
  const outer = rim * 0.93;
  const len = outer - inner;
  const spokeGeo = new THREE.BoxGeometry(len, rim * spec.spokeW, 0.034);
  for (let i = 0; i < spec.spokes; i++) {
    const a = (i / spec.spokes) * Math.PI * 2;
    const s = new THREE.Mesh(spokeGeo, mats.wheelMetal);
    s.position.set(Math.cos(a) * (inner + len / 2), Math.sin(a) * (inner + len / 2), face - 0.02);
    s.rotation.z = a;
    g.add(s);
  }

  // The rim lip, which is the brightest thing on a wheel.
  const lip = new THREE.Mesh(new THREE.TorusGeometry(rim * 0.955, 0.016, 10, 48), mats.wheelMetal);
  lip.position.z = face - 0.012;
  g.add(lip);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(rim * 0.2, rim * 0.2, 0.026, 24), mats.wheelCap);
  hub.rotation.x = Math.PI / 2;
  hub.position.z = face;
  g.add(hub);

  return g;
}

// ── assembly ──────────────────────────────────────────────────────────────

/**
 * Build a car, centred on the origin and standing on y = 0.
 *
 * The nose points down −x and the tail up +x, so a camera out at +x +z sees it
 * from behind and to one side — the three-quarter the real screen parks it at.
 *
 * @returns {{group: THREE.Group, size: THREE.Vector3, spec: object, dispose: () => void}}
 */
export function buildCar(key, { dayMode = false } = {}) {
  const c = compile(key);
  const group = new THREE.Group();
  const bin = [];
  const keep = (x) => {
    bin.push(x);
    return x;
  };

  const maps = paintMaps(c, dayMode);
  keep(maps.map);
  keep(maps.emissiveMap);

  const paint = keep(new THREE.MeshPhysicalMaterial({
    color: c.paint.color,
    metalness: c.paint.metalness,
    roughness: c.paint.roughness,
    clearcoat: c.paint.clearcoat,
    clearcoatRoughness: c.paint.clearcoatRoughness,
    map: maps.map,
    emissive: 0xffffff,
    emissiveMap: maps.emissiveMap,
    emissiveIntensity: dayMode ? 0.75 : 1.35,
    envMapIntensity: c.key === "cybertruck" ? 1.15 : 1.25,
    flatShading: c.faceted,
  }));

  const green = glassMaps(c);
  keep(green.map);
  keep(green.rough);
  const glass = keep(new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: green.map,
    roughnessMap: green.rough,
    clearcoatMap: green.rough,
    metalness: 0.05,
    roughness: 1,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMapIntensity: 2.0,
    flatShading: c.faceted,
    // The canopy is a surface, not a solid, and if the winding ever comes out
    // the other way round a one-sided version of it disappears entirely.
    side: THREE.DoubleSide,
  }));

  const mats = {
    tyre: keep(new THREE.MeshPhysicalMaterial({ color: 0x15171a, roughness: 0.88, metalness: 0, clearcoat: 0.12, clearcoatRoughness: 0.8 })),
    wheelFace: keep(new THREE.MeshStandardMaterial({ color: c.wheel.face, roughness: 0.62, metalness: 0.35, side: THREE.DoubleSide })),
    wheelMetal: keep(new THREE.MeshPhysicalMaterial({ color: c.wheel.metal, roughness: 0.26, metalness: 0.88, clearcoat: 0.5, clearcoatRoughness: 0.2 })),
    wheelCap: keep(new THREE.MeshStandardMaterial({ color: c.wheel.cap, roughness: 0.4, metalness: 0.6 })),
    disc: keep(new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.38, metalness: 0.85 })),
    caliper: keep(new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.55, metalness: 0.4 })),
    trim: keep(new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.7, metalness: 0.15 })),
  };

  // The body: one skin from nose to tail, capped at both ends. The caps get
  // their own vertices, so the bumper edge stays a crease instead of being
  // smoothed into the panel.
  const body = rings({ from: 0, to: c.length, stations: c.stations, station: c.bodyStation });
  const skin = loft(body.rings, { us: body.us });
  const nose = capByHeight(body.rings[0], { u: 0.004 });
  const tail = capByHeight(body.rings[body.rings.length - 1], { flip: true, u: 0.996 });
  const bodyMesh = new THREE.Mesh(keep(buffer(join([skin, nose, tail]))), paint);
  bodyMesh.castShadow = true;
  group.add(bodyMesh);

  // The greenhouse: an open canopy, no floor, so you are not looking at the
  // underside of a lid through the windscreen.
  const canopy = archedRings({
    from: c.glassFrom, to: c.glassTo, stations: c.glassStations, station: c.glassStation,
  });
  const last = canopy.rings.length - 1;
  const glassMesh = new THREE.Mesh(keep(buffer(join([
    loft(canopy.rings, { us: canopy.us, wrap: false }),
    // capByHeight joins the arc's two ends on its way round, so the fan
    // covers exactly the opening — the base of the windscreen at one end and
    // the back of the cabin at the other. u sits in the seal at the edge of
    // the sheet, so both come out as black trim rather than as glass.
    capByHeight(canopy.rings[0], { u: 0.012 }),
    capByHeight(canopy.rings[last], { flip: true, u: 0.988 }),
  ]))), glass);
  group.add(glassMesh);

  // Wheels. Built once and cloned: four identical groups of a dozen meshes
  // each is the one place on this model where the draw calls would add up.
  const wheel = buildWheel(c, mats);
  for (const x of [c.frontAxle, c.rearAxle]) {
    for (const side of [1, -1]) {
      const w = wheel.clone();
      w.position.set(x, c.wheelR, (side * c.track) / 2);
      if (side < 0) w.rotation.y = Math.PI;
      group.add(w);
    }
  }

  // Mirrors, placed by their outer tip so the car measures the published width
  // across them.
  const m = c.mirror;
  // Hang the mirror off the body's own surface rather than off a fixed
  // height. Sized and placed against `shoulder` and `half` at its station, it
  // lands on the car; given absolute numbers it floats beside the window like
  // a brick, which is what the first pass did.
  // Anchored where the glass meets the body — the top corner of the door,
  // which is where a door mirror is actually bolted. Anchoring at `half`
  // instead puts it at the car's widest point, 20 cm BELOW the beltline, so
  // the arm has to span a gap that is mostly vertical and the pod ends up
  // hanging in mid-air beside the window.
  const root = c.shoulder(m.x);
  const inner = c.glassHalf(m.x);
  const span = Math.max(0.08, m.out - inner);
  const podY = root + m.rise;
  for (const side of [1, -1]) {
    const z = side * (inner + span * 0.58);
    const pod = new THREE.Mesh(new THREE.BoxGeometry(m.d, m.h * 0.7, span * 0.86), paint);
    pod.position.set(m.x, podY, z);
    pod.rotation.y = side * 0.13;
    group.add(pod);
    // The glass looks back down the car, so it sits on the pod's rear face.
    const lens = new THREE.Mesh(new THREE.BoxGeometry(m.d * 0.2, m.h * 0.52, span * 0.7), mats.trim);
    lens.position.set(m.x + m.d * 0.47, podY, z);
    lens.rotation.y = side * 0.13;
    group.add(lens);
    // The sail that actually holds a door mirror on, from the shoulder up to
    // the pod and standing proud of the body rather than buried inside it.
    const sail = new THREE.Mesh(
      new THREE.BoxGeometry(m.d * 0.72, podY - root + m.h * 0.85, span * 0.62),
      mats.trim,
    );
    sail.position.set(m.x - m.d * 0.1, (podY + root) / 2 - 0.015, side * (inner + span * 0.3));
    group.add(sail);
  }

  // A contact shadow rather than a shadow map. The card has no ground to
  // receive one, and at this size a soft footprint reads better than a
  // 1024-texel map whose every texel is two centimetres of car.
  const [shEl, sh] = canvas(512, 256);
  const halo = sh.createRadialGradient(256, 128, 10, 256, 128, 190);
  halo.addColorStop(0, "rgba(0,0,0,0.5)");
  halo.addColorStop(0.45, "rgba(0,0,0,0.3)");
  halo.addColorStop(1, "rgba(0,0,0,0)");
  sh.fillStyle = halo;
  sh.fillRect(0, 0, 512, 256);
  for (const ax of [c.frontAxle, c.rearAxle]) {
    for (const side of [1, -1]) {
      const px = (ax / c.length) * 512;
      const pz = 128 + (side * (c.track / 2) / (c.width * 1.5)) * 128;
      const spot = sh.createRadialGradient(px, pz, 2, px, pz, 44);
      spot.addColorStop(0, "rgba(0,0,0,0.55)");
      spot.addColorStop(1, "rgba(0,0,0,0)");
      sh.fillStyle = spot;
      sh.fillRect(px - 44, pz - 44, 88, 88);
    }
  }
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(c.length * 1.3, c.width * 1.5),
    keep(new THREE.MeshBasicMaterial({
      map: keep(texture(shEl)), transparent: true, depthWrite: false,
      opacity: dayMode ? 0.75 : 0.5,
    })),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(c.length / 2, 0.004, 0);
  group.add(shadow);

  // Centre it on its own wheelbase rather than on its bounding box: a long
  // front overhang would otherwise shift the car sideways in the frame.
  group.position.x = -c.length / 2;

  return {
    group,
    spec: c,
    size: new THREE.Vector3(c.length, c.height, c.width),
    dispose: () => {
      for (const x of bin) x.dispose?.();
      group.traverse((o) => {
        if (o.isMesh && !bin.includes(o.geometry)) o.geometry.dispose();
      });
    },
  };
}
