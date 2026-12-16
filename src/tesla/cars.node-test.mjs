// node --test src/tesla/cars.node-test.mjs
//
// Two kinds of check. The first group proves the surfacing maths does what it
// claims — a spline that reproduces a straight line, a skin whose faces point
// outwards. The second group proves each car is the car: published length,
// width and height, wheel arches that actually clear their tyres, bodywork
// that never pokes above the roofline. Those are the faults that are expensive
// to find by looking at a render, because a car that is 4 cm too tall still
// looks like a car.

import test from "node:test";
import assert from "node:assert/strict";
import {
  curve, resample, mirror, arc, loft, rings, archedRings, faces, pathLength, blend, capByHeight, join,
} from "./loft.mjs";
import { car, CAR_KEYS, HALF_N, RING_N, GLASS_N, GLASS_RING_N, summary, V, mirrorV } from "./cars.mjs";

const near = (a, b, tol, msg) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} expected ${b} ± ${tol}, got ${a}`);

// ── the curve ─────────────────────────────────────────────────────────────

test("a curve passes exactly through every handle it was given", () => {
  const handles = [[0, 1], [1.5, 2.25], [3, 0.5], [4, 0.9]];
  const f = curve(handles);
  for (const [x, y] of handles) near(f(x), y, 1e-9, `at x=${x}`);
});

test("a curve holds its end values outside its handles", () => {
  const f = curve([[1, 5], [2, 7]]);
  assert.equal(f(-10), 5);
  assert.equal(f(99), 7);
});

test("collinear handles give back the straight line, which is what the Cybertruck is made of", () => {
  // Its roofline is two straight runs meeting at the peak. If the spline
  // bows between the handles at all, the car loses the only thing about its
  // shape anybody recognises.
  const f = curve([[0, 1.04], [1, 1.299], [2, 1.5579], [2.7, 1.7392]]);
  for (let x = 0; x <= 2.7; x += 0.05) {
    near(f(x), 1.04 + (0.2589655 * x), 2e-3, `straight at x=${x.toFixed(2)}`);
  }
});

test("a curve does not sail past a peak handle", () => {
  // Catmull-Rom would overshoot here and make the roof taller than the number
  // written down, which is exactly how a car ends up the wrong height.
  const f = curve([[0, 0.6], [1, 1.2], [2, 1.44], [3, 1.42], [4, 0.8]]);
  let top = 0;
  for (let x = 0; x <= 4; x += 0.01) top = Math.max(top, f(x));
  near(top, 1.44, 1e-6, "peak");
});

test("a curve rejects handles that do not move forwards", () => {
  assert.throws(() => curve([[0, 1], [0, 2]]), /increase in x/);
  assert.throws(() => curve([[1, 1], [0, 2]]), /increase in x/);
});

// ── resampling and mirroring ──────────────────────────────────────────────

test("resampling keeps the ends and spaces the rest evenly along the length", () => {
  const pts = [[0, 0], [1, 0], [1, 3]];
  const out = resample(pts, 9);
  assert.equal(out.length, 9);
  assert.deepEqual(out[0], [0, 0]);
  near(out[8][0], 1, 1e-9);
  near(out[8][1], 3, 1e-9);
  const step = pathLength(pts) / 8;
  for (let i = 1; i < 9; i++) {
    near(Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]), step, 1e-9, `gap ${i}`);
  }
});

test("resampling a straight run leaves every point on the line", () => {
  // Which is why the Cybertruck can share the same section code: adding
  // points along a flat does not round it off.
  for (const [x, y] of resample([[0, 0], [2, 1]], 11)) near(y, x / 2, 1e-12);
});

test("mirroring closes a section without doubling the centreline", () => {
  const half = [[0, 0], [1, 0.5], [0.6, 0.9], [0, 1]];
  const full = mirror(half);
  assert.equal(full.length, 2 * half.length - 2);
  assert.deepEqual(full[0], [0, 0]);
  // exactly one point on each centreline
  assert.equal(full.filter((p) => p[0] === 0).length, 2);
  // and it is symmetric about z = 0
  const zs = full.map((p) => p[0]);
  near(zs.reduce((a, b) => a + b, 0), 0, 1e-12, "sum of z");
});

test("an arc stays open, because a canopy has no floor", () => {
  const half = [[1, 0], [0.8, 0.7], [0, 1]];
  const open = arc(half);
  assert.equal(open.length, 2 * half.length - 1);
  near(open[0][0], 1, 1e-12);
  near(open[open.length - 1][0], -1, 1e-12);
  assert.equal(open.filter((p) => p[0] === 0).length, 1, "one point on the centreline");
});

test("blending needs sections that correspond", () => {
  assert.throws(() => blend([[0, 0]], [[0, 0], [1, 1]], 0.5), /equal-length/);
  assert.deepEqual(blend([[0, 0]], [[2, 4]], 0.25), [[0.5, 1]]);
});

// ── the skin ──────────────────────────────────────────────────────────────

function outwardness(part, axisY) {
  // Fraction of faces whose normal points away from the shape's long axis.
  const fs = faces(part);
  let good = 0;
  for (const [cx, cy, cz, nx, ny, nz] of fs) {
    void cx;
    const vy = cy - axisY;
    if (nx * 0 + ny * vy + nz * cz > 0) good++;
  }
  return { good, total: fs.length };
}

test("a lofted skin faces outwards", () => {
  // A tapered tube, which is convex, so every face normal must point away
  // from the axis. Get the winding backwards and a car renders as its own
  // inside-out shell: lit from nowhere and dark on every panel.
  const station = (x) => {
    const r = 1 - 0.3 * x;
    const out = [];
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI * i) / 9;
      out.push([Math.sin(a) * r, 1 - Math.cos(a) * r]);
    }
    return out;
  };
  const { rings: rs, us } = rings({ from: 0, to: 2, stations: 12, station });
  const part = loft(rs, { us });
  const { good, total } = outwardness(part, 1);
  assert.ok(total > 200, `expected a real skin, got ${total} faces`);
  assert.equal(good, total, `${total - good} of ${total} faces point inwards`);
});

test("flipping the winding turns the skin inside out", () => {
  const station = () => [[0, 0], [1, 0.5], [0.7, 0.9], [0, 1]];
  const { rings: rs } = rings({ from: 0, to: 1, stations: 4, station });
  const { good, total } = outwardness(loft(rs, { flip: true }), 0.5);
  assert.equal(good, 0, "every face should now point inwards");
});

test("an open skin is a closed one minus the column that would floor it over", () => {
  const { rings: rs } = archedRings({
    from: 0, to: 1, stations: 5, station: () => [[1, 0], [0.8, 0.6], [0, 1]],
  });
  assert.equal(rs[0].length, 5, "mirrored to a full arc");
  const closed = loft(rs, { wrap: true });
  const open = loft(rs, { wrap: false });
  // one quad per gap between rings: two triangles, six indices
  assert.equal(closed.index.length - open.index.length, 6 * (5 - 1));
});

test("an end cap takes its texture from height, not from a fan", () => {
  // The fault: a fan gives its centre one coordinate and each rim vertex
  // another, so every triangle samples a line across the sheet and a band
  // painted on the flank smears across the bumper as a chevron. Mapped by
  // height, two vertices at the same height get the same v whichever side of
  // the car they are on, so a light bar across the nose stays a bar.
  const ring = [[0, 0, 0], [0, 0.5, 1], [0, 1, 0], [0, 0.5, -1]];
  const lid = capByHeight(ring, { u: 0.25 });
  const n = lid.position.length / 3;
  assert.equal(n, 4 * 4 + 1, "four concentric rings and the middle");
  for (let i = 0; i < n; i++) assert.equal(lid.uv[i * 2], 0.25, `vertex ${i} off its column`);
  // Every vertex at the same height gets the same v, wherever it sits on the
  // cap — that is the whole property, and what keeps a level band level.
  const byHeight = new Map();
  for (let i = 0; i < n; i++) {
    const y = lid.position[i * 3 + 1].toFixed(5);
    const v = lid.uv[i * 2 + 1];
    if (byHeight.has(y)) near(byHeight.get(y), v, 1e-9, `two vertices at y=${y}`);
    byHeight.set(y, v);
  }
  assert.ok(byHeight.size > 4, "heights should vary across the cap");

  // and it faces one way, not both
  const dirs = new Set(faces(lid).map(([, , , nx]) => Math.sign(Math.round(nx * 1e6))));
  assert.deepEqual([...dirs], [-1], "the whole cap should face −x");
  const flipped = new Set(faces(capByHeight(ring, { flip: true })).map(([, , , nx]) => Math.sign(Math.round(nx * 1e6))));
  assert.deepEqual([...flipped], [1], "flipping should turn the whole cap round");

  const both = join([lid, lid]);
  assert.equal(both.index.length, lid.index.length * 2);
  assert.equal(both.position.length / 3, n * 2);
  // the copy's indices were rebased, not left pointing at the first part
  assert.equal(Math.max(...both.index), n * 2 - 1);
});

// ── the cars ──────────────────────────────────────────────────────────────

const PUBLISHED = {
  model3: { length: 4.72, width: 1.88, height: 1.441, wheelbase: 2.875, mirrors: 2.089 },
  modelY: { length: 4.751, width: 1.94, height: 1.624, wheelbase: 2.89, mirrors: 2.129 },
  cybertruck: { length: 5.683, width: 2.199, height: 1.791, wheelbase: 3.638, mirrors: 2.413 },
};

const lerpN = (a, b, t) => a + (b - a) * t;

const sweep = (c, n = 400) =>
  Array.from({ length: n + 1 }, (_, i) => (c.length * i) / n);

for (const key of CAR_KEYS) {
  const c = car(key);
  const want = PUBLISHED[key];

  test(`${c.name} is as tall and as wide as the published car`, () => {
    let top = 0;
    let wide = 0;
    for (const x of sweep(c)) {
      top = Math.max(top, c.roof(x));
      wide = Math.max(wide, c.half(x) * 2);
    }
    near(top, want.height, 1.5e-3, "height");
    near(wide, want.width, 1.5e-3, "width across the body");
    near(c.length, want.length, 1e-9, "length");
    near(c.rearAxle - c.frontAxle, want.wheelbase, 1e-9, "wheelbase");
  });

  test(`${c.name} keeps its bodywork under its own roofline`, () => {
    for (const x of sweep(c)) {
      assert.ok(
        c.roof(x) >= c.belt(x) - 1e-9,
        `at x=${x.toFixed(3)} the body top ${c.belt(x).toFixed(4)} is above the roof ${c.roof(x).toFixed(4)}`,
      );
    }
  });

  test(`${c.name}'s greenhouse stands ON the body, not above it`, () => {
    // The fault this catches: a canopy based on belt(x) — the top of the body
    // on its CENTRELINE — floats clear of the shoulder it is supposed to meet,
    // because the shoulder has already dropped by the time it reaches the
    // narrower glass. From outside it reads as a bubble perched on the car,
    // and at the back you can see underneath it.
    const sec = (x) => c.bodyStation(x);
    for (let f = 0.05; f <= 0.95; f += 0.1) {
      const x = lerpN(c.glassFrom, c.glassTo, f);
      const [gz, gy] = c.glassStation(x)[0];
      // walk the body's upper surface for the height at the same half width
      const body = sec(x);
      let found = null;
      for (let i = body.length - 1; i > 0; i--) {
        const [z0, y0] = body[i - 1];
        const [z1, y1] = body[i];
        if ((z1 <= gz && z0 >= gz) || (z0 <= gz && z1 >= gz)) {
          const span = z0 - z1;
          found = span === 0 ? y1 : y0 + ((z0 - gz) / span) * (y1 - y0);
          break;
        }
      }
      assert.ok(found !== null, `no body surface at z=${gz.toFixed(3)} (x=${x.toFixed(2)})`);
      assert.ok(
        Math.abs(found - gy) < 0.004,
        `at x=${x.toFixed(2)} the glass sits at ${gy.toFixed(3)} and the body at ${found.toFixed(3)}`,
      );
    }
  });

  test(`${c.name} has a greenhouse only where there is room for one`, () => {
    // Glass between the windscreen base and the back of the cabin, and none
    // over the bonnet or the boot — which is the same as saying the roofline
    // and the beltline part company exactly there.
    const mid = (c.glassFrom + c.glassTo) / 2;
    assert.ok(c.roof(mid) - c.belt(mid) > 0.12, "no cabin height mid-car");
    near(c.roof(c.glassFrom) - c.belt(c.glassFrom), 0, 0.025, "glass starts flush");
    near(c.roof(c.glassTo) - c.belt(c.glassTo), 0, 0.025, "glass ends flush");
    // and the shoulder is always below the centreline it drops away from
    for (const x of [c.glassFrom, mid, c.glassTo]) {
      assert.ok(c.shoulder(x) < c.belt(x) + 1e-9, `shoulder above the beltline at x=${x}`);
    }
    for (const x of [0.2, c.glassFrom * 0.6]) {
      // 0.1 mm, not 0: the Cybertruck's bonnet handles are written to four
      // decimals so they sit on its roof plane to within a micron, not onto it.
      near(c.roof(x) - c.belt(x), 0, 1e-4, `bonnet is bodywork at x=${x}`);
    }
  });

  test(`${c.name}'s wheel arches clear its tyres`, () => {
    // The arch is cut by raising the lower edge of the body over each axle.
    // If it is not raised far enough the bodywork passes through the tyre;
    // too far and the car looks like it is on stilts.
    const top = c.wheelR * 2;
    for (const axle of [c.frontAxle, c.rearAxle]) {
      const gap = c.sill(axle) - top;
      assert.ok(gap > 0.02, `arch at x=${axle} clears the tyre by only ${(gap * 1000).toFixed(0)} mm`);
      assert.ok(gap < 0.09, `arch at x=${axle} stands ${(gap * 1000).toFixed(0)} mm off the tyre`);
    }
    // and between the axles the body comes back down to a rocker
    const mid = (c.frontAxle + c.rearAxle) / 2;
    assert.ok(c.sill(mid) < c.wheelR, `rocker at x=${mid} sits at ${c.sill(mid)}, no arch cut`);
  });

  test(`${c.name}'s arches are as WIDE as its wheels, not just as tall`, () => {
    // The fault this catches: an arch tall enough at the axle but back down at
    // rocker height a hand's breadth either side of it, so the bodywork passes
    // straight through the top half of the tyre and the car looks like it is
    // sinking into the road. Walking the whole tread is the only way to see
    // it — the clearance AT the axle was fine the whole time it was wrong.
    for (const axle of [c.frontAxle, c.rearAxle]) {
      for (let f = -0.95; f <= 0.95; f += 0.05) {
        const dx = f * c.wheelR;
        const tyre = c.wheelR + Math.sqrt(Math.max(0, c.wheelR ** 2 - dx ** 2));
        const body = c.sill(axle + dx);
        assert.ok(
          body > tyre + 0.01,
          `at ${(dx * 100).toFixed(0)} cm from the axle the body is at ${body.toFixed(3)} `
          + `and the tyre at ${tyre.toFixed(3)}`,
        );
      }
    }
  });

  test(`${c.name} keeps both tyres inside the body, under an arch flare`, () => {
    // The car is widest at its arches, as a real one is, and the tread has to
    // sit inside them. Published width is across the folded mirrors, so taking
    // it for the body is what put the tyres outside the car first time round.
    const outer = c.track / 2 + c.tyreW / 2;
    for (const axle of [c.frontAxle, c.rearAxle]) {
      const lip = c.half(axle) - outer;
      assert.ok(lip > 0.008, `tyre reaches z=${outer.toFixed(3)}, arch only ${c.half(axle).toFixed(3)}`);
      assert.ok(lip < 0.06, `arch stands ${(lip * 1000).toFixed(0)} mm proud of the tyre`);
      near(c.half(axle), want.width / 2, 1e-3, "the arch should be the widest point");
    }
  });

  test(`${c.name} measures its published width across the mirrors`, () => {
    near(c.mirror.out * 2, want.mirrors, 2e-3, "across extended mirrors");
    assert.ok(c.mirror.out > c.width / 2, "mirror should stand outboard of the body");
  });

  test(`${c.name}'s sections correspond station to station`, () => {
    for (const x of [0.05, 0.4, c.frontAxle, 1.6, c.length / 2, c.rearAxle, c.length - 0.05]) {
      const sec = c.bodyStation(x);
      assert.equal(sec.length, HALF_N, `half section at x=${x}`);
      assert.equal(mirror(sec).length, RING_N, `ring at x=${x}`);
      near(sec[0][0], 0, 1e-12, `bottom on the centreline at x=${x}`);
      near(sec[HALF_N - 1][0], 0, 1e-12, `top on the centreline at x=${x}`);
      // index 15 is the widest point, at every station, which is what lets a
      // shut line drawn in the texture stay on the door
      near(sec[15][0], c.half(x), 1e-9, `widest point at x=${x}`);
      for (const [z] of sec) assert.ok(z <= c.half(x) + 1e-9, `section wider than the plan at x=${x}`);
      near(sec[HALF_N - 1][1], c.belt(x), 1e-9, `top at the beltline at x=${x}`);
      near(sec[0][1], c.sill(x), 1e-9, `bottom at the lower edge at x=${x}`);
    }
  });

  test(`${c.name}'s section climbs as it goes round`, () => {
    // Monotone height from the floor to the top centreline. A section that
    // doubles back folds the skin over itself and the shading breaks.
    for (const x of [0.3, 1.1, c.length / 2, c.length - 0.3]) {
      const sec = c.bodyStation(x);
      for (let i = 1; i < sec.length; i++) {
        assert.ok(sec[i][1] >= sec[i - 1][1] - 1e-9, `section doubles back at x=${x}, point ${i}`);
      }
    }
  });

  test(`${c.name}'s greenhouse sits on the shoulder and reaches the roof`, () => {
    const mid = (c.glassFrom + c.glassTo) / 2;
    const sec = c.glassStation(mid);
    assert.equal(sec.length, GLASS_N);
    assert.equal(arc(sec).length, GLASS_RING_N);
    near(sec[0][1], c.shoulder(mid), 1e-9, "starts on the shoulder");
    assert.ok(c.belt(mid) - sec[0][1] > 0.02, "the shoulder should have dropped from the centreline");
    near(sec[0][0], c.glassHalf(mid), 1e-9, "starts at full glass width");
    near(sec[GLASS_N - 1][1], c.roof(mid), 1e-9, "reaches the roofline");
    near(sec[GLASS_N - 1][0], 0, 1e-12, "closes on the centreline");
    // the glass is narrower than the body it sits on: that is the tumblehome
    assert.ok(c.glassHalf(mid) < c.half(mid) - 0.02, "greenhouse is not tucked in");
    // and the roof is narrower still
    const rail = Math.max(...sec.map(([z]) => z).slice(-5));
    assert.ok(rail < c.glassHalf(mid) * 0.9, "no tumblehome up to the roof rail");
  });

  test(`${c.name} builds a skin that faces outwards`, () => {
    const body = loft(rings({
      from: 0, to: c.length, stations: c.stations, station: c.bodyStation,
    }).rings);
    const fs = faces(body);
    assert.ok(fs.length > 2000, `${c.name} body has only ${fs.length} faces`);
    // The body is not convex — the arch cuts and the tail taper both break it
    // — so this is the weaker claim that the skin is the right way round, not
    // that every single face is. The exact claim is tested on a tube above.
    let good = 0;
    for (const [, cy, cz, , ny, nz] of fs) {
      if (ny * (cy - c.height / 2) + nz * cz > 0) good++;
    }
    assert.ok(good / fs.length > 0.9, `only ${((good / fs.length) * 100).toFixed(1)}% of faces face out`);
  });
}

test("the Cybertruck's silhouette really is two straight lines", () => {
  // Not a restatement of the handles, and not of their slopes either: each
  // ramp's slope is taken from its OWN endpoints, so this measures how far
  // the finished curve bows away from the chord between them. Writing the
  // slope in by hand makes the test a copy of the data, and it then has to
  // be edited every time the truck is adjusted — which tells you nothing.
  const c = car("cybertruck");
  const PEAK = 2.9;
  const bow = (x0, x1) => {
    const y0 = c.roof(x0);
    const want = (x) => y0 + ((c.roof(x1) - y0) * (x - x0)) / (x1 - x0);
    let worst = 0;
    for (let i = 0; i <= 400; i++) {
      const x = x0 + ((x1 - x0) * i) / 400;
      worst = Math.max(worst, Math.abs(c.roof(x) - want(x)));
    }
    return worst;
  };
  // 1 cm over a 3 m run. Anything the eye would read as a curve is far more.
  assert.ok(bow(0, PEAK) < 0.01, `front ramp bows ${(bow(0, PEAK) * 1000).toFixed(1)} mm`);
  assert.ok(bow(PEAK, c.length) < 0.01, `rear ramp bows ${(bow(PEAK, c.length) * 1000).toFixed(1)} mm`);

  const peak = Array.from({ length: 569 }, (_, i) => i / 100)
    .reduce((best, x) => (c.roof(x) > c.roof(best) ? x : best), 0);
  near(peak, PEAK, 0.06, "peak position");

  // A truck, not a fastback. The tailgate caps the bed at roughly the height
  // of the bonnet; letting the rear ramp run on down to a boot lid is what
  // turned this into a saloon with a bed cut into it, and it looked it.
  assert.ok(c.roof(c.length) > 1.25, `tailgate too low at ${c.roof(c.length).toFixed(3)} m`);
  assert.ok(c.roof(c.length) > c.roof(0) * 0.95, "the tail should sit about as high as the prow");
  // The flanks are slabs: full width from behind the prow to the tailgate.
  for (const x of [0.6, 1.8, 3.0, 4.2, 4.9]) {
    near(c.half(x), c.width / 2, 2e-3, `flank at ${x} is not flat`);
  }
});

test("a Model Y is the taller car and a Model 3 the lower one", () => {
  const m3 = car("model3");
  const my = car("modelY");
  assert.ok(my.height > m3.height + 0.15, "Model Y should be clearly taller");
  assert.ok(my.sill(my.length / 2) > m3.sill(m3.length / 2) + 0.03, "Model Y should ride higher");
  assert.ok(my.wheelR > m3.wheelR, "Model Y runs a bigger wheel");
  // The Model Y's roof peak sits further back than the Model 3's, which is
  // the difference between a fastback and a hatch.
  const peakOf = (c) => Array.from({ length: 200 }, (_, i) => (c.length * i) / 199)
    .reduce((best, x) => (c.roof(x) > c.roof(best) ? x : best), 0);
  assert.ok(peakOf(my) / my.length > peakOf(m3) / m3.length + 0.02, "same roof shape on both cars");
});

test("the texture landmarks are in order and mirror to the far side", () => {
  const order = [V.under, V.sill, V.flank, V.wide, V.shoulder, V.crown, V.top];
  for (let i = 1; i < order.length; i++) {
    assert.ok(order[i] > order[i - 1], `landmark ${i} is out of order`);
  }
  assert.ok(V.top <= 0.5 + 1e-9, "the right half of the car must stay in the lower half of v");
  near(mirrorV(V.wide), 1 - V.wide, 1e-12);
  assert.ok(mirrorV(V.flank) > 0.5, "the far flank should be in the upper half of v");
});

test("each car reports itself for the picker", () => {
  assert.deepEqual(CAR_KEYS, ["model3", "modelY", "cybertruck"]);
  const names = CAR_KEYS.map((k) => summary(k).name);
  assert.deepEqual(names, ["Model 3", "Model Y", "Cybertruck"]);
  assert.equal(summary("model3").wheel, '18"');
  assert.equal(summary("modelY").wheel, '19"');
  assert.equal(summary("cybertruck").wheel, '20"');
  assert.throws(() => car("roadster"), /unknown car/);
});
