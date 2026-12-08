// The thermal view's colour map and scale.
//
// The palette is tested because a colour map with a discontinuity in it draws
// a boundary that is not in the data, and a viewer reads a boundary as a
// finding. The scale is tested because the two published limits have to land
// on it in the right order and inside it.
import test from "node:test";
import assert from "node:assert/strict";
import { motorById } from "./catalog.mjs";
import {
  FIELD_LIMITS,
  ironbow,
  ironbowCss,
  ironbowGradient,
  readout,
  thermalScale,
} from "./thermography.mjs";

const PATHFINDER = motorById("2206.5");
const AMBIENT = 25;

test("the palette stays inside the channel range everywhere", () => {
  for (let i = 0; i <= 200; i++) {
    const { r, g, b } = ironbow(i / 200);
    for (const [name, v] of [["r", r], ["g", g], ["b", b]]) {
      assert.ok(v >= 0 && v <= 1, `${name} left 0..1 at t=${i / 200}: ${v}`);
    }
  }
});

test("the palette is continuous, so no colour step invents an edge", () => {
  // A jump between neighbouring samples would read on screen as a boundary
  // between two regions, which is a finding the model did not make.
  let worst = 0;
  let where = 0;
  let prev = ironbow(0);
  for (let i = 1; i <= 400; i++) {
    const t = i / 400;
    const cur = ironbow(t);
    const step =
      Math.abs(cur.r - prev.r) + Math.abs(cur.g - prev.g) + Math.abs(cur.b - prev.b);
    if (step > worst) {
      worst = step;
      where = t;
    }
    prev = cur;
  }
  assert.ok(worst < 0.05, `palette jumps by ${worst.toFixed(3)} near t=${where}`);
});

test("the palette rises in brightness, so hotter never looks cooler", () => {
  const lum = (t) => {
    const { r, g, b } = ironbow(t);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (let i = 1; i <= 200; i++) {
    const a = lum((i - 1) / 200);
    const b = lum(i / 200);
    assert.ok(b >= a - 1e-9, `brightness fell between t=${(i - 1) / 200} and t=${i / 200}`);
  }
});

test("out of range and nonsense input clamp instead of throwing", () => {
  assert.deepEqual(ironbow(-5), ironbow(0));
  assert.deepEqual(ironbow(5), ironbow(1));
  assert.deepEqual(ironbow(NaN), ironbow(0));
  assert.deepEqual(ironbow(Infinity), ironbow(1));
});

test("the ends are the ends of the ironbow", () => {
  assert.equal(ironbowCss(0), "rgb(0, 0, 10)");
  assert.equal(ironbowCss(1), "rgb(255, 255, 255)");
});

test("the gradient is built from the same function as the viewport", () => {
  const css = ironbowGradient(8);
  assert.ok(css.startsWith("linear-gradient(to top,"));
  // Every stop has to be a colour the palette actually produces, or the bar
  // beside the motor would be lying about what the motor's colour means.
  assert.ok(css.includes(ironbowCss(0)));
  assert.ok(css.includes(ironbowCss(1)));
  assert.ok(css.includes(ironbowCss(0.5)));
});

test("both published limits land on the scale, in the published order", () => {
  const s = thermalScale(PATHFINDER, AMBIENT);
  assert.equal(s.min_c, AMBIENT);
  assert.equal(s.magnet_c, PATHFINDER.magnet_max_c);
  assert.equal(s.winding_c, PATHFINDER.winding_max_c);
  // The magnets bind first on every Atlas frame, and the scale has to show it.
  assert.ok(s.binds_c === PATHFINDER.magnet_max_c);
  assert.ok(s.at(s.magnet_c) < s.at(s.winding_c), "the magnet mark must sit below the winding mark");
  assert.ok(s.max_c > s.winding_c, "the top of the scale must clear the higher limit");
});

test("the scale maps ambient to the floor and stays inside 0..1", () => {
  const s = thermalScale(PATHFINDER, AMBIENT);
  assert.equal(s.at(AMBIENT), 0);
  assert.equal(s.at(-200), 0);
  assert.equal(s.at(10000), 1);
  assert.ok(s.at(s.winding_c) < 1);
});

test("the readout reports one temperature, because the model holds one", () => {
  // This is the assertion that keeps the view honest. A lumped model has a
  // single node, so the moment max and min differ, something on screen was
  // invented rather than computed.
  const s = thermalScale(PATHFINDER, AMBIENT);
  for (const t of [25, 60, 110, 150, 180]) {
    const r = readout(t, s);
    assert.equal(r.max_c, t);
    assert.equal(r.min_c, t);
    assert.equal(r.centre_c, t);
    assert.equal(r.max_c, r.min_c, "a lumped model cannot report a spread");
    assert.ok(r.uniform);
  }
});

test("the readout knows when the binding limit is reached", () => {
  const s = thermalScale(PATHFINDER, AMBIENT);
  assert.equal(readout(PATHFINDER.magnet_max_c - 1, s).at_limit, false);
  assert.equal(readout(PATHFINDER.magnet_max_c, s).at_limit, true);
});

test("the caveat travels with the view and names the real ordering", () => {
  // Same rule as the rest of the project: no number, and no picture standing
  // in for one, travels without its assumptions.
  assert.ok(FIELD_LIMITS.uniform);
  assert.ok(FIELD_LIMITS.reason.length > 0);
  assert.ok(FIELD_LIMITS.real_note.length > 0);
  assert.ok(FIELD_LIMITS.surface_note.length > 0);
  assert.deepEqual(FIELD_LIMITS.real_order, ["windings", "stator", "magnets", "bell"]);
});

test("every part named in the real ordering is a part the motor has", () => {
  // Catches the ordering drifting away from the assemblies if one is renamed.
  const keys = new Set(["bell", "magnets", "backiron", "shaft", "bearings", "stator", "windings", "base", "leads"]);
  for (const k of FIELD_LIMITS.real_order) {
    assert.ok(keys.has(k), `${k} is not one of the motor's assemblies`);
  }
});

test("the gradient can be laid out in either direction from one function", () => {
  // The vertical bar beside the single motor and the horizontal bar under
  // the lineup have to be the same palette, or two views of one scale would
  // disagree.
  const up = ironbowGradient(8);
  const right = ironbowGradient(8, "to right");
  assert.ok(up.startsWith("linear-gradient(to top,"));
  assert.ok(right.startsWith("linear-gradient(to right,"));
  assert.equal(up.replace("to top", "DIR"), right.replace("to right", "DIR"));
});
