import { useEffect, useRef } from "react";
import "./Sky.css";

// The same sky the orrery sits in, carried down the rest of the page. It is
// painted once per size and never animates; the only thing that changes while
// you scroll is how much of it is left, which is what keeps it from competing
// with the words in front of it.
const TAU = Math.PI * 2;

// Deliberately thinner than the hero's field, which is one star per 2400 px².
const DENSITY = 3200;

// How much of the sky survives at the bottom of the page.
const FLOOR = 0.52;

export default function Sky() {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;          // jsdom, and anything without 2d

    let w = 0;
    let h = 0;

    function paint() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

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

    // The canvas is fixed to the viewport, so depth has to come from the
    // scroll position rather than from where a star sits on the canvas.
    let queued = false;
    function depth() {
      queued = false;
      const max = Math.max(1, document.body.scrollHeight - window.innerHeight);
      const k = Math.min(1, window.scrollY / (max * 0.6));
      canvas.style.opacity = (1 - (1 - FLOOR) * k).toFixed(3);
    }
    function onScroll() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(depth);
    }

    function onResize() {
      paint();
      depth();
    }

    paint();
    depth();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return <canvas className="sky" ref={ref} aria-hidden="true" />;
}
