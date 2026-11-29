import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { icosphere } from "./icosphere.mjs";
import { sculpt } from "./shape.mjs";
import { STYLES, MATERIALS, seedFromId, styleFor, materialFor, rockFor } from "./styles.mjs";

const DATA = JSON.parse(readFileSync(new URL("../../mining-physics/data/asteroids.json", import.meta.url), "utf8"));
const ASTEROIDS = Array.isArray(DATA) ? DATA : DATA.asteroids ?? Object.values(DATA).find(Array.isArray);

test("only the three approved shapes ship", () => {
  assert.deepEqual(Object.keys(STYLES).sort(), ["battered", "primordial", "weathered"]);
  for (const [key, s] of Object.entries(STYLES)) {
    assert.ok(typeof s.label === "string" && s.label.length, `${key} has no label`);
    assert.ok(s.weight > 0, `${key} has no weight`);
    assert.ok(s.opts && typeof s.opts === "object", `${key} has no settings`);
  }
});

test("a designation always produces the same seed, and different ones differ", () => {
  assert.equal(seedFromId("99942"), seedFromId("99942"));
  assert.equal(seedFromId("2013 NX"), seedFromId("2013 NX"));
  assert.notEqual(seedFromId("99942"), seedFromId("99943"));
  const seeds = new Set(ASTEROIDS.map((a) => seedFromId(a.des)));
  // A hash that collides would give two real asteroids the same rock.
  assert.equal(seeds.size, ASTEROIDS.length, `${ASTEROIDS.length - seeds.size} designations collided`);
  for (const s of seeds) assert.ok(Number.isInteger(s) && s > 0, `seed ${s} is not a positive integer`);
});

test("an asteroid always gets the same shape", () => {
  for (const a of ASTEROIDS.slice(0, 20)) {
    assert.equal(styleFor(a.des), styleFor(a.des), `${a.des} drifted`);
    assert.ok(STYLES[styleFor(a.des)], `${a.des} got an unknown style`);
  }
});

test("shapes are spread roughly as weighted, and all three appear in the real set", () => {
  const seen = {};
  for (let i = 0; i < 6000; i++) {
    const k = styleFor("test-" + i);
    seen[k] = (seen[k] || 0) + 1;
  }
  const total = Object.values(seen).reduce((a, b) => a + b, 0);
  const wTotal = Object.values(STYLES).reduce((a, s) => a + s.weight, 0);
  for (const [key, s] of Object.entries(STYLES)) {
    const got = (seen[key] || 0) / total;
    const want = s.weight / wTotal;
    assert.ok(Math.abs(got - want) < 0.04, `${key} came out at ${got.toFixed(3)}, wanted ${want.toFixed(3)}`);
  }
  const real = new Set(ASTEROIDS.map((a) => styleFor(a.des)));
  assert.equal(real.size, 3, `the real 50 only use ${[...real].join(", ")}`);
});

test("metal is rare because metal is rare, not because of a dice roll", () => {
  // The brief was "make the metallic one really rare". Rather than roll for
  // it, it is tied to composition class, which the data already decides: one
  // M-type in fifty. Nothing random, and the rock is metallic exactly when
  // the asteroid is.
  assert.equal(materialFor("M").key, "metallic");
  for (const c of ["S", "C", "B"]) assert.notEqual(materialFor(c).key, "metallic");
  const metal = ASTEROIDS.filter((a) => materialFor(a.composition_class).key === "metallic");
  assert.equal(metal.length, 1, `expected one metallic target, got ${metal.length}`);
  assert.ok(metal[0].composition.iron > 0.5, "the metallic one should actually be mostly iron");
  // And it must be stable: the same asteroid is metallic on every visit.
  assert.equal(materialFor(metal[0].composition_class).key, materialFor(metal[0].composition_class).key);
});

test("every class the data contains has a material, and nothing throws on a new one", () => {
  for (const c of new Set(ASTEROIDS.map((a) => a.composition_class))) {
    const m = materialFor(c);
    assert.ok(MATERIALS[m.key], `class ${c} mapped to an unknown material`);
  }
  const fallback = materialFor("Q-type-we-have-never-seen");
  assert.ok(fallback && MATERIALS[fallback.key], "an unknown class should fall back, not throw");
  assert.equal(materialFor(undefined).key, fallback.key);
});

test("albedo brightens the rock but never blows it out", () => {
  const dark = materialFor("C", 0.03);
  const bright = materialFor("S", 0.35);
  assert.ok(bright.brightness > dark.brightness, "a brighter asteroid should render brighter");
  for (const a of [0, 0.01, 0.2, 0.9, 5, -1, NaN, undefined, null]) {
    const m = materialFor("S", a);
    assert.ok(m.brightness >= 0.5 && m.brightness <= 1.6, `albedo ${a} gave brightness ${m.brightness}`);
  }
});

test("rockFor hands back everything a renderer needs, from one asteroid", () => {
  const a = ASTEROIDS.find((x) => x.composition_class === "M");
  const rock = rockFor(a);
  assert.equal(rock.seed, seedFromId(a.des));
  assert.equal(rock.material.key, "metallic");
  assert.ok(STYLES[rock.style]);
  assert.ok(rock.opts.seed === rock.seed, "the settings must carry the seed");
  // And they must actually drive the sculptor without complaint.
  const ico = icosphere(3);
  const data = sculpt(ico.positions, ico.count, rock.opts);
  assert.ok(data.axes.every(Number.isFinite));
  for (let i = 0; i < ico.positions.length; i++) assert.ok(Number.isFinite(ico.positions[i]));
});

test("the same asteroid gives a byte-identical rock twice over", () => {
  const a = ASTEROIDS[7];
  const build = () => {
    const ico = icosphere(3);
    sculpt(ico.positions, ico.count, rockFor(a).opts);
    return Array.from(ico.positions);
  };
  assert.deepEqual(build(), build());
});
