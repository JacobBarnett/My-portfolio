import { useEffect, useRef } from "react";
import {
  meanMotion, topocentric, thetaMinForMaxElevation,
  project, inShadow, panelNormal, trackDirection, flare, rangeBrightness,
  PERSEIDS, awayFromRadiant, foreshorten, lightCurve, rng, nextGap,
} from "./sky-objects";
import "./Sky.css";

// The same sky the orrery sits in, carried down the rest of the page.
//
// Two canvases. The star field is painted once per size and never animates,
// because repainting four hundred stars sixty times a second to move three
// things is wasteful. The live layer on top holds only what moves: meteors,
// and a satellite working its way across. The only thing that changes while
// you scroll is how much of either is left, which is what keeps them from
// competing with the words in front.
const TAU = Math.PI * 2;
const rad = (d) => (d * Math.PI) / 180;

// Deliberately thinner than the hero's field, which is one star per 2400 px².
const DENSITY = 3200;

// How much of the sky survives at the bottom of the page.
const FLOOR = 0.52;

// The observer's situation. A satellite is only lit near twilight -- deep
// night puts the Earth's shadow above the observer and low orbit goes dark --
// so the Sun sits just below the horizon, which is when you would really be
// standing outside watching one.
const ALT = 550;                 // km, a Starlink-ish shell
const SUN_ELEV = rad(-20);
const CAM_AZ = rad(90);          // looking east, across the track
const CAM_ELEV = rad(50);
const FOV = rad(70);

// Mean seconds between arrivals. Compressed against the real sky, where even
// the Perseids at peak manage only one or two a minute; a page nobody stares
// at for an hour needs a denser sky than the real one to read as a sky at all.
const SHOWER_GAP = 11;
const SPORADIC_GAP = 4.5;

// The spacecraft that fly over. These are rendered from the mining
// simulator's own models by scripts/render-sky-craft.html, so the craft
// crossing this page and the craft in the simulator are the same four, and
// cannot drift apart. The sheet is one row of square cells.
const CRAFT_SHEET = process.env.PUBLIC_URL + "/sky-craft.webp";
const CRAFT_COUNT = 4;
const CRAFT_CELL = 192;

// You can genuinely see two satellites at once at twilight, so the sky is
// allowed two, and usually has one.
const MAX_PASSES = 2;

const sunAt = (az, el) => [
  Math.sin(az) * Math.cos(el),
  Math.cos(az) * Math.cos(el),
  Math.sin(el),
];

export default function Sky() {
  const starRef = useRef(null);
  const liveRef = useRef(null);

  useEffect(() => {
    const starCanvas = starRef.current;
    const liveCanvas = liveRef.current;
    if (!starCanvas || !liveCanvas) return undefined;
    const ctx = starCanvas.getContext("2d");
    const live = liveCanvas.getContext("2d");
    if (!ctx || !live) return undefined;          // jsdom, and anything without 2d

    let w = 0;
    let h = 0;
    let dpr = 1;

    function paint() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth;
      h = window.innerHeight;
      for (const [cv, c] of [[starCanvas, ctx], [liveCanvas, live]]) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, w, h);
      }

      // one faint bloom, so the field is not a flat scatter
      const g = ctx.createRadialGradient(w * 0.78, h * 0.3, 0, w * 0.78, h * 0.3, w * 0.55);
      g.addColorStop(0, "rgba(42,74,124,.22)");
      g.addColorStop(1, "rgba(10,22,40,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      let s = 981173;                     // the hero's seed, so it is one sky
      const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
      const n = Math.round((w * h) / DENSITY);
      for (let i = 0; i < n; i++) {
        const x = rnd() * w;
        const y = rnd() * h;
        const mag = Math.pow(rnd(), 2.8);
        const a = 0.12 + mag * 0.58;
        ctx.fillStyle = rnd() < 0.18
          ? `rgba(224,206,174,${a.toFixed(3)})`
          : `rgba(206,221,245,${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, 0.3 + mag * 1.1, 0, TAU);
        ctx.fill();
      }
    }

    // The canvases are fixed to the viewport, so depth has to come from the
    // scroll position rather than from where a star sits on the canvas.
    let queued = false;
    function depth() {
      queued = false;
      const max = Math.max(1, document.body.scrollHeight - window.innerHeight);
      const k = Math.min(1, window.scrollY / (max * 0.6));
      const o = (1 - (1 - FLOOR) * k).toFixed(3);
      starCanvas.style.opacity = o;
      liveCanvas.style.opacity = o;
    }
    function onScroll() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(depth);
    }

    /* ─────────────────────────── the live layer ─────────────────────── */

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const rnd = rng(0x5eed51);
    const N = meanMotion(ALT);

    let meteors = [];
    let passes = [];

    // Loaded lazily and never waited on. If it does not arrive, or the
    // browser will not take webp, the craft is drawn by hand instead and the
    // page is none the worse for it.
    let sheet = null;
    const sheetImg = new Image();
    sheetImg.decoding = "async";
    sheetImg.onload = () => { sheet = sheetImg; };
    sheetImg.src = CRAFT_SHEET;
    let nextShower = 1.5;
    let nextSporadic = 3;
    let nextPass = 4;
    let clock = 0;
    let raf = 0;
    let last = 0;

    /* -------- meteors -------- */

    function spawnMeteor(shower) {
      // Shower members all radiate from one point, so their direction is set
      // by where they appear; sporadics come from wherever they like.
      const x = rnd();
      const y = rnd() * 0.72;
      let dx;
      let dy;
      let reach;
      if (shower) {
        [dx, dy] = awayFromRadiant(PERSEIDS.radiant, x, y);
        // A meteor near the radiant is coming almost straight at you, so it
        // draws a short path. One far from it shows its full length.
        reach = foreshorten(PERSEIDS.radiant, x, y);
        if (reach < 0.08) return;                 // too head-on to be worth drawing
      } else {
        const a = rnd() * TAU;
        dx = Math.cos(a);
        dy = Math.sin(a) * 0.55 + 0.45;           // sporadics still fall downward
        const m = Math.hypot(dx, dy);
        dx /= m;
        dy /= m;
        reach = 0.45 + rnd() * 0.4;
      }
      const mag = shower ? 0.55 + rnd() * 0.45 : 0.2 + rnd() * 0.33;
      // Composition decides colour in the real thing: magnesium burns
      // blue-white, sodium and iron warm. The bright ones skew warm.
      const warm = rnd() < (shower ? 0.4 : 0.25);
      meteors.push({
        x: x * w,
        y: y * h,
        dx,
        dy,
        len: reach * (shower ? 150 + rnd() * 190 : 60 + rnd() * 90) * (w / 1440 * 0.6 + 0.4),
        dur: shower ? 0.5 + rnd() * 0.45 : 0.34 + rnd() * 0.3,
        t0: clock,
        mag,
        peak: 0.6 + rnd() * 0.14,
        width: shower ? 1.5 + rnd() * 1.3 : 0.9 + rnd() * 0.7,
        col: warm ? "255,218,166" : "216,232,255",
        // only the brightest leave a lingering ionisation train or break up
        train: mag > 0.78 ? 0.55 + rnd() * 0.5 : 0,
        burst: mag > 0.88,
      });
    }

    function drawMeteor(m) {
      const age = clock - m.t0;
      const u = age / m.dur;
      const headX = m.x + m.dx * m.len * Math.min(1, u);
      const headY = m.y + m.dy * m.len * Math.min(1, u);

      // The train outlives the meteor: a faint line along the path it took.
      if (m.train && age > m.dur) {
        const fade = 1 - (age - m.dur) / m.train;
        if (fade > 0) {
          live.strokeStyle = `rgba(${m.col},${(fade * 0.17 * m.mag).toFixed(3)})`;
          live.lineWidth = m.width * 0.6;
          live.lineCap = "round";
          live.beginPath();
          live.moveTo(m.x + m.dx * m.len * 0.25, m.y + m.dy * m.len * 0.25);
          live.lineTo(headX, headY);
          live.stroke();
        }
        return;
      }
      if (u >= 1) return;

      const b = lightCurve(u, m.peak) * m.mag;
      if (b <= 0.001) return;

      const tail = m.len * 0.3 * (0.35 + b);
      const tx = headX - m.dx * tail;
      const ty = headY - m.dy * tail;
      const grad = live.createLinearGradient(tx, ty, headX, headY);
      grad.addColorStop(0, `rgba(${m.col},0)`);
      grad.addColorStop(0.65, `rgba(${m.col},${(b * 0.4).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${m.col},${b.toFixed(3)})`);
      live.strokeStyle = grad;
      live.lineWidth = m.width * (0.55 + 0.65 * b);
      live.lineCap = "round";
      live.beginPath();
      live.moveTo(tx, ty);
      live.lineTo(headX, headY);
      live.stroke();

      const r = m.width * (1.4 + 2.6 * b);
      const glow = live.createRadialGradient(headX, headY, 0, headX, headY, r * 3.4);
      glow.addColorStop(0, `rgba(255,252,244,${(b * 0.9).toFixed(3)})`);
      glow.addColorStop(0.3, `rgba(${m.col},${(b * 0.4).toFixed(3)})`);
      glow.addColorStop(1, `rgba(${m.col},0)`);
      live.fillStyle = glow;
      live.beginPath();
      live.arc(headX, headY, r * 3.4, 0, TAU);
      live.fill();

      // The brightest fragment as they are consumed, which is the terminal
      // flash on a fireball.
      if (m.burst && u > m.peak + 0.1) {
        const k = (u - m.peak - 0.1) / (0.9 - m.peak);
        if (k > 0 && k < 1) {
          live.strokeStyle = `rgba(255,246,228,${((1 - k) * 0.4 * m.mag).toFixed(3)})`;
          live.lineWidth = 1;
          live.beginPath();
          live.arc(headX, headY, 2 + k * 13, 0, TAU);
          live.stroke();
        }
      }
    }

    /* -------- the satellite -------- */

    function newPass() {
      const peak = rad(32 + rnd() * 30);
      const tm = thetaMinForMaxElevation(ALT, peak);
      // Either the Sun sits off to the side, so the pass stays lit all the way
      // across and can throw a glint, or it sits behind the observer, so the
      // satellite flies into the Earth's shadow and winks out partway.
      const willEclipse = rnd() < 0.4;
      const p = {
        tm,
        craft: Math.floor(rnd() * CRAFT_COUNT),
        sense: rnd() < 0.5 ? 1 : -1,
        sun: sunAt(willEclipse ? 0 : rad(90), SUN_ELEV),
        tilt: rad(16 + rnd() * 9),
        cy: 0.16 + rnd() * 0.34,
        s: 0,
        sOut: 0,
      };
      const win = findWindow(p);
      if (!win) return null;
      [p.s, p.sOut] = win;
      // Start part-way in now and then, so the page does not always have to be
      // waited at for a satellite to appear.
      if (rnd() < 0.45) p.s += (p.sOut - p.s) * rnd() * 0.7;
      return p;
    }

    function sample(p, s) {
      const t = topocentric(ALT, p.tm, p.sense * s);
      const scr = project(t.look, CAM_AZ, CAM_ELEV, FOV, w, h, p.cy);
      return scr ? { ...t, ...scr } : null;
    }

    // Where along its track the pass is actually inside the window. Scanning
    // for it beats guessing, and it has to be redone when the window resizes.
    function findWindow(p) {
      const pad = 70;
      let a = null;
      let b = null;
      for (let s = -0.75; s < 0.75; s += 0.002) {
        const q = sample(p, s);
        const on = q && q.elev > rad(2)
          && q.x > -pad && q.x < w + pad && q.y > -pad && q.y < h + pad;
        if (on) {
          if (a === null) a = s;
          b = s;
        }
      }
      return a === null || b - a < 0.02 ? null : [a, b];
    }

    function drawSatellite(p) {
      const q = sample(p, p.s);
      if (!q) return;
      if (inShadow(q.pos, p.sun)) return;         // in the Earth's shadow

      const ahead = sample(p, p.s + 0.004) || q;
      const heading = Math.atan2(ahead.y - q.y, ahead.x - q.x);

      const base = 0.5 + 0.5 * rangeBrightness(q.range, ALT);
      const normal = panelNormal(q.pos, trackDirection(p.tm, p.sense * p.s), p.tilt);
      const glint = flare(normal, p.sun, q.look);
      const bright = Math.min(1, base + glint * 2.2);
      // Nearer passes read bigger. Real ones do not resolve at all, so this is
      // the one liberty taken here -- the craft is drawn as if seen close.
      const k = (16 + 13 * rangeBrightness(q.range, ALT)) * Math.min(1.25, w / 1440 + 0.25);

      live.save();
      live.translate(q.x, q.y);

      // the glow, which is all you would really see
      const gr = k * (1.1 + glint * 5.5);
      const glow = live.createRadialGradient(0, 0, 0, 0, 0, gr);
      glow.addColorStop(0, `rgba(255,248,232,${(0.5 * bright).toFixed(3)})`);
      glow.addColorStop(0.22, `rgba(226,205,160,${(0.26 * bright).toFixed(3)})`);
      glow.addColorStop(1, "rgba(200,169,110,0)");
      live.fillStyle = glow;
      live.beginPath();
      live.arc(0, 0, gr, 0, TAU);
      live.fill();

      live.globalAlpha = Math.min(1, 0.72 * bright + 0.28);

      if (sheet) {
        // A real satellite holds its attitude: the bus points at the Earth
        // and the arrays sit across the track. So the sprite stays upright
        // and is only mirrored to face the way it is going, rather than
        // being spun to the heading like an aeroplane.
        const size = k * 2.9;
        live.scale(Math.cos(heading) < 0 ? -1 : 1, 1);
        live.drawImage(
          sheet,
          p.craft * CRAFT_CELL, 0, CRAFT_CELL, CRAFT_CELL,
          -size / 2, -size / 2, size, size,
        );
        if (glint > 0.02) {
          live.globalAlpha = 1;
          live.strokeStyle = `rgba(255,253,246,${Math.min(0.95, glint).toFixed(3)})`;
          live.lineWidth = Math.max(0.8, k / 32);
          live.beginPath();
          live.moveTo(-size * 0.42, 0);
          live.lineTo(size * 0.42, 0);
          live.stroke();
        }
        live.restore();
        return;
      }

      live.rotate(heading);
      const u = k / 30;                            // one unit ~ the craft's scale

      // Solar arrays, on the axis across the direction of travel, as most
      // craft in low orbit carry them.
      for (const side of [-1, 1]) {
        live.fillStyle = "#24406e";
        live.fillRect(-2.8 * u, side * 5.2 * u, 5.6 * u, side * 12.8 * u);
        live.strokeStyle = "rgba(150,178,220,.55)";
        live.lineWidth = Math.max(0.4, 0.35 * u);
        live.strokeRect(-2.8 * u, side * 5.2 * u, 5.6 * u, side * 12.8 * u);
        live.beginPath();
        for (let i = 1; i < 4; i++) {
          const yy = side * (5.2 + (12.8 * i) / 4) * u;
          live.moveTo(-2.8 * u, yy);
          live.lineTo(2.8 * u, yy);
        }
        live.moveTo(0, side * 5.2 * u);
        live.lineTo(0, side * 18 * u);
        live.stroke();
        // the boom out to the array
        live.strokeStyle = "rgba(214,226,244,.8)";
        live.lineWidth = Math.max(0.5, 0.5 * u);
        live.beginPath();
        live.moveTo(0, side * 3.1 * u);
        live.lineTo(0, side * 5.2 * u);
        live.stroke();
      }

      // The bus. Real spacecraft are wrapped in multi-layer insulation, which
      // is why so many of them are gold -- the same gold this page uses.
      live.fillStyle = "#c8a96e";
      live.fillRect(-4.6 * u, -3.2 * u, 9.2 * u, 6.4 * u);
      live.fillStyle = "rgba(255,241,214,.45)";
      live.fillRect(-4.6 * u, -3.2 * u, 9.2 * u, 1.8 * u);
      live.strokeStyle = "rgba(90,72,42,.75)";
      live.lineWidth = Math.max(0.4, 0.35 * u);
      live.strokeRect(-4.6 * u, -3.2 * u, 9.2 * u, 6.4 * u);

      // A dish on the leading face and a thin antenna mast behind, which is
      // what makes a shape this small read as a satellite at all.
      live.fillStyle = "#e4ebf6";
      live.beginPath();
      live.ellipse(6.4 * u, 0, 1.5 * u, 3.1 * u, 0, 0, TAU);
      live.fill();
      live.strokeStyle = "rgba(214,226,244,.85)";
      live.lineWidth = Math.max(0.5, 0.45 * u);
      live.beginPath();
      live.moveTo(4.6 * u, 0);
      live.lineTo(6.4 * u, 0);
      live.moveTo(-4.6 * u, 0);
      live.lineTo(-9.2 * u, 0);
      live.stroke();
      live.fillStyle = "rgba(236,242,250,.9)";
      live.beginPath();
      live.arc(-9.2 * u, 0, 0.8 * u, 0, TAU);
      live.fill();

      // and the glint itself, a hard specular line off the panel
      if (glint > 0.02) {
        live.globalAlpha = 1;
        live.strokeStyle = `rgba(255,253,246,${Math.min(0.95, glint).toFixed(3)})`;
        live.lineWidth = Math.max(0.8, 0.9 * u);
        live.beginPath();
        live.moveTo(0, -18 * u);
        live.lineTo(0, 18 * u);
        live.stroke();
      }
      live.restore();
    }

    /* -------- the loop -------- */

    function step(now) {
      raf = 0;
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      clock += dt;

      nextShower -= dt;
      nextSporadic -= dt;
      nextPass -= dt;
      if (nextShower <= 0) {
        spawnMeteor(true);
        nextShower = nextGap(rnd, SHOWER_GAP);
      }
      if (nextSporadic <= 0) {
        spawnMeteor(false);
        nextSporadic = nextGap(rnd, SPORADIC_GAP);
      }
      if (passes.length < MAX_PASSES && nextPass <= 0) {
        const fresh = newPass();
        if (fresh) passes.push(fresh);
        nextPass = 70 + rnd() * 90;
      }

      meteors = meteors.filter((m) => clock - m.t0 < m.dur + m.train + 0.05);
      passes = passes.filter((q) => {
        q.s += N * dt;
        return q.s <= q.sOut;
      });

      live.clearRect(0, 0, w, h);
      for (const m of meteors) drawMeteor(m);
      for (const q of passes) drawSatellite(q);

      if (meteors.length || passes.length) {
        raf = requestAnimationFrame(step);
      } else {
        // Nothing in flight, so stop burning frames and wake for the next one.
        last = 0;
        const until = Math.max(
          0.05,
          Math.min(nextShower, nextSporadic, nextPass),
        );
        sleptFrom = performance.now();
        wake = setTimeout(tick, until * 1000);
      }
    }

    let wake = 0;
    let sleptFrom = 0;
    function tick() {
      wake = 0;
      // Time spent asleep still passed, so the countdowns have to be carried
      // forward by the wall clock. Advancing them by the next frame's delta
      // instead would make every wake worth sixteen milliseconds.
      if (sleptFrom) {
        const slept = (performance.now() - sleptFrom) / 1000;
        sleptFrom = 0;
        clock += slept;
        nextShower -= slept;
        nextSporadic -= slept;
        nextPass -= slept;
      }
      if (!raf) raf = requestAnimationFrame(step);
    }

    function stopLive() {
      if (raf) cancelAnimationFrame(raf);
      if (wake) clearTimeout(wake);
      raf = 0;
      wake = 0;
      last = 0;
      sleptFrom = 0;
    }

    function startLive() {
      if (motionQuery.matches || document.hidden) return;
      if (!raf && !wake) tick();
    }

    function onVisibility() {
      if (document.hidden) {
        stopLive();
        live.clearRect(0, 0, w, h);
      } else {
        // Skipping the gap rather than replaying it, so a tab left open for an
        // hour does not come back to an hour's worth of meteors at once.
        meteors = [];
        passes = [];
        startLive();
      }
    }

    function onMotion() {
      if (motionQuery.matches) {
        stopLive();
        live.clearRect(0, 0, w, h);
      } else {
        startLive();
      }
    }

    function onResize() {
      paint();
      depth();
      meteors = [];
      // A pass is framed against the window it started in, so each one has to
      // be re-framed when the window changes shape, or dropped if it no
      // longer crosses the view at all.
      passes = passes.filter((q) => {
        const win = findWindow(q);
        if (!win) return false;
        [, q.sOut] = win;
        q.s = Math.max(win[0], Math.min(q.s, win[1]));
        return true;
      });
      startLive();
    }

    paint();
    depth();
    startLive();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);
    motionQuery.addEventListener("change", onMotion);
    return () => {
      stopLive();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
      motionQuery.removeEventListener("change", onMotion);
    };
  }, []);

  return (
    <>
      <canvas className="sky" ref={starRef} aria-hidden="true" />
      <canvas className="sky sky-live" ref={liveRef} aria-hidden="true" />
    </>
  );
}
