// The anatomy layer: the dimensions the 3D model and the part cards share.
//
// Two things are worth testing here and they are both about honesty rather
// than about triangles. First, that a derived number is derived from the
// published ones and adds back up to them — if the wall, back iron, magnet
// and air gap do not sum to the gap between the published diameters, the
// drawing is quietly inventing space. Second, that nothing claims to be
// published when it is not: the bearing table is keyed on a standard, and a
// frame whose designation is missing has to say so rather than return a
// neighbour's dimensions.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { bearingSpec, geometryOf, partSpecs } from "./anatomy.mjs";
import { MOTORS, motorById } from "./catalog.mjs";

const near = (a, b, eps, what) =>
  assert.ok(Math.abs(a - b) < eps, `${what}: ${a} vs ${b} (tol ${eps})`);

test("a bearing designation resolves to its standard dimensions", () => {
  const b = bearingSpec(motorById("2206.5"));
  assert.equal(b.count, 2);
  assert.equal(b.designation, "85-2Z");
  assert.equal(b.published, true);
  assert.deepEqual([b.bore, b.od, b.width], [5, 8, 2.5]);
});

test("the count is stripped from the designation, not repeated into it", () => {
  for (const motor of MOTORS) {
    const b = bearingSpec(motor);
    assert.ok(
      !/^\d+\s*x/i.test(b.designation),
      `${motor.id}: designation still carries its count: ${b.designation}`,
    );
  }
});

test("every catalogued frame has a bearing we can name from the standard", () => {
  for (const motor of MOTORS) {
    assert.equal(
      bearingSpec(motor).published,
      true,
      `${motor.id} falls back to a guess; add ${motor.bearings} to the table`,
    );
  }
});

test("an unknown designation is flagged rather than guessed at silently", () => {
  const b = bearingSpec({ bearings: "2x 9999-2Z", shaft_diameter_mm: 4 });
  assert.equal(b.published, false);
  assert.equal(b.bore, 4, "falls back to the shaft, which is all we know");
});

test("the derived radial split adds back up to the published diameters", () => {
  for (const motor of MOTORS) {
    const g = geometryOf(motor);
    near(
      g.wall + g.ironT + g.magT + g.gap,
      g.clearance,
      1e-9,
      `${motor.id} wall + iron + magnet + gap`,
    );
    near(
      g.clearance,
      motor.diameter_mm / 2 - motor.stator_diameter_mm / 2,
      1e-9,
      `${motor.id} clearance is the published gap`,
    );
    assert.ok(g.gap > 0, `${motor.id} air gap collapsed to ${g.gap} mm`);
    assert.ok(g.magIn > motor.stator_diameter_mm / 2, `${motor.id} magnets hit the teeth`);
  }
});

test("the bore clears the bearing it has to hold", () => {
  for (const motor of MOTORS) {
    const g = geometryOf(motor);
    assert.ok(
      g.boreR > g.bearing.od / 2,
      `${motor.id}: a ${g.bearing.od} mm bearing does not fit a ${g.boreR * 2} mm bore`,
    );
    assert.ok(g.yokeR > g.boreR, `${motor.id}: yoke inside its own bore`);
    assert.ok(g.shoeR < g.statorR, `${motor.id}: tooth shoe outside the tooth`);
  }
});

test("the exposed shaft is exactly the length Atlas publishes", () => {
  for (const motor of MOTORS) {
    const g = geometryOf(motor);
    const card = partSpecs(motor).find((p) => p.key === "shaft");
    if (motor.shaft_length_mm == null) {
      // The 4112 has no published shaft length. The drawn one is a
      // proportion of the body, and the card has to say so rather than
      // print a number it got from nowhere.
      assert.match(card.line, /length not published/, motor.id);
      assert.doesNotMatch(card.line, /null/, motor.id);
      assert.match(card.source, /length derived/, motor.id);
      continue;
    }
    near(
      g.shaftTop - motor.height_mm,
      motor.shaft_length_mm,
      1e-9,
      `${motor.id} exposed shaft`,
    );
    assert.match(card.source, /length published/, motor.id);
  }
});

test("every frame gets all nine assemblies, each with text and a provenance", () => {
  for (const motor of MOTORS) {
    const specs = partSpecs(motor);
    assert.equal(specs.length, 9, `${motor.id}`);
    assert.equal(new Set(specs.map((p) => p.key)).size, 9, `${motor.id} duplicate keys`);
    for (const p of specs) {
      for (const field of ["label", "line", "body", "source"]) {
        assert.ok(p[field] && p[field].length > 2, `${motor.id}/${p.key} empty ${field}`);
      }
    }
  }
});

test("a part card quotes the same numbers the geometry was built from", () => {
  const motor = motorById("2206.5");
  const g = geometryOf(motor);
  const card = (key) => partSpecs(motor).find((p) => p.key === key).line;
  assert.match(card("stator"), new RegExp(`${motor.stator_diameter_mm}`));
  assert.match(card("stator"), new RegExp(`${g.gap.toFixed(2)} mm gap`));
  assert.match(card("magnets"), new RegExp(`${motor.poles} × ${motor.magnet_grade}`));
  assert.match(card("magnets"), new RegExp(`${g.magT.toFixed(2)} mm`));
  assert.match(card("bell"), new RegExp(`${g.wall.toFixed(2)} mm wall`));
});

test("nothing claims to be published when it was derived", () => {
  const motor = motorById("2206.5");
  const source = (key) => partSpecs(motor).find((p) => p.key === key).source;
  // The two parts with no published dimension at all have to say so.
  for (const key of ["backiron", "leads"]) {
    assert.match(source(key), /not published/, key);
  }
  // And the ones built from a published table must not be labelled derived.
  assert.equal(source("base"), "published");
  for (const key of ["bell", "magnets", "stator", "windings"]) {
    assert.match(source(key), /published/, key);
    assert.match(source(key), /derived/, `${key} hides the part it made up`);
  }
});

test("the 4112's disputed shaft dimension is carried onto its card", () => {
  const motor = motorById("4112");
  const shaft = partSpecs(motor).find((p) => p.key === "shaft");
  assert.match(shaft.body, /3\.95 mm/);
  assert.match(shaft.source, /disagreement/);
});

// The write-up quotes a test count in two places and it has drifted once
// already. Counting is cheap; being caught out by a reader who ran the
// suite is not.
const HERE = path.dirname(fileURLToPath(import.meta.url));

test("the test count quoted in the write-up is the count that actually runs", () => {
  const actual = readdirSync(HERE)
    .filter((f) => f.endsWith(".node-test.mjs"))
    .reduce(
      (n, f) => n + (readFileSync(path.join(HERE, f), "utf8").match(/^test\(/gm) ?? []).length,
      0,
    );

  const page = readFileSync(path.join(HERE, "..", "AtlasBench.jsx"), "utf8");
  const quoted = Number(/const TEST_COUNT = (\d+);/.exec(page)[1]);
  assert.equal(quoted, actual, `AtlasBench.jsx says ${quoted}, the suite runs ${actual}`);

  const readme = readFileSync(path.join(HERE, "README.md"), "utf8");
  const inReadme = Number(/npm run test:atlas\s+# (\d+) tests/.exec(readme)[1]);
  assert.equal(inReadme, actual, `README says ${inReadme}, the suite runs ${actual}`);
});
