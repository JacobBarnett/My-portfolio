// The motor, generated from the dimensions Atlas publishes.
//
// Every measurement in this file comes from their spec page: overall
// diameter, overall height, base height, stator diameter, stator stack
// height, mounting hole spacing, shaft diameter, and the 14-pole 12-slot
// configuration. Nothing is styled to taste. Change the catalogue entry and
// the geometry changes with it, which is the point: this is the same trick as
// reading a dimension table and getting a car back, applied to the thing
// Atlas actually sells.
//
// It is drawn as a cutaway, with a quadrant of the bell and its magnets
// removed, because the inside is where the published numbers live. A solid
// black can would hide the twelve wound teeth and the fourteen magnets that
// make 14P12N mean something.
//
// Two things on screen are driven by the physics rather than by animation:
// the bell turns at the speed the solver found, and the windings glow with
// the temperature the thermal model predicts. Neither is decoration. If the
// design cooks, you watch it cook.

import { useEffect, useRef } from "react";
import * as THREE from "three";

/** Real speed is unwatchable. 20,000 RPM at 60fps is a strobe, not a motor. */
export const SPIN_DIVISOR = 220;

const COPPER = 0xb87333;
const LAMINATION = 0x8d9499;
const MAGNET = 0x9aa3ac;
const BELL = 0x3c4349;
const ANODIZE = 0x4b5257;

/** A ring of `count` items, each placed and rotated about the shaft axis. */
function around(count, radius, fn) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    out.push(fn(a, Math.cos(a) * radius, Math.sin(a) * radius, i));
  }
  return out;
}

/**
 * Build the motor. Returns the group plus the parts the physics drives.
 *
 * @param {object} m a catalogue entry, in millimetres
 */
function buildMotor(m) {
  const group = new THREE.Group();
  const spun = new THREE.Group(); // bell, magnets and shaft: the rotor
  const dispose = [];

  const track = (geo, mat) => {
    dispose.push(geo, mat);
    return new THREE.Mesh(geo, mat);
  };

  const R = m.diameter_mm / 2;
  const statorR = m.stator_diameter_mm / 2;
  const baseH = m.base_height_mm;
  const bellH = m.height_mm - baseH;
  const stackH = m.stator_stack_mm;
  const shaftR = m.shaft_diameter_mm / 2;

  // The cutaway: three quarters of the rotor is drawn, one quarter removed.
  const CUT = Math.PI * 1.5;
  const CUT_FROM = Math.PI * 0.25;

  const steel = () =>
    new THREE.MeshStandardMaterial({ color: LAMINATION, metalness: 0.95, roughness: 0.42 });

  /* ── base plate, with the four mounting holes Atlas specifies ───────── */
  const baseShape = new THREE.Shape();
  baseShape.absarc(0, 0, R * 0.86, 0, Math.PI * 2, false);
  const half = m.mount_spacing_mm / 2;
  for (const [hx, hy] of [[-half, -half], [half, -half], [half, half], [-half, half]]) {
    const hole = new THREE.Path();
    // M3 clearance, drawn at the published spacing.
    hole.absarc(hx, hy, 1.6, 0, Math.PI * 2, true);
    baseShape.holes.push(hole);
  }
  const base = track(
    new THREE.ExtrudeGeometry(baseShape, { depth: baseH, bevelEnabled: false, curveSegments: 64 }),
    new THREE.MeshStandardMaterial({ color: ANODIZE, metalness: 0.9, roughness: 0.5 }),
  );
  base.rotation.x = -Math.PI / 2;
  base.position.y = baseH;
  group.add(base);

  /* ── stator: a laminated core with twelve wound teeth ───────────────── */
  const statorY = baseH + bellH * 0.36;

  const core = track(
    new THREE.CylinderGeometry(statorR * 0.52, statorR * 0.52, stackH, 48),
    steel(),
  );
  core.position.y = statorY;
  group.add(core);

  const toothW = (2 * Math.PI * statorR * 0.62) / m.slots;
  const toothL = statorR * 0.46;
  for (const t of around(m.slots, statorR * 0.74, (a, x, z) => {
    const tooth = track(new THREE.BoxGeometry(toothL, stackH, toothW), steel());
    tooth.position.set(x, statorY, z);
    tooth.rotation.y = -a;
    return tooth;
  })) {
    group.add(t);
  }

  // Windings. A torus around each tooth reads as a coil at this size, and
  // these are the parts that carry the copper loss, so they are what glows.
  const windings = [];
  const windingMat = new THREE.MeshStandardMaterial({
    color: COPPER,
    metalness: 0.75,
    roughness: 0.42,
    emissive: new THREE.Color(0x000000),
  });
  dispose.push(windingMat);
  // Sized to wrap a tooth and stay inside the can: the ring spans the larger
  // of the tooth's two cross-section dimensions, the tube the smaller.
  const coilR = Math.max(toothW, stackH) * 0.6;
  const coilTube = Math.min(toothW, stackH) * 0.27;
  for (const w of around(m.slots, statorR * 0.76, (a, x, z) => {
    const geo = new THREE.TorusGeometry(coilR, coilTube, 10, 22);
    dispose.push(geo);
    const coil = new THREE.Mesh(geo, windingMat);
    coil.position.set(x, statorY, z);
    // The hole points radially outward, because a tooth points outward and
    // the coil is wound around it. A vertical hole would be a ring lying flat
    // on the stator, which is not how anybody winds a motor.
    coil.rotation.y = Math.PI / 2 - a;
    return coil;
  })) {
    windings.push(w);
    group.add(w);
  }

  /* ── rotor: the bell, fourteen magnets, and the shaft ───────────────── */
  const wall = R * 0.07;
  // Ghosted rather than solid. The bell is the part that turns, so a cutaway
  // in it swings away from the viewer half of every revolution and the motor
  // reads as a black can. A translucent shell keeps the twelve wound teeth and
  // the fourteen magnets visible from any angle, which is the whole reason to
  // draw the thing rather than tabulate it.
  const bell = track(
    new THREE.CylinderGeometry(R, R, bellH, 64, 1, true, CUT_FROM, CUT),
    new THREE.MeshStandardMaterial({
      color: BELL,
      metalness: 0.85,
      roughness: 0.28,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    }),
  );
  bell.position.y = baseH + bellH / 2;
  spun.add(bell);

  // The closed top of the can, with the vent holes an outrunner needs.
  const topShape = new THREE.Shape();
  topShape.absarc(0, 0, R, 0, Math.PI * 2, false);
  around(6, R * 0.62, (a, x, y) => {
    const v = new THREE.Path();
    v.absarc(x, y, R * 0.15, 0, Math.PI * 2, true);
    topShape.holes.push(v);
    return null;
  });
  const top = track(
    new THREE.ExtrudeGeometry(topShape, { depth: wall, bevelEnabled: false, curveSegments: 48 }),
    new THREE.MeshStandardMaterial({
      color: BELL,
      metalness: 0.85,
      roughness: 0.28,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
  );
  top.rotation.x = -Math.PI / 2;
  top.position.y = baseH + bellH + wall;
  spun.add(top);

  // Fourteen magnets, bonded inside the bell. Drawn over the same three
  // quarters as the can so the cutaway stays honest.
  const magnetMat = new THREE.MeshStandardMaterial({
    color: MAGNET,
    metalness: 0.4,
    roughness: 0.68,
  });
  dispose.push(magnetMat);
  // Fourteen arcs bonded to the inside of the bell wall. Thin shells at the
  // wall radius, not blocks: a magnet in an outrunner is a tile, and drawing
  // it as a slab buries the stator it is supposed to surround.
  const arc = (Math.PI * 2) / m.poles;
  const magnetH = stackH * 1.45;
  for (let i = 0; i < m.poles; i++) {
    const a = CUT_FROM + (i / m.poles) * CUT;
    if (a > CUT_FROM + CUT) break;
    const geo = new THREE.CylinderGeometry(
      R - wall * 1.1, R - wall * 1.1, magnetH, 8, 1, true, a, arc * 0.74,
    );
    dispose.push(geo);
    const mag = new THREE.Mesh(geo, magnetMat);
    mag.position.y = statorY;
    spun.add(mag);
  }

  const shaftLen = (m.shaft_length_mm ?? m.height_mm * 0.72) + m.height_mm;
  const shaft = track(
    new THREE.CylinderGeometry(shaftR, shaftR, shaftLen, 28),
    new THREE.MeshStandardMaterial({ color: 0xc9ced2, metalness: 0.98, roughness: 0.22 }),
  );
  shaft.position.y = baseH + shaftLen / 2 - m.height_mm * 0.18;
  spun.add(shaft);

  group.add(spun);
  return { group, spun, windings, windingMat, dispose, radius: R, height: m.height_mm };
}

/**
 * @param {object} props
 * @param {object} props.motor catalogue entry
 * @param {number} props.rpm solved shaft speed
 * @param {number} props.heat 0 at ambient, 1 at the binding limit
 */
export default function Motor3D({ motor, rpm = 0, heat = 0 }) {
  const mountRef = useRef(null);
  const live = useRef({ rpm, heat });
  live.current = { rpm, heat };

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 2000);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    mount.appendChild(renderer.domElement);

    // Metal with nothing to reflect reads as flat paint, so the studio does
    // most of the work here exactly as it does on the cars.
    const env = (() => {
      const el = document.createElement("canvas");
      el.width = 256;
      el.height = 128;
      const g2 = el.getContext("2d");
      if (!g2) return null;
      const g = g2.createLinearGradient(0, 0, 0, 128);
      g.addColorStop(0, "#5a6470");
      g.addColorStop(0.3, "#2a313a");
      g.addColorStop(0.36, "#7e8b9c");
      g.addColorStop(0.45, "#1c2128");
      g.addColorStop(1, "#0a0c0e");
      g2.fillStyle = g;
      g2.fillRect(0, 0, 256, 128);
      const tex = new THREE.CanvasTexture(el);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      const pm = new THREE.PMREMGenerator(renderer);
      const out = pm.fromEquirectangular(tex).texture;
      pm.dispose();
      tex.dispose();
      return out;
    })();
    scene.environment = env;

    scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const key = new THREE.DirectionalLight(0xfff4e6, 1.5);
    key.position.set(40, 60, 45);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fc4ff, 1.1);
    rim.position.set(-50, 20, -40);
    scene.add(rim);

    const built = buildMotor(motor);
    // Sit it about its own middle so it turns on the spot.
    built.group.position.y = -motor.height_mm * 0.52;
    scene.add(built.group);

    const dist = motor.diameter_mm * 2.35;
    camera.position.set(dist * 0.72, dist * 0.34, dist * 0.6);
    camera.lookAt(0, motor.height_mm * 0.05, 0);

    const hot = new THREE.Color(0xff4a1e);
    let raf = 0;
    let last = performance.now();
    let angle = 0;

    const animate = () => {
      raf = requestAnimationFrame(animate);
      const now = performance.now();
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;

      const { rpm: r, heat: h } = live.current;
      angle += ((r / 60) * Math.PI * 2 * dt) / SPIN_DIVISOR;
      built.spun.rotation.y = angle;

      // The windings carry the copper loss, so the windings are what glows.
      const k = Math.max(0, Math.min(1, h));
      built.windingMat.emissive.copy(hot).multiplyScalar(0.08 + k * k * 1.5);
      built.windingMat.color.setHex(COPPER).lerp(hot, k * 0.7);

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
      built.dispose.forEach((d) => d.dispose?.());
      env?.dispose();
      renderer.dispose();
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement);
    };
  }, [motor]);

  return <div ref={mountRef} className="ab-motor3d" aria-hidden="true" />;
}
