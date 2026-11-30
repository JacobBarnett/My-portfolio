import { useCallback, useEffect, useRef, useState } from "react";
import { PROJECTS, COMET, TAU, makeBelt, place } from "./orbits.mjs";
import "./Orrery.css";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const mix = (c, d, t) => [
  lerp(c[0], d[0], t),
  lerp(c[1], d[1], t),
  lerp(c[2], d[2], t),
];
const rgba = (c, a) =>
  `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

const WHITE = [255, 250, 238];
const SHADE = [9, 18, 34];
const GOLD = [200, 169, 110];
const STAR_PAD = 34;
const BELT = makeBelt();

// Canvas filters are how the bloom is blurred. A browser that will not take one
// gets the scene without that pass rather than something drawn wrong.
function canFilter() {
  try {
    const c = document.createElement("canvas").getContext("2d");
    c.filter = "blur(2px)";
    return c.filter.indexOf("blur") === 0;
  } catch {
    return false;
  }
}

export default function Orrery() {
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const [hoverKey, setHoverKey] = useState(null);
  const [selected, setSelected] = useState(null);
  const [ready, setReady] = useState(false);

  const close = useCallback(() => setSelected(null), []);

  // the loop reads these through the ref, so selecting does not restart it
  useEffect(() => {
    if (sceneRef.current) sceneRef.current.selectedKey = selected ? selected.key : null;
  }, [selected]);

  useEffect(() => {
    if (!selected) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, close]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return undefined;
    // Deliberately NOT { alpha: false }. An opaque context cannot be cleared
    // to transparent -- clearRect just paints it black -- and this canvas
    // covers the whole hero, so an opaque one hides the page's own sky, and
    // with it every meteor and satellite that crosses the first screen.
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;           // jsdom, and anything else without 2d

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let calm = motionQuery.matches;
    const onMotion = (e) => {
      calm = e.matches;
    };
    motionQuery.addEventListener("change", onMotion);
    const bloomOK = canFilter();
    const glow = document.createElement("canvas");
    const gctx = glow.getContext("2d");

    const S = {
      W: 0, H: 0, DPR: 1, wide: true,
      cx: 0, cy: 0, R: 1, squash: 0.46,
      t: 0, rate: 1, dim: 0,
      px: 0.5, py: 0.5, hasPointer: false, parX: 0, parY: 0,
      hoverKey: null, stickKey: null, selectedKey: null,
      zoom: 0, visible: true,
      stars: null, starW: 0, starH: 0, live: [],
      bodies: PROJECTS.map((p) => ({ ...p, hot: 0, x: 0, y: 0, r: 0, X: 0, Y: 0, ox: 0, oy: 0 })),
      cometAt: null,
    };
    sceneRef.current = S;

    /* ---------- star field, baked once per size ---------- */
    function buildStars() {
      S.starW = S.W + STAR_PAD * 2;
      S.starH = S.H + STAR_PAD * 2;
      if (!S.stars) S.stars = document.createElement("canvas");
      S.stars.width = Math.round(S.starW * S.DPR);
      S.stars.height = Math.round(S.starH * S.DPR);
      const s = S.stars.getContext("2d");
      s.setTransform(S.DPR, 0, 0, S.DPR, 0, 0);
      s.clearRect(0, 0, S.starW, S.starH);

      const neb = [
        [S.starW * 0.74, S.starH * 0.26, S.starW * 0.46, "rgba(42,74,124,.30)"],
        [S.starW * 0.24, S.starH * 0.8, S.starW * 0.42, "rgba(28,52,96,.26)"],
        [S.starW * 0.66, S.starH * 0.52, S.starW * 0.34, "rgba(200,169,110,.07)"],
      ];
      for (const [x, y, r, c] of neb) {
        const g = s.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, c);
        g.addColorStop(1, "rgba(10,22,40,0)");
        s.fillStyle = g;
        s.fillRect(0, 0, S.starW, S.starH);
      }

      let seed = 981173;
      const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
      const n = Math.round((S.starW * S.starH) / 2400);
      for (let i = 0; i < n; i++) {
        const x = rnd() * S.starW;
        const y = rnd() * S.starH;
        const mag = Math.pow(rnd(), 2.6);
        const a = 0.16 + mag * 0.72;
        s.fillStyle = rnd() < 0.18
          ? `rgba(224,206,174,${a.toFixed(3)})`
          : `rgba(206,221,245,${a.toFixed(3)})`;
        s.beginPath();
        s.arc(x, y, 0.32 + mag * 1.25, 0, TAU);
        s.fill();
      }
      for (let i = 0; i < 9; i++) {
        const x = rnd() * S.starW;
        const y = rnd() * S.starH;
        const L = 3.5 + rnd() * 5;
        const g = s.createLinearGradient(x - L, y, x + L, y);
        g.addColorStop(0, "rgba(210,224,248,0)");
        g.addColorStop(0.5, "rgba(230,240,255,.5)");
        g.addColorStop(1, "rgba(210,224,248,0)");
        s.fillStyle = g;
        s.fillRect(x - L, y - 0.4, L * 2, 0.8);
        const g2 = s.createLinearGradient(x, y - L, x, y + L);
        g2.addColorStop(0, "rgba(210,224,248,0)");
        g2.addColorStop(0.5, "rgba(230,240,255,.5)");
        g2.addColorStop(1, "rgba(210,224,248,0)");
        s.fillStyle = g2;
        s.fillRect(x - 0.4, y - L, 0.8, L * 2);
      }
      S.live = [];
      for (let i = 0; i < 22; i++) {
        S.live.push({ x: rnd(), y: rnd(), r: 0.8 + rnd() * 1.1, ph: rnd() * TAU, sp: 0.5 + rnd() });
      }
    }

    function resize() {
      const r = stage.getBoundingClientRect();
      S.W = Math.max(1, Math.round(r.width));
      S.H = Math.max(1, Math.round(r.height));
      S.DPR = clamp(window.devicePixelRatio || 1, 1, 2);
      canvas.width = Math.round(S.W * S.DPR);
      canvas.height = Math.round(S.H * S.DPR);
      ctx.setTransform(S.DPR, 0, 0, S.DPR, 0, 0);
      glow.width = Math.max(1, Math.round(S.W * 0.5));
      glow.height = Math.max(1, Math.round(S.H * 0.5));
      buildStars();
    }

    function geometry() {
      S.wide = S.W > 860;
      S.cx = S.wide ? S.W * 0.69 : S.W * 0.5;
      S.cy = S.wide ? S.H * 0.48 : S.H * 0.25;
      S.R = S.wide
        ? Math.min(S.W * 0.28, S.H * 0.46)
        : Math.min(S.W * 0.355, S.H * 0.185);
    }

    const toScreen = (p, zoomR, ox, oy) => ({
      x: S.cx + ox + p.X * zoomR,
      y: S.cy + oy + p.Y * S.squash * zoomR,
    });

    /* ---------- pieces ---------- */
    function drawOrbit(b, alpha, bright, zoomR, ox, oy) {
      ctx.beginPath();
      const N = 128;
      const cw = Math.cos(b.w);
      const sw = Math.sin(b.w);
      const k = Math.sqrt(1 - b.e * b.e);
      for (let i = 0; i <= N; i++) {
        const E = (i / N) * TAU;
        const qx = b.a * (Math.cos(E) - b.e);
        const qy = b.a * k * Math.sin(E);
        const X = qx * cw - qy * sw;
        const Y = qx * sw + qy * cw;
        const x = S.cx + ox + X * zoomR;
        const y = S.cy + oy + Y * S.squash * zoomR;
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.lineWidth = bright > 0.5 ? 1.5 : 1;
      ctx.strokeStyle = bright > 0.01
        ? rgba(mix([146, 160, 196], [212, 182, 124], bright), (0.22 + 0.52 * bright) * alpha)
        : `rgba(146,160,196,${0.22 * alpha})`;
      ctx.stroke();
    }

    function drawTrail(b, alpha, zoomR, ox, oy) {
      const span = b.P * 0.165;
      const N = 26;
      const col = mix(b.col, WHITE, 0.25);
      ctx.lineCap = "round";
      for (let i = 0; i < N; i++) {
        const p0 = toScreen(place(b, S.t - span * (i / N)), zoomR, ox, oy);
        const p1 = toScreen(place(b, S.t - span * ((i + 1) / N)), zoomR, ox, oy);
        const f = 1 - i / N;
        ctx.strokeStyle = rgba(col, Math.pow(f, 1.7) * 0.5 * alpha);
        ctx.lineWidth = Math.max(0.5, b.size * 0.42 * Math.pow(f, 1.3));
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
    }

    // The ring lies in the orbital plane, so it is squashed the same way, and
    // it is drawn in two halves with the planet between them.
    function drawRing(b, half, alpha) {
      const rx = b.r * 2.25;
      const ry = rx * S.squash;
      for (let k = 0; k < 3; k++) {
        const f = 1 + k * 0.17;
        ctx.beginPath();
        ctx.ellipse(
          b.x, b.y, rx * f, ry * f, 0,
          half === "back" ? Math.PI : 0,
          half === "back" ? TAU : Math.PI,
        );
        ctx.lineWidth = Math.max(0.7, b.r * (0.3 - k * 0.07));
        ctx.strokeStyle = rgba(
          mix(b.col, WHITE, 0.1),
          (0.34 - k * 0.09) * alpha * (half === "back" ? 0.5 : 1),
        );
        ctx.stroke();
      }
    }

    function drawBody(b, alpha) {
      const r = b.r;
      let lx = S.cx + b.ox - b.x;
      let ly = S.cy + b.oy - b.y;
      const L = Math.hypot(lx, ly) || 1;
      lx /= L;
      ly /= L;

      if (b.hot > 0.01) {
        const hg = ctx.createRadialGradient(b.x, b.y, r * 0.6, b.x, b.y, r * 4.2);
        hg.addColorStop(0, rgba(GOLD, 0.34 * b.hot * alpha));
        hg.addColorStop(1, "rgba(200,169,110,0)");
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.arc(b.x, b.y, r * 4.2, 0, TAU);
        ctx.fill();
      }

      const g = ctx.createRadialGradient(
        b.x + lx * r * 0.52, b.y + ly * r * 0.52, r * 0.04, b.x, b.y, r * 1.04,
      );
      g.addColorStop(0, rgba(mix(b.col, WHITE, 0.8), alpha));
      g.addColorStop(0.3, rgba(mix(b.col, WHITE, 0.26), alpha));
      g.addColorStop(0.62, rgba(b.col, alpha));
      g.addColorStop(0.88, rgba(mix(b.col, SHADE, 0.44), alpha));
      g.addColorStop(1, rgba(mix(b.col, SHADE, 0.66), alpha));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, TAU);
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, TAU);
      ctx.clip();
      const ang = Math.atan2(ly, lx);
      ctx.lineWidth = Math.max(0.8, r * 0.2);
      ctx.strokeStyle = rgba(mix(b.col, WHITE, 0.85), 0.5 * alpha);
      ctx.beginPath();
      ctx.arc(b.x + lx * r * 0.08, b.y + ly * r * 0.08, r * 0.95, ang - 1.05, ang + 1.05);
      ctx.stroke();
      ctx.restore();

      if (b.featured) {
        ctx.strokeStyle = rgba(GOLD, (0.26 + b.hot * 0.5) * alpha);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(b.x, b.y, r + 4.5 + b.hot * 2, 0, TAU);
        ctx.stroke();
      }
    }

    // Labels go on the far side of the body from the star and step aside when
    // two of them land on the same patch of sky.
    function drawLabels(alphaOf) {
      const placed = [];
      const CAND = [
        [0, 0], [17, 0], [0, -15], [0, 15], [34, 0], [17, -15], [17, 15],
        [51, 0], [34, -22], [34, 22], [0, -32], [0, 32], [68, 0],
      ];
      const order = [...S.bodies].sort((a, b) => b.hot - a.hot);
      for (const b of order) {
        const alpha = alphaOf(b);
        if (alpha < 0.05) continue;
        let dx = b.x - (S.cx + b.ox);
        let dy = b.y - (S.cy + b.oy);
        const d = Math.hypot(dx, dy) || 1;
        dx /= d;
        dy /= d;
        ctx.font = `${b.hot > 0.5 ? "500" : "400"} 11.5px "DM Sans",system-ui,sans-serif`;
        const wTxt = ctx.measureText(b.short).width;
        const base = b.r + 11 + b.hot * 3 + (b.ring ? b.r * 1.5 : 0);

        let lx = 0;
        let ly = 0;
        let box = null;
        let clear = false;
        for (let k = 0; k < CAND.length; k++) {
          const off = base + CAND[k][0];
          lx = b.x + dx * off - dy * CAND[k][1];
          ly = b.y + dy * off * 0.85 + dx * CAND[k][1];
          const x0 = dx >= 0 ? lx - 3 : lx - wTxt - 3;
          // a per-iteration binding, so the closure below cannot see a later one
          const tryBox = { x0, y0: ly - 9, x1: x0 + wTxt + 6, y1: ly + 9 };
          box = tryBox;
          const hit = placed.some(
            (q) =>
              tryBox.x0 < q.x1 &&
              tryBox.x1 > q.x0 &&
              tryBox.y0 < q.y1 &&
              tryBox.y1 > q.y0,
          );
          if (!hit) {
            clear = true;
            break;
          }
        }
        // Two bodies do converge on screen from time to time. When there is
        // genuinely nowhere to put this one, drop it rather than print it over
        // its neighbour -- the hovered label is placed first, so it is never
        // the one dropped.
        if (!clear) continue;
        placed.push(box);

        const right = dx >= 0;
        ctx.textAlign = right ? "left" : "right";
        ctx.textBaseline = "middle";
        ctx.shadowColor = "rgba(6,14,27,.95)";
        ctx.shadowBlur = 5;
        ctx.fillStyle = rgba(
          mix(GOLD, WHITE, b.hot * 0.55),
          (0.52 + b.hot * 0.48) * alpha,
        );
        ctx.fillText(
          b.short,
          right ? clamp(lx, 8, S.W - 8 - wTxt) : clamp(lx, 8 + wTxt, S.W - 8),
          ly,
        );
        ctx.shadowBlur = 0;
      }
    }

    function drawStar(alpha, zoomR, ox, oy, spread) {
      const sx = S.cx + ox;
      const sy = S.cy + oy;
      const breathe = calm ? 1 : 1 + Math.sin(S.t * 1.1) * 0.035;
      const core = 10.5 * breathe * (zoomR / S.R);

      const corona = ctx.createRadialGradient(sx, sy, core * 0.5, sx, sy, core * 13);
      corona.addColorStop(0, rgba([245, 228, 192], 0.38 * alpha * spread));
      corona.addColorStop(0.22, rgba([208, 176, 116], 0.11 * alpha * spread));
      corona.addColorStop(1, "rgba(200,169,110,0)");
      ctx.fillStyle = corona;
      ctx.beginPath();
      ctx.arc(sx, sy, core * 13, 0, TAU);
      ctx.fill();

      const sw = core * 11;
      const streak = ctx.createLinearGradient(sx - sw, sy, sx + sw, sy);
      streak.addColorStop(0, "rgba(200,169,110,0)");
      streak.addColorStop(0.5, rgba([226, 203, 158], 0.16 * alpha * spread));
      streak.addColorStop(1, "rgba(200,169,110,0)");
      ctx.fillStyle = streak;
      ctx.fillRect(sx - sw, sy - core * 0.16, sw * 2, core * 0.32);

      const cg = ctx.createRadialGradient(sx, sy, 0, sx, sy, core);
      cg.addColorStop(0, rgba([255, 250, 238], alpha));
      cg.addColorStop(0.7, rgba([246, 228, 190], alpha));
      cg.addColorStop(1, rgba([226, 194, 136], alpha));
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(sx, sy, core, 0, TAU);
      ctx.fill();

      ctx.font = `600 ${(core * 1.35).toFixed(1)}px "DM Sans",system-ui,sans-serif`;
      ctx.fillStyle = rgba([10, 22, 40], 0.92 * alpha);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("JB", sx, sy + core * 0.06);
    }

    function drawComet(alpha, zoomR, ox, oy) {
      const p = place(COMET, S.t);
      const s = toScreen(p, zoomR, ox, oy);
      const q = COMET.a * (1 - COMET.e);
      const bright = clamp(Math.pow(q / Math.max(p.r, 0.02), 2), 0, 1);
      S.cometAt = null;
      if (bright < 0.03) return;
      let dx = s.x - (S.cx + ox);
      let dy = s.y - (S.cy + oy);
      const d = Math.hypot(dx, dy) || 1;
      dx /= d;
      dy /= d;
      const len = 26 + 108 * bright;

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(Math.atan2(dy, dx));
      const tg = ctx.createLinearGradient(0, 0, len, 0);
      tg.addColorStop(0, rgba([214, 232, 255], 0.5 * bright * alpha));
      tg.addColorStop(0.3, rgba([170, 200, 240], 0.2 * bright * alpha));
      tg.addColorStop(1, "rgba(150,185,235,0)");
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.moveTo(0, -2.4 - bright * 1.6);
      ctx.lineTo(len, -5 - bright * 9);
      ctx.lineTo(len, 5 + bright * 9);
      ctx.lineTo(0, 2.4 + bright * 1.6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = rgba([232, 243, 255], (0.6 + 0.4 * bright) * alpha);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 1.5 + bright * 1.6, 0, TAU);
      ctx.fill();
      S.cometAt = s;
    }

    function drawBelt(front, alpha, zoomR, ox, oy) {
      for (const k of BELT) {
        const p = place(k, S.t);
        if ((p.Y > 0) !== front) continue;
        const x = S.cx + ox + p.X * zoomR;
        const y = S.cy + oy + p.Y * S.squash * zoomR;
        ctx.fillStyle = rgba([196, 190, 172], k.al * alpha * (front ? 0.85 : 0.45));
        ctx.fillRect(x - k.s * 0.5, y - k.s * 0.5, k.s, k.s);
      }
    }

    // Only the things that genuinely emit light go into the bloom buffer.
    function drawGlowPass(zoomR, ox, oy, alphaOf, starFade) {
      gctx.setTransform(1, 0, 0, 1, 0, 0);
      gctx.clearRect(0, 0, glow.width, glow.height);
      gctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
      const sx = S.cx + ox;
      const sy = S.cy + oy;
      const core = 10.5 * (zoomR / S.R);
      const g = gctx.createRadialGradient(sx, sy, 0, sx, sy, core * 4.5);
      g.addColorStop(0, `rgba(255,238,200,${0.95 * starFade})`);
      g.addColorStop(0.35, `rgba(220,186,128,${0.4 * starFade})`);
      g.addColorStop(1, "rgba(200,169,110,0)");
      gctx.fillStyle = g;
      gctx.beginPath();
      gctx.arc(sx, sy, core * 4.5, 0, TAU);
      gctx.fill();
      for (const b of S.bodies) {
        const a = alphaOf(b);
        if (a < 0.02) continue;
        gctx.fillStyle = rgba(mix(b.col, WHITE, 0.45), (0.3 + b.hot * 0.55) * a);
        gctx.beginPath();
        gctx.arc(b.x, b.y, b.r * 0.85, 0, TAU);
        gctx.fill();
      }
      if (S.cometAt) {
        gctx.fillStyle = "rgba(220,238,255,.6)";
        gctx.beginPath();
        gctx.arc(S.cometAt.x, S.cometAt.y, 2.6, 0, TAU);
        gctx.fill();
      }
    }

    /* ---------- a frame ---------- */
    function frame(dt) {
      geometry();
      const sel = S.selectedKey
        ? S.bodies.find((b) => b.key === S.selectedKey)
        : null;

      // the clock stops while a project is open, and eases down while one is
      // merely held, which is what makes a body moving at a hundred pixels a
      // second possible to click
      const want = S.hoverKey || sel ? 0.16 : 1;
      S.rate = calm ? 0 : lerp(S.rate, sel ? 0 : want, Math.min(1, dt * 4));
      S.t += dt * S.rate;

      const par = S.hasPointer && !calm && !sel;
      S.parX = lerp(S.parX, par ? (S.px - 0.5) * 2 : 0, Math.min(1, dt * 3.5));
      S.parY = lerp(S.parY, par ? (S.py - 0.5) * 2 : 0, Math.min(1, dt * 3.5));
      S.squash = clamp(0.46 + (par ? S.parY * 0.06 : 0), 0.1, 0.98);

      S.zoom = lerp(S.zoom, sel ? 1 : 0, Math.min(1, dt * (sel ? 4.2 : 6)));
      const z = ease(clamp(S.zoom, 0, 1));
      const zoomR = S.R * (1 + 2.2 * z);

      let ox = -S.parX * 10;
      let oy = -S.parY * 8;
      for (const b of S.bodies) {
        const p = place(b, S.t);
        b.X = p.X;
        b.Y = p.Y;
      }
      if (sel) {
        // land the body clear of the description box rather than dead centre
        const tx = S.wide ? S.W * 0.54 : S.W * 0.5;
        const ty = S.wide ? S.H * 0.4 : S.H * 0.26;
        ox += z * (tx - S.cx - sel.X * zoomR);
        oy += z * (ty - S.cy - sel.Y * S.squash * zoomR);
      }
      for (const b of S.bodies) {
        b.ox = ox;
        b.oy = oy;
        b.x = S.cx + ox + b.X * zoomR;
        b.y = S.cy + oy + b.Y * S.squash * zoomR;
        b.r = b.size * 1.46 * (zoomR / S.R) * (1 + 0.14 * (b.Y / 0.95));
      }

      // hover, with hysteresis so a body already held is not lost the moment
      // the pointer stops moving
      let near = null;
      if (S.hasPointer && !sel) {
        const mx = S.px * S.W;
        const my = S.py * S.H;
        let best = Infinity;
        for (const b of S.bodies) {
          const d = Math.hypot(b.x - mx, b.y - my);
          const lim = Math.max(28, b.r + 18) + (b.key === S.stickKey ? 34 : 0);
          if (d < lim && d < best) {
            best = d;
            near = b;
          }
        }
      }
      S.stickKey = near ? near.key : null;
      const focusBody = sel || near;
      if ((S.hoverKey || null) !== (near ? near.key : null)) {
        S.hoverKey = near ? near.key : null;
        setHoverKey(S.hoverKey);
      }
      canvas.style.cursor = near && !sel ? "pointer" : "default";
      for (const b of S.bodies) {
        b.hot = lerp(b.hot, b === focusBody ? 1 : 0, Math.min(1, dt * 11));
      }

      S.dim = lerp(S.dim, focusBody ? 1 : 0, Math.min(1, dt * 7));
      const alphaOf = (b) =>
        sel
          ? b === sel ? 1 : 1 - 0.88 * z
          : b === near ? 1 : 1 - 0.42 * S.dim;
      const envAlpha = (sel ? 1 - 0.88 * z : 1) * (1 - 0.28 * S.dim);

      /* paint */
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      // Cleared rather than filled. The page's own sky sits behind this
      // canvas and carries the meteors and the satellite across the whole
      // page, so painting an opaque ground here would blank them out for the
      // entire first screen. The body behind is the same colour this used to
      // fill with, so nothing else changes.
      ctx.clearRect(0, 0, S.W, S.H);

      if (S.stars) {
        ctx.drawImage(S.stars, -STAR_PAD - S.parX * 14, -STAR_PAD - S.parY * 11, S.starW, S.starH);
        if (!calm) {
          for (const s of S.live) {
            const a = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(S.t * s.sp + s.ph));
            ctx.fillStyle = `rgba(226,238,255,${a.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(s.x * S.W - S.parX * 14, s.y * S.H - S.parY * 11, s.r, 0, TAU);
            ctx.fill();
          }
        }
      }

      {
        const sx = S.cx + ox;
        const sy = S.cy + oy;
        const GR = zoomR * 1.35;
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, GR);
        const ga = envAlpha * (1 - z);
        g.addColorStop(0, `rgba(46,84,142,${(0.3 * ga).toFixed(3)})`);
        g.addColorStop(0.45, `rgba(32,62,110,${(0.17 * ga).toFixed(3)})`);
        g.addColorStop(1, "rgba(16,34,62,0)");
        ctx.save();
        ctx.translate(sx, sy);
        ctx.scale(1, Math.max(0.35, S.squash * 1.5));
        ctx.translate(-sx, -sy);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, GR, 0, TAU);
        ctx.fill();
        ctx.restore();
      }

      for (const b of S.bodies) drawOrbit(b, alphaOf(b), b.hot, zoomR, ox, oy);
      drawBelt(false, envAlpha, zoomR, ox, oy);

      const back = S.bodies.filter((b) => b.Y <= 0).sort((a, b) => a.Y - b.Y);
      const front = S.bodies.filter((b) => b.Y > 0).sort((a, b) => a.Y - b.Y);
      const paint = (b) => {
        const a = alphaOf(b);
        drawTrail(b, a, zoomR, ox, oy);
        if (b.ring) drawRing(b, "back", a);
        drawBody(b, a);
        if (b.ring) drawRing(b, "front", a);
      };
      back.forEach(paint);
      drawStar(envAlpha, zoomR, ox, oy, 1 - z);
      drawBelt(true, envAlpha, zoomR, ox, oy);
      drawComet(envAlpha, zoomR, ox, oy);
      front.forEach(paint);

      if (bloomOK) {
        drawGlowPass(zoomR, ox, oy, alphaOf, 1 - z);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.63;
        ctx.filter = "blur(5.5px)";
        ctx.drawImage(glow, 0, 0, S.W, S.H);
        ctx.filter = "none";
        ctx.restore();
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
      }

      drawLabels(alphaOf);
    }

    /* ---------- input ---------- */
    const pointerAt = (e) => {
      const r = stage.getBoundingClientRect();
      S.px = (e.clientX - r.left) / r.width;
      S.py = (e.clientY - r.top) / r.height;
      S.hasPointer = true;
    };
    const onMove = (e) => pointerAt(e);
    const onLeave = () => {
      S.hasPointer = false;
    };
    const onDown = (e) => {
      pointerAt(e);
      const mx = S.px * S.W;
      const my = S.py * S.H;
      let hit = null;
      let best = Infinity;
      for (const b of S.bodies) {
        const d = Math.hypot(b.x - mx, b.y - my);
        const lim = Math.max(28, b.r + 18) + (b.key === S.stickKey ? 34 : 0);
        if (d < lim && d < best) {
          best = d;
          hit = b;
        }
      }
      if (hit) setSelected(PROJECTS.find((p) => p.key === hit.key));
      else if (S.selectedKey) setSelected(null);
    };
    canvas.addEventListener("pointermove", onMove, { passive: true });
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerdown", onDown, { passive: true });

    /* ---------- loop, paused while the hero is off screen ---------- */
    let raf = 0;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (S.visible) frame(dt);
      raf = requestAnimationFrame(tick);
    };

    const ro = new ResizeObserver(resize);
    ro.observe(stage);
    const io = new IntersectionObserver(
      ([entry]) => {
        S.visible = entry.isIntersecting;
        last = performance.now();
      },
      { threshold: 0 },
    );
    io.observe(stage);

    resize();
    setReady(true);
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      motionQuery.removeEventListener("change", onMotion);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown);
      sceneRef.current = null;
    };
  }, []);

  const hovered = hoverKey ? PROJECTS.find((p) => p.key === hoverKey) : null;

  return (
    <div className="orr" ref={stageRef}>
      <canvas
        className="orr-canvas"
        ref={canvasRef}
        aria-label="Six projects orbiting a central star. The same links are listed below."
      />

      {ready && hovered && !selected && (
        <div className="orr-peek" aria-hidden="true">
          <span className="orr-peek-stack">{hovered.stack}</span>
          <span className="orr-peek-name">{hovered.name}</span>
          <span className="orr-peek-go">Click to read more</span>
        </div>
      )}

      {selected && (
        <div className="orr-panel" role="dialog" aria-label={selected.name}>
          <button className="orr-close" onClick={close} aria-label="Close">
            &times;
          </button>
          <span className="orr-panel-stack">{selected.stack}</span>
          <h3 className="orr-panel-name">{selected.name}</h3>
          <p className="orr-panel-blurb">{selected.blurb}</p>
          <div className="orr-panel-data">
            <span>
              a <b>{selected.a.toFixed(2)}</b>
            </span>
            <span>
              e <b>{selected.e.toFixed(2)}</b>
            </span>
            <span>
              P <b>{selected.P.toFixed(1)}s</b>
            </span>
          </div>
          <div className="orr-panel-actions">
            <a
              className="orr-open"
              href={selected.route}
              target="_blank"
              rel="noreferrer"
            >
              Open {selected.short} <span aria-hidden="true">&#8599;</span>
            </a>
            <button className="orr-back" onClick={close} type="button">
              Back to orbit
            </button>
          </div>
        </div>
      )}

      {/* the same six destinations as plain links, for keyboards and readers */}
      <nav className="orr-srnav" aria-label="Projects">
        {PROJECTS.map((p) => (
          <a key={p.key} href={p.route} target="_blank" rel="noreferrer">
            {p.name}
          </a>
        ))}
      </nav>
    </div>
  );
}
