import { useEffect, useRef } from "react";
import { camera, project, offsetPath, trimPath } from "./nav.mjs";

/**
 * The view out of the windscreen, the way the car draws it for you.
 *
 * A canvas rather than another three.js scene. What the car shows is not a
 * render of the world, it is a diagram of it: a flat grey ribbon, white
 * edges, a blue line along the route and grey blocks where the other traffic
 * is. All of that is a handful of projected polygons, and a second WebGL
 * context on a page that already has one for the car model is a cost with
 * nothing to show for it.
 *
 * The projection and the road-edge offsetting both live in nav.mjs, under
 * test, because they are the two parts that fail silently -- a sign error in
 * either draws a road that bends the wrong way, and nothing throws.
 */

const LANE = 3.6;            // metres, one lane
const CAR_Z = 11;            // how far ahead of the camera the car sits
const LOOK = 110;            // metres of road drawn ahead
const CAR_HALF = 0.98;       // half the car's width
const CAR_TALL = 1.44;
const DASH = 9;              // metres of painted line
const GAP = 12;              // metres of nothing between them

/** A straight road, for when there is no route to follow. */
function straightAhead(span = LOOK, samples = 24) {
  return Array.from({ length: samples + 1 }, (_, i) => ({ x: 0, z: (span * i) / samples }));
}

/** Where the path is, laterally, at a given distance ahead. */
function lateralAt(path, z) {
  if (!path.length) return 0;
  for (let i = 1; i < path.length; i++) {
    if (path[i].z >= z) {
      const span = path[i].z - path[i - 1].z;
      const t = span > 0 ? (z - path[i - 1].z) / span : 0;
      return path[i - 1].x + (path[i].x - path[i - 1].x) * t;
    }
  }
  return path[path.length - 1].x;
}

const THEME = {
  night: {
    sky: ["#0d1117", "#161d26"],
    ground: "#141a21",
    road: "#39424e",
    roadFar: "#272e37",
    paint: "rgba(226,232,240,0.8)",
    centre: "rgba(226,232,240,0.5)",
    route: "rgba(62,106,225,0.92)",
    routeEdge: "rgba(122,160,255,0.95)",
    traffic: "#525d6b",
    trafficTop: "#69758a",
    ego: "#dfe6ee",
    egoTop: "#f3f6fa",
    glass: "#2a323d",
    text: "rgba(233,238,245,0.9)",
  },
  day: {
    sky: ["#ccd6e2", "#e6ecf3"],
    // The ground has to read as not-road, so it is a shade the tarmac never
    // is. Both near the same grey and the road vanished into the verge.
    ground: "#cfd8d2",
    road: "#9aa4b0",
    roadFar: "#aab3bd",
    paint: "rgba(255,255,255,0.96)",
    centre: "rgba(255,255,255,0.85)",
    route: "rgba(62,106,225,0.9)",
    routeEdge: "rgba(30,70,180,0.95)",
    traffic: "#8e99a7",
    trafficTop: "#a7b2c0",
    ego: "#3d444d",
    egoTop: "#555d68",
    glass: "#c6cdd6",
    text: "rgba(28,34,42,0.88)",
  },
};

export default function DriveView({ path, speed = 0, dayMode = false, moving = false, label = null }) {
  const hostRef = useRef(null);
  const canvasRef = useRef(null);
  // The props the loop reads every frame. Kept in a ref so a new destination
  // does not tear down and restart the animation.
  const live = useRef({ path, speed, dayMode, moving, label });
  live.current = { path, speed, dayMode, moving, label };

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    let w = 0;
    let h = 0;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = host.clientWidth;
      h = host.clientHeight;
      if (!w || !h) return;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    // Ambient traffic. Fixed lanes and speeds so it does not reshuffle every
    // frame; the offsets drift and wrap, which is all the motion it needs.
    const traffic = [
      { lane: -1, z: 26, rel: -2.4, len: 4.7 },
      { lane: 1, z: 52, rel: 1.1, len: 4.4 },
      { lane: 0, z: 88, rel: -0.6, len: 4.9 },
      { lane: 1, z: 124, rel: 2.2, len: 5.6 },
    ];

    let raf = 0;
    let last = performance.now();
    let travelled = 0;

    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!w || !h) return;

      const S = live.current;
      const T = S.dayMode ? THEME.day : THEME.night;
      const mps = S.moving ? (S.speed * 1609.344) / 3600 : 0;
      travelled += mps * dt;
      for (const car of traffic) {
        car.z += (car.rel - 0) * dt * (S.moving ? 1 : 0.25);
        if (car.z < 12) car.z += 140;
        if (car.z > 152) car.z -= 140;
      }

      const cam = camera(w, h, { anchorZ: CAR_Z });
      // Trimmed at the corner: a junction inside the look-ahead folds the
      // ribbon back over itself and comes out as a blob beside the car.
      const given = S.path && S.path.length > 2 ? trimPath(S.path) : null;
      const road = given && given.length > 2 ? given : straightAhead(LOOK);
      const routed = Boolean(given && given.length > 2);

      // sky and ground
      const sky = ctx.createLinearGradient(0, 0, 0, cam.horizon);
      sky.addColorStop(0, T.sky[0]);
      sky.addColorStop(1, T.sky[1]);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, cam.horizon + 1);
      ctx.fillStyle = T.ground;
      ctx.fillRect(0, cam.horizon, w, h - cam.horizon);

      // the road surface: a two-lane ribbon either side of the route
      const strip = (half, fill) => {
        const { left, right } = offsetPath(road, half);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < left.length; i++) {
          const p = project(left[i].x, left[i].z, 0, cam);
          if (!p) continue;
          if (!started) { ctx.moveTo(p.sx, p.sy); started = true; } else ctx.lineTo(p.sx, p.sy);
        }
        for (let i = right.length - 1; i >= 0; i--) {
          const p = project(right[i].x, right[i].z, 0, cam);
          if (!p) continue;
          if (!started) { ctx.moveTo(p.sx, p.sy); started = true; } else ctx.lineTo(p.sx, p.sy);
        }
        if (!started) return;
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      };
      strip(LANE * 1.5, T.road);

      // The far end fades out rather than ending in a hard edge at the
      // horizon. Short and weak: at full strength it reads as fog hanging
      // across the middle of the road.
      const fade = ctx.createLinearGradient(0, cam.horizon, 0, cam.horizon + h * 0.1);
      fade.addColorStop(0, T.ground);
      fade.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = fade;
      ctx.fillRect(0, cam.horizon, w, h * 0.1);

      // painted lines
      const line = (offset, colour, width, dashed) => {
        ctx.strokeStyle = colour;
        ctx.lineCap = "butt";
        let z = dashed ? -(travelled % (DASH + GAP)) : 0;
        if (!dashed) {
          ctx.beginPath();
          let started = false;
          for (const s of road) {
            const lat = lateralAt(road, s.z) + offset;
            const p = project(lat, s.z, 0.01, cam);
            if (!p) continue;
            if (!started) { ctx.moveTo(p.sx, p.sy); started = true; } else ctx.lineTo(p.sx, p.sy);
          }
          ctx.lineWidth = width;
          ctx.stroke();
          return;
        }
        while (z < LOOK) {
          const a = Math.max(0.8, z);
          const b = z + DASH;
          if (b > 1) {
            const pa = project(lateralAt(road, a) + offset, a, 0.01, cam);
            const pb = project(lateralAt(road, b) + offset, b, 0.01, cam);
            if (pa && pb) {
              ctx.beginPath();
              ctx.moveTo(pa.sx, pa.sy);
              ctx.lineTo(pb.sx, pb.sy);
              ctx.lineWidth = Math.max(1, (pa.scale + pb.scale) * 0.07);
              ctx.stroke();
            }
          }
          z += DASH + GAP;
        }
      };
      line(-LANE * 1.5, T.paint, 2.4, false);
      line(LANE * 1.5, T.paint, 2.4, false);
      line(-LANE * 0.5, T.centre, 0, true);
      line(LANE * 0.5, T.centre, 0, true);

      // The route, as the car draws it: a band down the lane ahead, starting
      // in front of the car. Run back to the camera and it flares out to fill
      // the bottom of the frame, because a metre of width a metre away is
      // most of the windscreen.
      if (routed) {
        const from = road.filter((pt) => pt.z > CAR_Z - 1.5);
        const { left, right } = offsetPath(from.length > 2 ? from : road, 0.8);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < left.length; i++) {
          const p = project(left[i].x, left[i].z, 0.03, cam);
          if (!p) continue;
          if (!started) { ctx.moveTo(p.sx, p.sy); started = true; } else ctx.lineTo(p.sx, p.sy);
        }
        for (let i = right.length - 1; i >= 0; i--) {
          const p = project(right[i].x, right[i].z, 0.03, cam);
          if (!p) continue;
          ctx.lineTo(p.sx, p.sy);
        }
        if (started) {
          ctx.closePath();
          ctx.fillStyle = T.route;
          ctx.fill();
          ctx.strokeStyle = T.routeEdge;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }

      // other traffic, far to near so the near ones overlap properly
      const order = [...traffic].sort((a, b) => b.z - a.z);
      for (const car of order) {
        const lat = lateralAt(road, car.z) + car.lane * LANE;
        const base = project(lat, car.z, 0, cam);
        const roof = project(lat, car.z, 1.42, cam);
        const edge = project(lat + 0.92, car.z, 0, cam);
        if (!base || !roof || !edge) continue;
        const halfW = Math.max(1, edge.sx - base.sx);
        const tall = Math.max(1, base.sy - roof.sy);
        ctx.fillStyle = T.traffic;
        rounded(ctx, base.sx - halfW, base.sy - tall, halfW * 2, tall, Math.min(halfW * 0.4, tall * 0.3));
        ctx.fill();
        ctx.fillStyle = T.trafficTop;
        rounded(ctx, base.sx - halfW * 0.78, base.sy - tall, halfW * 1.56, tall * 0.42, Math.min(halfW * 0.3, tall * 0.2));
        ctx.fill();
      }

      // the car itself, dead centre and always the same size
      drawEgo(ctx, cam, T);

      // the instruction, if there is one
      if (S.label) {
        ctx.font = "600 13px 'Inter', system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = T.text;
        ctx.fillText(S.label, w / 2, h - 12);
      }
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <div className="tdrive" ref={hostRef}>
      <canvas ref={canvasRef} />
    </div>
  );
}

function rounded(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** The ego car, seen from behind and slightly above. */
function drawEgo(ctx, cam, T) {
  const base = project(0, CAR_Z, 0, cam);
  const roof = project(0, CAR_Z, CAR_TALL, cam);
  const edge = project(CAR_HALF, CAR_Z, 0, cam);
  if (!base || !roof || !edge) return;
  const hw = Math.max(14, edge.sx - base.sx);
  const tall = base.sy - roof.sy;
  const x = base.sx;
  const y = base.sy;

  // shadow
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.beginPath();
  ctx.ellipse(x, y + tall * 0.04, hw * 1.12, tall * 0.13, 0, 0, Math.PI * 2);
  ctx.fill();

  // body
  ctx.fillStyle = T.ego;
  rounded(ctx, x - hw, y - tall * 0.78, hw * 2, tall * 0.78, hw * 0.22);
  ctx.fill();
  // cabin, narrower and set back
  ctx.fillStyle = T.egoTop;
  rounded(ctx, x - hw * 0.8, y - tall, hw * 1.6, tall * 0.42, hw * 0.3);
  ctx.fill();
  // rear screen
  ctx.fillStyle = T.glass;
  rounded(ctx, x - hw * 0.64, y - tall * 0.96, hw * 1.28, tall * 0.3, hw * 0.16);
  ctx.fill();
  // the light bar, which is the single detail that says which car this is
  ctx.fillStyle = "rgba(220,70,60,0.9)";
  rounded(ctx, x - hw * 0.86, y - tall * 0.5, hw * 1.72, tall * 0.07, tall * 0.035);
  ctx.fill();
  // wheels peeking out at the bottom
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  rounded(ctx, x - hw * 1.02, y - tall * 0.22, hw * 0.3, tall * 0.22, hw * 0.08);
  ctx.fill();
  rounded(ctx, x + hw * 0.72, y - tall * 0.22, hw * 0.3, tall * 0.22, hw * 0.08);
  ctx.fill();
}
