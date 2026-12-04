// The whole catalogue, in one scene, at true relative scale.
//
// The point of this is the scale. Three motors built by the same function
// from three rows of a dimension table, sharing one camera, so the 46.5 mm
// 4112 is drawn 1.6 times the diameter of the 29.05 mm 2206.5 because that
// is what Atlas publishes, and not because it looked right.
//
// One scene rather than three canvases on purpose. Three canvases would
// each frame their own motor to fill their own box, which is exactly the
// thing that would make a scale comparison a lie. Sharing a camera makes
// the comparison true by construction.
//
// They sit on a common baseline, the way they would on a bench, and each
// turns at the no-load speed its own Kv gives on the middle of its own
// rated pack. The 2206.5 spins visibly faster than the 4112 because 1550 Kv
// is faster than 450 Kv, which is the other thing a row of still pictures
// cannot show you.

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { MOTORS } from "../catalog.mjs";
import { noLoadSpeed, packVoltage } from "../motor.mjs";
import { buildMotor, light, studio, SPIN_DIVISOR } from "./Motor3D.jsx";

/** Gap between motors, as a fraction of the widest one. */
const GAP = 0.52;

/** The Kv drawn for each frame: the one variant Atlas publishes constants for. */
const SHOWN_KV = { "2206.5": 1550, 3115: 760, 4112: 450 };

/** Mid-point of a motor's rated cell count, rounded down to a real pack. */
const midCells = (m) => Math.floor((m.cells[0] + m.cells[1]) / 2);

export function lineupSpecs() {
  return MOTORS.map((m) => {
    const kv = SHOWN_KV[m.id] ?? m.variants.find((v) => v.rm_ohm != null)?.kv ?? null;
    const cells = midCells(m);
    return {
      id: m.id,
      kv,
      cells,
      diameter_mm: m.diameter_mm,
      mass_g: m.mass_g,
      rpm: kv ? noLoadSpeed(kv, packVoltage(cells)) : 0,
    };
  });
}

export default function MotorLineup() {
  const mountRef = useRef(null);
  const labelRef = useRef(null);

  useEffect(() => {
    const mount = mountRef.current;
    const labels = labelRef.current;
    if (!mount || !labels) return undefined;

    const scene = new THREE.Scene();
    // A long lens. A wide one this close to a 160 mm row makes the end
    // motors lean outward, and the scale comparison is the whole point.
    const camera = new THREE.PerspectiveCamera(17, 1, 0.1, 9000);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    mount.appendChild(renderer.domElement);

    const env = studio(renderer);
    scene.environment = env;
    light(scene);

    const specs = lineupSpecs();
    const built = specs.map((s) => buildMotor(MOTORS.find((m) => m.id === s.id)));

    // Lay them out left to right on a shared baseline, spaced by their own
    // radii so the gap between any two is the same.
    const widest = Math.max(...specs.map((s) => s.diameter_mm));
    const gap = widest * GAP;
    const totalW =
      specs.reduce((w, s) => w + s.diameter_mm, 0) + gap * (specs.length - 1);
    let x = -totalW / 2;
    built.forEach((b, i) => {
      const d = specs[i].diameter_mm;
      b.group.position.x = x + d / 2;
      x += d + gap;
      scene.add(b.group);
    });

    // Frame the whole row from its own bounding box, both axes, so nothing
    // is cropped and the margin is the same whatever the viewport does.
    const box = new THREE.Box3();
    scene.updateMatrixWorld(true);
    for (const b of built) box.expandByObject(b.group);
    const centre = box.getCenter(new THREE.Vector3());

    // Corners per motor, not of the row as a whole. One box around all three
    // has corners in empty space — the tallest shaft's height out at the
    // widest motor's x — and fitting to those reserves room for geometry
    // that is not there, which is what leaves the row small in a sea of
    // background.
    const corners = [];
    for (const b of built) {
      const mb = new THREE.Box3().expandByObject(b.group);
      for (const cx of [mb.min.x, mb.max.x]) {
        for (const cy of [mb.min.y, mb.max.y]) {
          for (const cz of [mb.min.z, mb.max.z]) corners.push(new THREE.Vector3(cx, cy, cz));
        }
      }
    }

    const PITCH = 0.16;
    // Barely any. Orbiting a row this long swings its ends toward the
    // camera, and fitting for that pushes the camera so far back the row
    // fills half the frame. The motors already turn on their own axes.
    const SWAY = 0.07;
    // The captions live in their own strip under the canvas, so the frame
    // is free to use its whole height. Reserving a quarter of it inside the
    // render was what left the row at sixty percent of the frame.
    const CAPTION = 0.04;
    const EDGE = 0.96;
    let yaw = 0;
    let radius = box.getSize(new THREE.Vector3()).length();

    const aim = (r, y) => {
      camera.position.set(
        centre.x + r * Math.cos(PITCH) * Math.sin(y),
        centre.y + r * Math.sin(PITCH),
        centre.z + r * Math.cos(PITCH) * Math.cos(y),
      );
      camera.lookAt(centre);
      camera.updateMatrixWorld(true);
      camera.updateProjectionMatrix();
    };

    const probe = new THREE.Vector3();
    const fits = (r) => {
      // Checked at both ends of the sway as well as the middle, because a
      // row this long swings its near end toward the camera and perspective
      // makes that end grow. Estimating the distance from the box width
      // alone is what crops the 4112 off the right of the frame.
      for (const y of [-SWAY, 0, SWAY]) {
        aim(r, y);
        for (const c of corners) {
          probe.copy(c).project(camera);
          if (probe.x < -EDGE || probe.x > EDGE) return false;
          if (probe.y > EDGE || probe.y < -1 + CAPTION) return false;
        }
      }
      return true;
    };

    const refit = () => {
      radius = box.getSize(new THREE.Vector3()).length() * 0.6;
      for (let i = 0; i < 90 && !fits(radius); i++) radius *= 1.03;
    };

    const place = () => aim(radius, yaw);

    // A label per motor, positioned by projecting its own base into screen
    // space, so the caption cannot drift away from the thing it names.
    const tags = specs.map((s) => {
      const el = document.createElement("div");
      el.className = "ab-lineup-tag";
      el.innerHTML =
        `<b>${s.id}</b><span>Ø${s.diameter_mm} mm · ${s.mass_g} g</span>` +
        `<span>${s.kv} Kv · ${s.cells}S</span>`;
      labels.appendChild(el);
      return el;
    });
    const anchor = new THREE.Vector3();
    // Measured on resize rather than per frame: reading offsetWidth in the
    // animation loop forces a layout on every tick.
    let halves = tags.map(() => 0);

    let raf = 0;
    let last = performance.now();
    let t = 0;

    const animate = () => {
      raf = requestAnimationFrame(animate);
      const now = performance.now();
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      t += dt;

      // A slow sway rather than a full orbit: enough to read as three solid
      // objects, little enough that the captions stay put.
      yaw = Math.sin(t * 0.22) * SWAY;
      place();

      built.forEach((b, i) => {
        b.spun.rotation.y += ((specs[i].rpm / 60) * Math.PI * 2 * dt) / SPIN_DIVISOR;
      });

      renderer.render(scene, camera);

      // Only the horizontal position is projected. The captions sit in a
      // strip below the canvas, so each one tracks the motor it names
      // without taking a slice out of the picture.
      const w = mount.clientWidth;
      built.forEach((b, i) => {
        anchor.set(b.group.position.x, box.min.y, 0).project(camera);
        const px = ((anchor.x + 1) / 2) * w;
        // Clamped to the strip. On a phone the three captions are wider than
        // the gaps between the motors, and a caption hanging off the edge is
        // worse than one nudged a few pixels off its centre.
        const half = halves[i];
        tags[i].style.left = `${Math.max(half, Math.min(w - half, px))}px`;
      });
    };
    animate();

    const onResize = () => {
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      halves = tags.map((el) => el.offsetWidth / 2);
      refit();
      place();
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);
    onResize();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      tags.forEach((el) => el.remove());
      built.forEach((b) => b.junk.forEach((x) => x.dispose?.()));
      env?.dispose();
      renderer.dispose();
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement);
    };
  }, []);

  return (
    <div className="ab-lineup">
      <div
        ref={mountRef}
        className="ab-lineup-stage"
        role="img"
        aria-label={
          "The three Atlas Pathfinder frames at true relative scale: " +
          lineupSpecs()
            .map((s) => `${s.id} at ${s.diameter_mm} mm and ${s.mass_g} g`)
            .join(", ") +
          ". Each is generated from its own catalogue row and turns at the no-load " +
          "speed its own Kv gives."
        }
      />
      <div ref={labelRef} className="ab-lineup-tags" aria-hidden="true" />
      <div className="ab-lineup-foot">
        Three rows of the same dimension table, one camera, one scale.
      </div>
    </div>
  );
}
