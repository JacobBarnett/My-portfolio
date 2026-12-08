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

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { MOTORS } from "../catalog.mjs";
import { noLoadSpeed, packVoltage } from "../motor.mjs";
import { peakCurrentSoak } from "../thermal.mjs";
import { ironbow, ironbowGradient, thermalScale } from "../thermography.mjs";
import { buildMotor, light, studio, SPIN_DIVISOR } from "./Motor3D.jsx";

/** Ambient, and how far into the hold the thermal view reports. */
export const LINEUP_AMBIENT_C = 25;
export const LINEUP_SOAK_S = 20;

/**
 * Each frame holding its own published peak current.
 *
 * One condition for all three, and it is each motor's own number, so the
 * comparison is fair without being arbitrary. The scale is shared for the
 * same reason the camera is: three motors coloured on three scales would
 * look comparable and not be.
 */
export function lineupThermal() {
  return MOTORS.map((m) => {
    const spec = m.variants.find((v) => v.rm_ohm != null) ?? null;
    return {
      id: m.id,
      ...peakCurrentSoak({
        motor: m,
        spec,
        ambient_c: LINEUP_AMBIENT_C,
        seconds: LINEUP_SOAK_S,
      }),
    };
  });
}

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
  const [thermal, setThermal] = useState(false);
  const bar = useMemo(() => ironbowGradient(24, "to right"), []);
  const live = useRef({ thermal });
  live.current.thermal = thermal;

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
    const lights = light(scene);
    const lightLevels = lights.map((l) => l.intensity);

    const specs = lineupSpecs();
    const built = specs.map((s) => buildMotor(MOTORS.find((m) => m.id === s.id)));

    // One scale for the row. Every Atlas frame carries the same 150 C magnet
    // and 180 C winding limits, so a shared scale is exact rather than a
    // compromise, and it is what makes the three colours mean the same thing.
    const soaks = lineupThermal();
    const scale = thermalScale(MOTORS[0], LINEUP_AMBIENT_C);
    const thermalBg = new THREE.Color().setRGB(
      ironbow(0).r, ironbow(0).g, ironbow(0).b, THREE.SRGBColorSpace,
    );
    const frameColor = specs.map((sp) => {
      const hit = soaks.find((x) => x.id === sp.id);
      if (!hit?.modelled) return null; // unmodelled stays unpainted
      const c = ironbow(scale.at(hit.temp_c));
      return new THREE.Color().setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace);
    });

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
      const hit = soaks.find((x) => x.id === s.id);
      el.dataset.cold =
        `<b>${s.id}</b><span>Ø${s.diameter_mm} mm · ${s.mass_g} g</span>` +
        `<span>${s.kv} Kv · ${s.cells}S</span>`;
      el.dataset.hot = hit?.modelled
        ? `<b>${s.id}</b><span>${Math.round(hit.temp_c)} °C at ${LINEUP_SOAK_S}s</span>` +
          `<span>limit in ${hit.seconds_to_limit.toFixed(0)}s</span>`
        : `<b>${s.id}</b><span>no published constants</span><span>not modelled</span>`;
      el.innerHTML = el.dataset.cold;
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

      // The thermal view, on the same terms as the single motor: lights off
      // and no tone curve, so a frame's colour is exactly its palette entry
      // and the three can be compared against the bar beside them.
      const th = live.current.thermal;
      if (scene.environment !== (th ? null : env)) scene.environment = th ? null : env;
      const wantTone = th ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
      if (renderer.toneMapping !== wantTone) renderer.toneMapping = wantTone;
      if (th) {
        if (!scene.background) scene.background = thermalBg;
      } else if (scene.background) {
        scene.background = null;
      }
      for (let i = 0; i < lights.length; i++) {
        const want = th ? 0 : lightLevels[i];
        if (lights[i].intensity !== want) lights[i].intensity = want;
      }
      built.forEach((b, i) => {
        const paint = th ? frameColor[i] : null;
        for (const part of b.parts) {
          for (const material of part.mats) {
            const cold = material.userData.cold;
            if (paint) {
              material.color.setHex(0x000000);
              material.emissive.copy(paint);
              material.emissiveIntensity = 1;
              material.metalness = 0;
              material.roughness = 1;
              material.opacity = 1;
            } else if (cold) {
              material.color.setHex(cold.color);
              material.emissive.setHex(0x000000);
              material.emissiveIntensity = 0;
              material.metalness = cold.metalness;
              material.roughness = cold.roughness;
              const ghost = material.userData.ghost;
              if (ghost != null) material.opacity = ghost;
            }
            const clear = material.opacity < 0.995;
            if (material.transparent !== clear) {
              material.transparent = clear;
              material.needsUpdate = true;
            }
            material.depthWrite = !clear;
          }
        }
      });

      renderer.render(scene, camera);

      // Only the horizontal position is projected. The captions sit in a
      // strip below the canvas, so each one tracks the motor it names
      // without taking a slice out of the picture.
      const w = mount.clientWidth;
      built.forEach((b, i) => {
        const want = th ? tags[i].dataset.hot : tags[i].dataset.cold;
        if (tags[i].innerHTML !== want) {
          tags[i].innerHTML = want;
          // Once per toggle, not per frame: the hot caption is a different
          // width and the clamp below would otherwise use a stale half.
          halves[i] = tags[i].offsetWidth / 2;
        }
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

      <div className="ab-lineup-controls">
        <button
          type="button"
          className={`ab-run-thermal ${thermal ? "on" : ""}`}
          aria-pressed={thermal}
          onClick={() => setThermal((v) => !v)}
        >
          Thermal camera
        </button>
        {thermal && (
          <div className="ab-lineup-scale" aria-hidden="true">
            <span>{LINEUP_AMBIENT_C}</span>
            <i style={{ background: bar }} />
            <span>{MOTORS[0].winding_max_c}&deg;C</span>
          </div>
        )}
      </div>

      <div className="ab-lineup-foot">
        {thermal ? (
          <>
            Every frame holding <b>its own published peak current</b>, from{" "}
            {LINEUP_AMBIENT_C}&nbsp;&deg;C with no cooling, {LINEUP_SOAK_S}&nbsp;seconds in.
            One scale across all three, because all three carry the same{" "}
            {MOTORS[0].magnet_max_c}&nbsp;&deg;C magnet limit. Copper loss only, so the heat
            is an underestimate and the times are generous. Each motor is one colour for the
            same reason as everywhere else on this page: the model holds one temperature per
            motor.{" "}
            <b>
              The 4112 is {MOTORS[2].mass_g - MOTORS[1].mass_g}&nbsp;g heavier than the 3115
              and still runs out first
            </b>
            , because peak current scales faster than mass. That ordering is not something a
            row of diameters can tell anybody.
          </>
        ) : (
          "Three rows of the same dimension table, one camera, one scale."
        )}
      </div>
    </div>
  );
}
