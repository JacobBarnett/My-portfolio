// The motor, generated from the dimensions Atlas publishes, and taken apart.
//
// Every measurement in this file comes from their spec page: overall
// diameter, overall height, base height, stator diameter, stator stack
// height, mounting hole spacing, shaft diameter, the bearing designation,
// and the 14-pole 12-slot configuration. Nothing is styled to taste. Change
// the catalogue entry and the geometry changes with it, which is the point:
// this is the same trick as reading a dimension table and getting a car
// back, applied to the thing Atlas actually sells.
//
// It comes apart. Click a part and the assembly separates along its axis the
// way it would on a bench, with the part named and its numbers quoted next
// to it. A motor is nine things, and which of those nine fails first is the
// whole question this page exists to answer.
//
// Where a number is not published it is derived here and labelled as
// derived. The 3.5 mm between the published stator diameter and the
// published bell diameter has to be divided up between the bell wall, the
// back iron, the magnet and the air gap; that division is mine. The split is
// stated on the part cards rather than hidden in the mesh.
//
// Two things on screen are driven by the physics rather than by animation:
// the bell turns at the speed the solver found, and the windings glow with
// the temperature the thermal model predicts. Neither is decoration. If the
// design cooks, you watch it cook.

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { bearingSpec, geometryOf, partSpecs } from "../anatomy.mjs";
import { ironbow, thermalScale } from "../thermography.mjs";

/** Real speed is unwatchable. 20,000 RPM at 60fps is a strobe, not a motor. */
export const SPIN_DIVISOR = 220;

export { bearingSpec, geometryOf, partSpecs };

const COPPER = 0xb87333;
const LAMINATION = 0x9aa1a7;
const MAGNET = 0x7c8694;
const BACK_IRON = 0x8d949b;
const BELL = 0x59616a;
const ANODIZE = 0x59616a;
const BRIGHT_STEEL = 0xc9ced2;
const LEAD = 0x3d4349;
const HIGHLIGHT = 0xcadef7;

/** A ring of `count` items, each placed and rotated about the shaft axis. */
function around(count, radius, fn) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    out.push(fn(a, Math.cos(a) * radius, Math.sin(a) * radius, i));
  }
  return out;
}

/** A closed rounded-rectangle loop in the local XY plane, hole along +Z. */
function roundedLoop(halfW, halfH, power = 3.4, n = 28) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    pts.push(
      new THREE.Vector3(
        Math.sign(c) * Math.pow(Math.abs(c), 2 / power) * halfW,
        Math.sign(s) * Math.pow(Math.abs(s), 2 / power) * halfH,
        0,
      ),
    );
  }
  return new THREE.CatmullRomCurve3(pts, true, "catmullrom", 0.4);
}

/** An annular sector, centred on angle 0, for one magnet tile. */
function sectorShape(rIn, rOut, halfAngle) {
  const s = new THREE.Shape();
  s.moveTo(Math.cos(-halfAngle) * rIn, Math.sin(-halfAngle) * rIn);
  s.absarc(0, 0, rIn, -halfAngle, halfAngle, false);
  s.lineTo(Math.cos(halfAngle) * rOut, Math.sin(halfAngle) * rOut);
  s.absarc(0, 0, rOut, halfAngle, -halfAngle, true);
  s.closePath();
  return s;
}

/**
 * One lamination: a slotted profile with tooth shoes and a centre bore.
 *
 * This is the shape that makes a stator read as a stator. A cylinder with
 * twelve boxes glued to it does not; the narrow necks and the wide shoes
 * are the whole visual signature, and they are also what the coils have to
 * fit between.
 */
function laminationShape(g, slots) {
  const pitch = (Math.PI * 2) / slots;
  const shoeHalf = pitch * 0.37;
  const neckHalf = pitch * 0.13;
  const pt = (r, a) => new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r);
  const pts = [];
  for (let i = 0; i < slots; i++) {
    const a = i * pitch;
    pts.push(pt(g.yokeR, a - neckHalf));
    pts.push(pt(g.shoeR, a - neckHalf));
    pts.push(pt(g.shoeR, a - shoeHalf));
    for (let k = 0; k <= 6; k++) pts.push(pt(g.statorR, a - shoeHalf + 2 * shoeHalf * (k / 6)));
    pts.push(pt(g.shoeR, a + shoeHalf));
    pts.push(pt(g.shoeR, a + neckHalf));
    for (let k = 0; k <= 4; k++) {
      pts.push(pt(g.yokeR, a + neckHalf + (pitch - 2 * neckHalf) * (k / 4)));
    }
  }
  const shape = new THREE.Shape(pts);
  const bore = new THREE.Path();
  bore.absarc(0, 0, g.boreR, 0, Math.PI * 2, true);
  shape.holes.push(bore);
  return { shape, neckHalf, shoeHalf, pitch };
}

/**
 * Build the motor.
 *
 * Returns the group, the rotor subgroup, the pickable meshes, and the nine
 * assemblies with the materials each one owns so a part can be lit on hover
 * without touching its neighbours.
 */
export function buildMotor(m) {
  const g = geometryOf(m);
  const group = new THREE.Group();
  const spun = new THREE.Group(); // bell, magnets, back iron, shaft: the rotor
  const junk = [];
  const pickable = [];
  const parts = new Map();

  const keep = (x) => {
    junk.push(x);
    return x;
  };
  const part = (key) => {
    if (!parts.has(key)) parts.set(key, { key, mats: [], meshes: [] });
    return parts.get(key);
  };

  /**
   * Place a mesh, file it under a part, and record where it explodes to.
   * `offset` is in millimetres, in the parent's frame.
   */
  const add = (parent, key, mesh, offset) => {
    mesh.userData.part = key;
    mesh.userData.home = mesh.position.clone();
    mesh.userData.offset = offset;
    parent.add(mesh);
    part(key).meshes.push(mesh);
    pickable.push(mesh);
    return mesh;
  };
  const mat = (key, options) => {
    const material = keep(new THREE.MeshStandardMaterial(options));
    // What this part looks like cold, kept so the thermal view is a view and
    // not a one-way change to the model.
    material.userData.cold = {
      color: material.color.getHex(),
      metalness: material.metalness,
      roughness: material.roughness,
    };
    part(key).mats.push(material);
    return material;
  };

  const R = g.R;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  /* ── base plate, four M3 holes at the published spacing, four screws ─── */
  const baseShape = new THREE.Shape();
  baseShape.absarc(0, 0, R * 0.95, 0, Math.PI * 2, false);
  const half = m.mount_spacing_mm / 2;
  const mounts = [[-half, -half], [half, -half], [half, half], [-half, half]];
  for (const [hx, hy] of mounts) {
    const hole = new THREE.Path();
    hole.absarc(hx, hy, 1.6, 0, Math.PI * 2, true);
    baseShape.holes.push(hole);
  }
  const baseMat = mat("base", { color: ANODIZE, metalness: 0.58, roughness: 0.46 });
  const base = new THREE.Mesh(
    keep(new THREE.ExtrudeGeometry(baseShape, {
      depth: g.baseH, bevelEnabled: false, curveSegments: 64,
    })),
    baseMat,
  );
  base.rotation.x = -Math.PI / 2;
  add(group, "base", base, V(0, -R * 0.9, 0));

  const screwMat = mat("base", { color: 0x7e868c, metalness: 0.95, roughness: 0.35 });
  // An M3 socket head is 5.5 mm across, so the head has to be wider than the
  // 3.2 mm clearance hole it sits on or it falls through the drawing.
  const headGeo = keep(new THREE.CylinderGeometry(2.3, 2.3, 1.6, 20));
  const shankGeo = keep(new THREE.CylinderGeometry(1.5, 1.5, g.baseH * 1.9, 12));
  for (const [hx, hy] of mounts) {
    const head = new THREE.Mesh(headGeo, screwMat);
    head.position.set(hx, g.baseH + 0.8, hy);
    add(group, "base", head, V(0, -R * 0.9, 0));
    const shank = new THREE.Mesh(shankGeo, screwMat);
    shank.position.set(hx, g.baseH * 0.1, hy);
    add(group, "base", shank, V(0, -R * 0.9, 0));
  }

  /* ── stator: a laminated stack in a bearing hub ─────────────────────── */
  const { shape, neckHalf } = laminationShape(g, m.slots);
  const layerH = g.stackH / g.layers;
  const lamGeo = keep(new THREE.ExtrudeGeometry(shape, {
    depth: layerH * 0.88, bevelEnabled: false, curveSegments: 24,
  }));
  const lamMat = mat("stator", { color: LAMINATION, metalness: 0.78, roughness: 0.36 });
  for (let i = 0; i < g.layers; i++) {
    const lam = new THREE.Mesh(lamGeo, lamMat);
    lam.rotation.x = -Math.PI / 2;
    lam.position.y = g.statorY - g.stackH / 2 + i * layerH;
    add(group, "stator", lam, V(0, 0, 0));
  }

  const hubMat = mat("stator", { color: 0x5d656c, metalness: 0.62, roughness: 0.48 });
  const hubH = g.stackH + 2 * g.bearingY;
  const hub = new THREE.Mesh(
    keep(new THREE.CylinderGeometry(g.hubR, g.hubR, hubH, 32, 1, true)),
    hubMat,
  );
  hub.position.y = g.statorY;
  add(group, "stator", hub, V(0, 0, 0));

  /* ── windings: four turns round each tooth neck ─────────────────────── */
  //
  // A loop lies in the plane spanned by the tangential and axial directions,
  // because that is the plane perpendicular to the tooth it is wound around.
  // The loops stack along the radius, filling the slot from the yoke out to
  // the shoe, which is where the copper actually goes.
  const rMid = (g.yokeR + g.shoeR) / 2;
  const neckW = 2 * rMid * Math.sin(neckHalf);
  const pitchArc = (2 * Math.PI * rMid) / m.slots;
  const bundleR = Math.max(
    0.18,
    Math.min((pitchArc - neckW) * 0.26, (g.shoeR - g.yokeR) * 0.24, g.stackH * 0.2),
  );
  const TURNS = 4;
  const wireR = bundleR * 0.52;
  const pitchR = (bundleR * 2 * 2.1) / TURNS;
  const loopGeo = keep(
    new THREE.TubeGeometry(
      roundedLoop(neckW / 2 + wireR * 1.5, g.stackH / 2 + bundleR * 0.95),
      56,
      wireR,
      7,
      true,
    ),
  );
  const windingMat = mat("windings", {
    color: COPPER,
    metalness: 0.58,
    roughness: 0.44,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
  });
  around(m.slots, 1, (a) => {
    for (let t = 0; t < TURNS; t++) {
      const r = rMid + (t - (TURNS - 1) / 2) * pitchR;
      const coil = new THREE.Mesh(loopGeo, windingMat);
      coil.position.set(Math.cos(a) * r, g.statorY, Math.sin(a) * r);
      // The hole points radially outward, because a tooth points outward and
      // the coil is wound around it. A vertical hole would be a ring lying
      // flat on the stator, which is not how anybody winds a motor.
      coil.rotation.y = Math.PI / 2 - a;
      // Coils come off a tooth radially, so that is the way they explode.
      add(group, "windings", coil, V(Math.cos(a) * R * 0.75, 0, Math.sin(a) * R * 0.75));
    }
    return null;
  });

  /* ── bearings: two shielded races, drawn shielded ───────────────────── */
  const b = g.bearing;
  const raceMat = mat("bearings", { color: 0x8f969b, metalness: 0.96, roughness: 0.26 });
  const shieldMat = mat("bearings", { color: 0xb6bcc0, metalness: 0.99, roughness: 0.1 });
  const ring = (rIn, rOut, h) => {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, rOut, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, rIn, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    return keep(new THREE.ExtrudeGeometry(shape, {
      depth: h, bevelEnabled: false, curveSegments: 28,
    }));
  };
  const outerGeo = ring(b.od / 2 - (b.od - b.bore) * 0.19, b.od / 2, b.width);
  const innerGeo = ring(b.bore / 2, b.bore / 2 + (b.od - b.bore) * 0.19, b.width);
  // The -2Z suffix is the shielded one, so a steel disc is what is actually
  // visible between the races. Drawing exposed balls would contradict the
  // designation Atlas publishes two lines above it.
  const shieldGeo = ring(
    b.bore / 2 + (b.od - b.bore) * 0.19,
    b.od / 2 - (b.od - b.bore) * 0.19,
    b.width * 0.3,
  );
  for (const side of [-1, 1]) {
    const y = g.statorY + side * g.bearingY;
    // Out to one side, clear of the winding bloom, with the two of them
    // offset from each other so neither hides behind the other.
    const off = V(-R * 1.95, side * R * 0.22, 0);
    const outer = new THREE.Mesh(outerGeo, raceMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = y - b.width / 2;
    add(group, "bearings", outer, off);
    const inner = new THREE.Mesh(innerGeo, raceMat);
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = y - b.width / 2;
    add(group, "bearings", inner, off);
    for (const face of [-1, 1]) {
      const shield = new THREE.Mesh(shieldGeo, shieldMat);
      shield.rotation.x = -Math.PI / 2;
      shield.position.y = y + face * (b.width / 2 - b.width * 0.3) - b.width * 0.15;
      add(group, "bearings", shield, off);
    }
  }

  /* ── phase leads: three wires out of twelve coils ───────────────────── */
  const leadMat = mat("leads", { color: LEAD, metalness: 0.12, roughness: 0.52 });
  for (let i = 0; i < 3; i++) {
    const a = Math.PI * (0.72 + i * 0.11);
    const at = (r, y) => V(Math.cos(a) * r, y, Math.sin(a) * r);
    const curve = new THREE.CatmullRomCurve3([
      at(rMid, g.statorY - g.stackH * 0.35),
      at(g.yokeR * 1.1, g.baseH + 1.6),
      at(R * 0.6, g.baseH * 0.5),
      at(R * 0.82, -R * 0.26),
      at(R * 0.9, -R * 0.52),
    ]);
    const lead = new THREE.Mesh(
      keep(new THREE.TubeGeometry(curve, 40, Math.max(0.2, R * 0.038), 7, false)),
      leadMat,
    );
    add(group, "leads", lead, V(0, -R * 0.9, 0));
  }

  /* ── rotor: bell, back iron, magnets, shaft ─────────────────────────── */
  const bellOffset = V(0, R * 2.2, 0);
  const bellMat = mat("bell", {
    color: BELL,
    metalness: 0.6,
    roughness: 0.3,
    transparent: true,
    opacity: 0.17,
    depthWrite: false,
  });
  // Ghosted rather than cut away. The bell is the part that turns, so a
  // window in it swings out of view half of every revolution and the motor
  // reads as a black can. A translucent shell keeps all nine parts visible
  // from any angle, which is the whole reason to draw the thing.
  const bell = new THREE.Mesh(
    keep(new THREE.CylinderGeometry(R, R, g.bellH - g.wall, 64, 1, true)),
    bellMat,
  );
  bell.position.y = g.baseH + (g.bellH - g.wall) / 2;
  add(spun, "bell", bell, bellOffset);

  const topShape = new THREE.Shape();
  topShape.absarc(0, 0, R, 0, Math.PI * 2, false);
  around(6, R * 0.62, (a, x, y) => {
    const vent = new THREE.Path();
    vent.absarc(x, y, R * 0.14, 0, Math.PI * 2, true);
    topShape.holes.push(vent);
    return null;
  });
  const top = new THREE.Mesh(
    keep(new THREE.ExtrudeGeometry(topShape, {
      depth: g.wall, bevelEnabled: false, curveSegments: 48,
    })),
    bellMat,
  );
  top.rotation.x = -Math.PI / 2;
  top.position.y = m.height_mm - g.wall;
  add(spun, "bell", top, bellOffset);

  const bossMat = mat("bell", { color: 0x50585f, metalness: 0.7, roughness: 0.36 });
  const boss = new THREE.Mesh(
    keep(new THREE.CylinderGeometry(g.shaftR * 2.4, g.shaftR * 2.4, g.wall * 2.6, 24)),
    bossMat,
  );
  boss.position.y = m.height_mm - g.wall - g.wall * 1.3;
  add(spun, "bell", boss, bellOffset);

  // The rotor is ghosted too, not just the bell. A solid back iron is a
  // closed opaque ring right across the stator, and fourteen solid magnet
  // tiles finish the job: assembled, they would hide the twelve wound teeth
  // that are the only reason to draw this. So the whole rotor is translucent
  // while it is together and solidifies as it comes apart, which is also
  // when you want to see each piece as a piece.
  const ironMat = mat("backiron", {
    color: BACK_IRON,
    metalness: 0.55,
    roughness: 0.46,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
  const ringShape = new THREE.Shape();
  ringShape.absarc(0, 0, R - g.wall, 0, Math.PI * 2, false);
  const ringHole = new THREE.Path();
  ringHole.absarc(0, 0, g.magOut, 0, Math.PI * 2, true);
  ringShape.holes.push(ringHole);
  const magnetH = Math.min(g.stackH * 1.45, g.bellH - g.wall * 2 - g.baseH * 0.3);
  const iron = new THREE.Mesh(
    keep(new THREE.ExtrudeGeometry(ringShape, {
      depth: magnetH + g.wall, bevelEnabled: false, curveSegments: 64,
    })),
    ironMat,
  );
  iron.rotation.x = -Math.PI / 2;
  iron.position.y = g.statorY - (magnetH + g.wall) / 2;
  add(spun, "backiron", iron, V(0, R * 1.4, 0));

  // Fourteen tiles bonded to the back iron, all the way round. A magnet in
  // an outrunner is a thin arc, not a block, and drawing it as a block
  // buries the stator it is supposed to surround.
  const arc = (Math.PI * 2) / m.poles;
  const magGeo = keep(new THREE.ExtrudeGeometry(
    sectorShape(g.magIn, g.magOut, arc * 0.39),
    { depth: magnetH, bevelEnabled: false, curveSegments: 6 },
  ));
  const magnetMat = mat("magnets", {
    color: MAGNET,
    metalness: 0.22,
    roughness: 0.64,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  for (let i = 0; i < m.poles; i++) {
    const tile = new THREE.Mesh(magGeo, magnetMat);
    // Z first, then X. Euler XYZ applies Z innermost, so spinning the tile
    // about Z turns it within its own flat plane and the X tip lays the ring
    // down flat. Doing it about Y instead tilts each tile out of the plane
    // and the ring of magnets becomes a handful of leaning sheets.
    tile.rotation.z = (i / m.poles) * Math.PI * 2;
    tile.rotation.x = -Math.PI / 2;
    tile.position.y = g.statorY - magnetH / 2;
    add(spun, "magnets", tile, V(0, R * 0.65, 0));
  }

  const shaftOffset = V(R * 1.95, R * 0.3, 0);
  const shaftMat = mat("shaft", { color: BRIGHT_STEEL, metalness: 0.98, roughness: 0.2 });
  const shaftLen = g.shaftTop - g.shaftBottom;
  const shaft = new THREE.Mesh(
    keep(new THREE.CylinderGeometry(g.shaftR, g.shaftR, shaftLen, 28)),
    shaftMat,
  );
  shaft.position.y = g.shaftBottom + shaftLen / 2;
  add(spun, "shaft", shaft, shaftOffset);

  const clip = new THREE.Mesh(
    keep(new THREE.TorusGeometry(g.shaftR + 0.3, 0.26, 8, 20)),
    shaftMat,
  );
  clip.rotation.x = Math.PI / 2;
  clip.position.y = g.shaftBottom + 0.9;
  add(spun, "shaft", clip, shaftOffset);

  const collar = new THREE.Mesh(
    keep(new THREE.CylinderGeometry(g.shaftR * 1.7, g.shaftR * 1.7, 1.2, 20)),
    shaftMat,
  );
  collar.position.y = m.height_mm + 0.9;
  add(spun, "shaft", collar, shaftOffset);

  bellMat.userData.ghost = 0.17;
  ironMat.userData.ghost = 0.24;
  magnetMat.userData.ghost = 0.34;

  group.add(spun);

  return {
    group,
    spun,
    pickable,
    parts: [...parts.values()],
    windingMat,
    bellMat,
    ironMat,
    magnetMat,
    junk,
    geom: g,
  };
}

/**
 * Metal with nothing to reflect reads as flat paint, so the studio does most
 * of the work here exactly as it does on the cars.
 */
export function studio(renderer) {
  const el = document.createElement("canvas");
  el.width = 256;
  el.height = 128;
  const g2 = el.getContext("2d");
  if (!g2) return null;
  const grad = g2.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, "#5a6470");
  grad.addColorStop(0.3, "#2a313a");
  grad.addColorStop(0.36, "#7e8b9c");
  grad.addColorStop(0.45, "#1c2128");
  grad.addColorStop(1, "#0a0c0e");
  g2.fillStyle = grad;
  g2.fillRect(0, 0, 256, 128);
  const tex = new THREE.CanvasTexture(el);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const pm = new THREE.PMREMGenerator(renderer);
  const out = pm.fromEquirectangular(tex).texture;
  pm.dispose();
  tex.dispose();
  return out;
}

/**
 * Key, rim and fill, shared so two scenes cannot drift apart.
 *
 * Returns them, because the thermal view has to be able to switch them off.
 * A standard material keeps a dielectric specular term even when its base
 * colour is black, so a lit thermal frame picks up a faint sheen that follows
 * the surface normal. That reads as shape, and in a false-colour image shape
 * and temperature are the same channel: two faces of one part at one
 * temperature would come out as two colours. Darkening the lights is not
 * enough; they go to zero.
 */
export function light(scene) {
  const ambient = new THREE.AmbientLight(0xffffff, 0.55);
  scene.add(ambient);
  const key = new THREE.DirectionalLight(0xfff4e6, 1.5);
  key.position.set(40, 60, 45);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fc4ff, 1.1);
  rim.position.set(-50, 20, -40);
  scene.add(rim);
  return [ambient, key, rim];
}

/** Hover labels, keyed the same as the part specs. */
/**
 * Which node each assembly belongs to in the four node network.
 *
 * Nine drawn parts, four computed temperatures, so some parts share one.
 * The base is bolted to the stator and the leads are the winding's own
 * terminations, so each takes that node. The bearings bridge the stationary
 * stator and the turning bell, so they are drawn at the mean of the two and
 * that is a drawing decision rather than a computed temperature.
 */
export const PART_NODE = {
  windings: "windings",
  leads: "windings",
  stator: "stator",
  base: "stator",
  magnets: "magnets",
  backiron: "bell",
  bell: "bell",
  shaft: "bell",
  bearings: ["stator", "bell"],
};

const LABELS = {
  bell: "Bell",
  magnets: "Magnets",
  backiron: "Back iron",
  shaft: "Shaft",
  bearings: "Bearings",
  stator: "Stator",
  windings: "Windings",
  base: "Base & mount",
  leads: "Phase leads",
};

/**
 * @param {object} props
 * @param {object} props.motor catalogue entry
 * @param {number} props.rpm solved shaft speed
 * @param {number} props.heat 0 at ambient, 1 at the binding limit
 * @param {boolean} props.thermal render as a thermal camera would, flat
 * @param {number} props.tempC the lump temperature, for the thermal palette
 * @param {object|null} props.nodeC per-node temperatures, when the four node
 *   network is driving the view. Falls back to tempC everywhere when absent.
 * @param {number} props.ambientC
 * @param {boolean} props.exploded assembly separated
 * @param {string|null} props.selected key of the part being inspected
 * @param {(key: string|null) => void} props.onPick
 * @param {(exploded: boolean) => void} props.onExplode
 */
export default function Motor3D({
  motor,
  rpm = 0,
  heat = 0,
  thermal = false,
  tempC = 25,
  nodeC = null,
  ambientC = 25,
  exploded = false,
  selected = null,
  onPick = () => {},
  onExplode = () => {},
}) {
  const mountRef = useRef(null);
  const hoverRef = useRef(null);
  const live = useRef({ rpm, heat, thermal, tempC, nodeC, ambientC, exploded, selected, hover: null });
  live.current = { ...live.current, rpm, heat, thermal, tempC, nodeC, ambientC, exploded, selected };
  const handlers = useRef({ onPick, onExplode });
  handlers.current = { onPick, onExplode };

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 4000);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const dom = renderer.domElement;
    // Vertical drags stay with the page so the stage never traps a scroll on
    // a phone; horizontal drags come to us and turn the motor.
    dom.style.touchAction = "pan-y";
    mount.appendChild(dom);

    const env = studio(renderer);
    scene.environment = env;
    const lights = light(scene);
    const lightLevels = lights.map((l) => l.intensity);

    const built = buildMotor(motor);
    // Sit it about its own middle so it turns on the spot.
    built.group.position.y = -motor.height_mm * 0.52;
    scene.add(built.group);

    // Framing is measured, not guessed. Every distance below comes from the
    // bounding box of what is actually being looked at, at both ends of the
    // explode, so a pair of 8 mm bearings is framed like a pair of 8 mm
    // bearings and a 29 mm bell like a bell. Guessing a multiple of the
    // diameter is what crops the shaft off the top of the frame.
    const size = new THREE.Vector3();
    const fovTan = Math.tan(((camera.fov * Math.PI) / 180) / 2);
    const radiusFor = (box) => {
      box.getSize(size);
      // The viewport is wider than it is tall, so sizing the widest
      // horizontal extent against the vertical field is deliberately
      // generous and leaves margin instead of clipping.
      return (Math.max(size.y, size.x, size.z) / (2 * fovTan)) * 1.14;
    };
    const place = (t) => {
      for (const mesh of built.pickable) {
        const { home, offset } = mesh.userData;
        mesh.position.set(
          home.x + offset.x * t, home.y + offset.y * t, home.z + offset.z * t,
        );
      }
      built.group.updateMatrixWorld(true);
    };
    const whole = [0, 1].map((t) => {
      place(t);
      const all = new THREE.Box3();
      for (const p of built.parts) {
        const box = new THREE.Box3();
        for (const mesh of p.meshes) box.expandByObject(mesh);
        all.union(box);
        p.focus = Math.max(p.focus ?? 0, radiusFor(box));
        // Where to aim. It has to be the box centre and not the average of
        // the mesh positions: a tube carries its shape in the geometry and
        // sits at the origin, so three phase leads would average to a point
        // the leads are nowhere near.
        p[t ? "c1" : "c0"] = box.getCenter(new THREE.Vector3());
      }
      return { radius: radiusFor(all), centre: all.getCenter(new THREE.Vector3()) };
    });
    place(0);
    for (const p of built.parts) {
      p.focus = Math.min(Math.max(p.focus, motor.diameter_mm * 1.55), whole[1].radius);
    }
    const near = whole[0].radius;
    const far = whole[1].radius;
    const baseTarget = whole[0].centre.clone();
    const farTarget = whole[1].centre.clone();
    const view = {
      yaw: 0.88,
      pitch: 0.35,
      radius: near,
      target: baseTarget.clone(),
      want: baseTarget.clone(),
      wantRadius: near,
    };

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const drag = { down: false, moved: 0, x: 0, y: 0, id: -1 };

    const pick = (ev) => {
      const r = dom.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(built.pickable, false);
      if (!hits.length) return null;
      // Assembled, the ghosted bell wraps everything, so it would swallow
      // every click. Anything visible through it wins; the bell is the
      // fallback, which is also what the eye expects.
      if (!live.current.exploded) {
        const inner = hits.find((h) => h.object.userData.part !== "bell");
        if (inner) return inner.object.userData.part;
      }
      return hits[0].object.userData.part;
    };

    const setHover = (k) => {
      if (live.current.hover === k) return;
      live.current.hover = k;
      dom.style.cursor = k ? "pointer" : "default";
      const el = hoverRef.current;
      if (el) {
        el.textContent = k ? LABELS[k] ?? k : "";
        el.classList.toggle("ab-m3d-tip-on", Boolean(k));
      }
    };

    const onDown = (ev) => {
      drag.down = true;
      drag.moved = 0;
      drag.x = ev.clientX;
      drag.y = ev.clientY;
      drag.id = ev.pointerId;
      dom.setPointerCapture?.(ev.pointerId);
      dom.style.cursor = "grabbing";
    };
    const onMove = (ev) => {
      if (!drag.down) {
        setHover(pick(ev));
        return;
      }
      const dx = ev.clientX - drag.x;
      const dy = ev.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.x = ev.clientX;
      drag.y = ev.clientY;
      view.yaw -= dx * 0.008;
      view.pitch = Math.max(-0.2, Math.min(1.15, view.pitch + dy * 0.005));
    };
    const onUp = (ev) => {
      const wasDown = drag.down;
      drag.down = false;
      dom.releasePointerCapture?.(drag.id);
      dom.style.cursor = "default";
      if (!wasDown || drag.moved > 8) return;
      const hit = pick(ev);
      const { onPick: p, onExplode: x } = handlers.current;
      if (hit) {
        if (!live.current.exploded) x(true);
        p(hit === live.current.selected ? null : hit);
      } else if (live.current.exploded) {
        x(false);
        p(null);
      }
    };
    const onLeave = () => setHover(null);
    const onCancel = () => {
      drag.down = false;
      dom.style.cursor = "default";
    };

    dom.addEventListener("pointerdown", onDown);
    dom.addEventListener("pointermove", onMove);
    dom.addEventListener("pointerup", onUp);
    dom.addEventListener("pointerleave", onLeave);
    dom.addEventListener("pointercancel", onCancel);

    const hot = new THREE.Color(0xff4a1e);
    const highlight = new THREE.Color(HIGHLIGHT);
    const thermalColor = new THREE.Color();
    const partColor = new Map();
    // The scene floor is the bottom of the same palette, so empty space in
    // the frame reads as ambient rather than as a hole.
    const bg = ironbow(0);
    // Colour management is on, so a raw triple is read as linear and comes
    // out lighter than the same values in CSS. The palette is sRGB, and
    // saying so is what keeps the motor and the scale bar beside it the same
    // colour: a test asserts they come from one function, and that is only
    // true on screen if the conversion matches.
    const thermalBg = new THREE.Color().setRGB(bg.r, bg.g, bg.b, THREE.SRGBColorSpace);
    let raf = 0;
    let last = performance.now();
    let angle = 0;
    let explodeT = 0;

    const animate = () => {
      raf = requestAnimationFrame(animate);
      const now = performance.now();
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;

      const { rpm: r, heat: h, exploded: ex, selected: sel, hover } = live.current;
      const { thermal: th, tempC: tc, nodeC: nodes, ambientC: amb } = live.current;

      // Explode and reassemble, eased, so parts travel rather than teleport.
      explodeT += ((ex ? 1 : 0) - explodeT) * Math.min(1, dt * 5);
      for (const mesh of built.pickable) {
        const { home, offset } = mesh.userData;
        mesh.position.set(
          home.x + offset.x * explodeT,
          home.y + offset.y * explodeT,
          home.z + offset.z * explodeT,
        );
      }

      // A motor in pieces does not turn, so it does not pretend to. It also
      // unwinds to where it started, because the rotor's parts explode
      // sideways in their own frame: left at whatever angle the run stopped
      // at, the shaft would come out in a different direction every time.
      if (!ex) {
        angle += ((r / 60) * Math.PI * 2 * dt) / SPIN_DIVISOR;
      } else {
        const home = Math.round(angle / (Math.PI * 2)) * Math.PI * 2;
        angle += (home - angle) * Math.min(1, dt * 4);
      }
      built.spun.rotation.y = angle;

      // Idle, it turns slowly on its own so every side gets seen; under the
      // cursor or a finger it holds still so a part can be clicked.
      if (!drag.down && !hover && (ex || r === 0)) view.yaw += dt * 0.11;

      // A thermal camera has no lighting and no reflections, so the studio
      // comes off. Without this the bell keeps a specular highlight and the
      // picture reads as a grey motor tinted orange rather than as a
      // temperature.
      if (scene.environment !== (th ? null : env)) scene.environment = th ? null : env;
      const wantTone = th ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
      if (renderer.toneMapping !== wantTone) renderer.toneMapping = wantTone;
      // With the lights out and a black base colour, every lit pixel is the
      // emissive colour and nothing else, so the motor on screen is the exact
      // palette entry the scale bar is drawn from.
      for (let i = 0; i < lights.length; i++) {
        const want = th ? 0 : lightLevels[i];
        if (lights[i].intensity !== want) lights[i].intensity = want;
      }
      if (th) {
        if (!scene.background) scene.background = thermalBg;
      } else if (scene.background) {
        scene.background = null;
      }

      // The lump, as a colour. One temperature for the whole motor, because
      // the model holds one temperature for the whole motor: see
      // `thermography.mjs` for why this is drawn flat rather than given a
      // gradient it would have to invent.
      if (th) {
        const scale = thermalScale(motor, amb);
        const paint = (temp) => {
          const c = ironbow(scale.at(temp));
          return new THREE.Color().setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace);
        };
        if (nodes) {
          // Four computed temperatures spread over nine drawn parts.
          for (const key of Object.keys(PART_NODE)) {
            const n = PART_NODE[key];
            const temp = Array.isArray(n)
              ? n.reduce((a, k) => a + (nodes[k] ?? tc), 0) / n.length
              : nodes[n] ?? tc;
            partColor.set(key, paint(temp));
          }
        } else {
          thermalColor.copy(paint(tc));
        }
      }

      // The windings carry the copper loss, so the windings are what glows.
      // In the thermal view they do not: they come out the same colour as
      // everything else, which is the honest picture of a single-node model
      // and is the whole reason that view is worth showing Atlas.
      const k = Math.max(0, Math.min(1, h));
      const windingBoost = hover === "windings" ? 0.16 : 0;
      if (!th) {
        built.windingMat.emissive.copy(hot);
        built.windingMat.emissiveIntensity = 0.08 + k * k * 1.5 + windingBoost;
        built.windingMat.color.setHex(COPPER).lerp(hot, k * 0.7);
      }

      // Three things decide what every material looks like this frame, and
      // doing them in one pass is the only way they stay consistent.
      //
      // The rotor is see-through while the motor is together and solid once
      // it is apart, so the stator is never hidden and a magnet still reads
      // as a magnet when you pull it out. A selected part is lit. And
      // everything that is not the selected part drops away to almost
      // nothing, because a bearing behind twelve coils is not inspectable
      // however brightly it is lit.
      const solid = (ghost) => ghost + (1 - ghost) * explodeT;
      for (const p of built.parts) {
        const isSel = p.key === sel;
        const isHover = p.key === hover;
        const faded = sel != null && !isSel;
        // Fading everything else is what says "this one", so the selected
        // part is left alone and shows the metal it is. The tint belongs to
        // hover, where nothing else has moved yet.
        const boost = isHover ? 0.16 : 0;
        for (const material of p.mats) {
          const cold = material.userData.cold;
          if (th) {
            // Flat. No metalness, no roughness variation, no emissive
            // gradient: every one of those would paint a difference between
            // two parts that the model does not have between them.
            // Black base with the palette as emissive. A lit surface would
            // add the key light to the colour, so two faces at one
            // temperature would read as two temperatures. Emissive alone
            // means the pixel is the palette entry and nothing else.
            material.color.setHex(0x000000);
            material.emissive.copy(partColor.get(p.key) ?? thermalColor);
            material.emissiveIntensity = 1;
            material.metalness = 0;
            material.roughness = 1;
          } else if (cold) {
            material.color.setHex(cold.color);
            material.metalness = cold.metalness;
            material.roughness = cold.roughness;
          }

          const ghost = material.userData.ghost;
          // A real camera cannot see through a bell, and when this view had
          // one temperature it was drawn solid for that reason. With four
          // nodes it is no longer a camera frame: it is a cutaway of a
          // computed field, and hiding the windings would hide the only part
          // the field has anything interesting to say about. So the rotor
          // stays see-through whenever the network is driving.
          const xray = th && nodes;
          let o = ghost == null || (th && !nodes) ? 1 : solid(ghost);
          if (xray && ghost != null) o = Math.max(ghost, 0.22);
          // Picking the shell is the one case where you want to see it.
          if (!th && p.key === "bell" && (isSel || isHover)) o = Math.max(o, isSel ? 0.55 : 0.32);
          if (faded) o = Math.min(o, 0.09);
          material.opacity = o;
          const clear = o < 0.995;
          if (material.transparent !== clear) {
            material.transparent = clear;
            material.needsUpdate = true;
          }
          material.depthWrite = !clear;
          if (th || material === built.windingMat) continue;
          material.emissive.copy(highlight);
          material.emissiveIntensity = boost;
        }
      }

      // Selecting a part flies to it; otherwise frame the whole assembly.
      const part = sel ? built.parts.find((p) => p.key === sel) : null;
      if (part) {
        view.want.lerpVectors(part.c0, part.c1, explodeT);
        view.wantRadius = part.focus;
      } else {
        view.want.copy(ex ? farTarget : baseTarget);
        view.wantRadius = ex ? far : near;
      }
      const ease = Math.min(1, dt * 3.2);
      view.target.lerp(view.want, ease);
      view.radius += (view.wantRadius - view.radius) * ease;

      const cp = Math.cos(view.pitch);
      camera.position.set(
        view.target.x + view.radius * cp * Math.sin(view.yaw),
        view.target.y + view.radius * Math.sin(view.pitch),
        view.target.z + view.radius * cp * Math.cos(view.yaw),
      );
      camera.lookAt(view.target);

      renderer.render(scene, camera);
    };
    animate();

    const onResize = () => {
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);
    onResize();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      dom.removeEventListener("pointerdown", onDown);
      dom.removeEventListener("pointermove", onMove);
      dom.removeEventListener("pointerup", onUp);
      dom.removeEventListener("pointerleave", onLeave);
      dom.removeEventListener("pointercancel", onCancel);
      built.junk.forEach((x) => x.dispose?.());
      env?.dispose();
      renderer.dispose();
      if (mount.contains(dom)) mount.removeChild(dom);
    };
  }, [motor]);

  return (
    <>
      <div
        ref={mountRef}
        className="ab-motor3d"
        role="img"
        aria-label={`Cutaway of the ${motor.name}: ${motor.slots} wound teeth inside ${motor.poles} magnets, drawn from the published dimensions. The part list below selects each assembly.`}
      />
      <span ref={hoverRef} className="ab-m3d-tip" aria-hidden="true" />
    </>
  );
}
