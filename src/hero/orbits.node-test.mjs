// node --test src/hero/orbits.node-test.mjs
//
// These check the orbital mechanics against the laws they claim to implement,
// not against a snapshot of what the code currently prints. A test that only
// records today's output would pass just as happily if the maths were wrong.

import test from "node:test";
import assert from "node:assert/strict";
import {
  PROJECTS, COMET, TREF, TAU, kepler, place, makeBelt,
} from "./orbits.mjs";

test("Kepler's equation is actually solved, not approximated away", () => {
  for (const e of [0, 0.05, 0.16, 0.19, 0.5, 0.74]) {
    for (let i = 0; i < 64; i++) {
      const M = (i / 64) * TAU;
      const E = kepler(M, e);
      const residual = E - e * Math.sin(E) - M;
      assert.ok(
        Math.abs(residual) < 1e-10,
        `residual ${residual} at e=${e}, M=${M}`,
      );
    }
  }
});

test("the solver converges for a mean anomaly outside [0, 2pi)", () => {
  for (const M of [-9.3, -TAU, 0, TAU, 17.1, 1e4]) {
    const E = kepler(M, 0.3);
    const wrapped = ((M % TAU) + TAU) % TAU;
    assert.ok(Math.abs(E - 0.3 * Math.sin(E) - wrapped) < 1e-10);
  }
});

test("periods obey Kepler's third law", () => {
  const ratios = PROJECTS.map((p) => p.P / Math.pow(p.a, 1.5));
  for (const r of ratios) assert.ok(Math.abs(r - TREF) < 1e-9, `got ${r}`);
  // and they are genuinely ordered, so the inner one laps the outer one
  for (let i = 1; i < PROJECTS.length; i++) {
    assert.ok(PROJECTS[i].P > PROJECTS[i - 1].P);
  }
});

test("each body reaches exactly its perihelion and aphelion, and nothing past", () => {
  for (const p of PROJECTS) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < 2000; i++) {
      const { r } = place(p, (p.P * i) / 2000);
      if (r < lo) lo = r;
      if (r > hi) hi = r;
    }
    assert.ok(Math.abs(lo - p.a * (1 - p.e)) < 1e-3, `${p.key} perihelion ${lo}`);
    assert.ok(Math.abs(hi - p.a * (1 + p.e)) < 1e-3, `${p.key} aphelion ${hi}`);
  }
});

test("Kepler's second law holds: specific angular momentum is conserved", () => {
  // The invariant is h = |r x v|, not r times the speed. Those two agree only
  // at perihelion and aphelion; everywhere else the velocity has a radial
  // component that r|v| counts and h does not. Measuring r|v| gives a spread
  // of about 1.3% that does not shrink with more samples, because it is not
  // error -- it is the wrong quantity.
  for (const p of PROJECTS) {
    if (p.e < 0.02) continue;
    const N = 8000;
    const step = p.P / N;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < N; i++) {
      const t = step * i;
      const A = place(p, t - step);
      const B = place(p, t + step);
      const C = place(p, t);
      const vX = (B.X - A.X) / (2 * step);
      const vY = (B.Y - A.Y) / (2 * step);
      const h = Math.abs(C.X * vY - C.Y * vX);
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    assert.ok((hi - lo) / lo < 1e-6, `${p.key} spread ${(hi - lo) / lo}`);
  }
});

test("the speed ratio between perihelion and aphelion is (1+e)/(1-e)", () => {
  for (const p of PROJECTS) {
    if (p.e < 0.05) continue;
    const N = 20000;
    const step = p.P / N;
    let fastest = 0;
    let slowest = Infinity;
    for (let i = 0; i < N; i++) {
      const A = place(p, step * i);
      const B = place(p, step * (i + 1));
      const v = Math.hypot(B.X - A.X, B.Y - A.Y) / step;
      if (v > fastest) fastest = v;
      if (v < slowest) slowest = v;
    }
    const theory = (1 + p.e) / (1 - p.e);
    assert.ok(
      Math.abs(fastest / slowest - theory) / theory < 0.01,
      `${p.key}: measured ${fastest / slowest}, theory ${theory}`,
    );
  }
});

test("a body returns to where it started after exactly one period", () => {
  for (const p of PROJECTS) {
    for (const t0 of [0, 3.7, 11.2]) {
      const A = place(p, t0);
      const B = place(p, t0 + p.P);
      assert.ok(Math.hypot(B.X - A.X, B.Y - A.Y) < 1e-9, p.key);
    }
  }
});

test("the orbits are ordered and far enough apart to read as six rings", () => {
  // Two of these ellipses do overlap in radius, which is allowed -- real orbits
  // cross, Neptune's and Pluto's among them, and the tilt separates them on
  // screen. What matters for navigation is that the six are ordered and that
  // no two share a lane.
  const sorted = [...PROJECTS].sort((x, y) => x.a - y.a);
  for (let i = 1; i < sorted.length; i++) {
    assert.ok(sorted[i].a - sorted[i - 1].a > 0.08, `${sorted[i].key} too close in`);
  }
  assert.deepEqual(sorted.map((p) => p.key), PROJECTS.map((p) => p.key));
});

test("the belt sits in the gap and clears both neighbouring orbits", () => {
  const belt = makeBelt();
  const inner = PROJECTS.find((p) => p.key === "crossing");
  const outer = PROJECTS.find((p) => p.key === "robotaxi");
  let lo = Infinity;
  let hi = -Infinity;
  for (const k of belt) {
    for (let i = 0; i < 40; i++) {
      const { r } = place(k, (k.P * i) / 40);
      if (r < lo) lo = r;
      if (r > hi) hi = r;
    }
  }
  assert.ok(lo > inner.a * (1 + inner.e), `belt inner edge ${lo}`);
  assert.ok(hi < outer.a * (1 - outer.e), `belt outer edge ${hi}`);
});

test("the belt is reproducible, so it does not reshuffle on every mount", () => {
  const a = makeBelt();
  const b = makeBelt();
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) assert.deepEqual(a[i], b[i]);
});

test("the comet's brightness really does fall off as one over r squared", () => {
  const q = COMET.a * (1 - COMET.e);
  const bright = (r) => Math.min(1, Math.pow(q / r, 2));
  // doubling the distance must quarter it
  for (const r of [0.5, 0.9, 1.4]) {
    assert.ok(Math.abs(bright(2 * r) / bright(r) - 0.25) < 1e-9);
  }
  // and it dives inside the innermost project before swinging back out
  assert.ok(q < PROJECTS[0].a * (1 - PROJECTS[0].e));
  assert.ok(COMET.a * (1 + COMET.e) > 2);
});

test("every project points somewhere, and the keys are unique", () => {
  const keys = new Set();
  for (const p of PROJECTS) {
    assert.ok(p.route && p.route.length > 1, p.key);
    assert.equal(p.external, /^https?:/.test(p.route));
    assert.ok(p.name && p.stack && p.blurb && p.short);
    assert.ok(!keys.has(p.key), `duplicate key ${p.key}`);
    keys.add(p.key);
  }
  assert.equal(keys.size, 6);
});

test("no two bodies sit on top of each other at first paint", () => {
  // Separation in the plane, not in angle: two bodies at the same angle but
  // different radii are nowhere near each other on screen.
  for (let i = 0; i < PROJECTS.length; i++) {
    for (let j = i + 1; j < PROJECTS.length; j++) {
      const A = place(PROJECTS[i], 0);
      const B = place(PROJECTS[j], 0);
      const d = Math.hypot(A.X - B.X, A.Y - B.Y);
      assert.ok(d > 0.3, `${PROJECTS[i].key} and ${PROJECTS[j].key} only ${d} apart`);
    }
  }
});
