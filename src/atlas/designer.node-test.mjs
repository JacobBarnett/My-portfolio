import test from "node:test";
import assert from "node:assert/strict";
import { variant } from "./catalog.mjs";
import { KGF_N } from "./prop.mjs";
import { solve } from "./bench.mjs";
import { PROPS, propByLabel, propsFor, measuredProps } from "./shelf.mjs";
import { design, evaluate, throttleForThrust } from "./designer.mjs";

const near = (got, want, tol, what) =>
  assert.ok(Math.abs(got - want) <= tol, `${what}: expected ${want} +/- ${tol}, got ${got}`);

const PATHFINDER = variant("2206.5", 1550);
const FIVE = propByLabel("5x4.5");

const REQUIREMENT = {
  thrust_per_motor_g: 300,
  cells: 4,
  ambient_c: 25,
  hA: 0.25,
};

/* ─────────────────────────────── the shelf ─────────────────────────────── */

test("every propeller on the shelf declares where its coefficient came from", () => {
  for (const p of PROPS) {
    assert.ok(["measured", "estimated"].includes(p.provenance), `${p.label} provenance`);
    assert.ok(p.source && p.source.length > 10, `${p.label} says more than a word about it`);
    assert.ok(p.ct > 0.05 && p.ct < 0.25, `${p.label} Ct is in a sane band`);
    assert.ok(p.cq > 0 && p.cq < p.ct, `${p.label} torque coefficient is smaller than thrust`);
  }
});

test("exactly one propeller stands on a real measurement", () => {
  const measured = measuredProps();
  assert.equal(measured.length, 1, "only Atlas's own run gives a measured coefficient");
  assert.equal(measured[0].label, "10x5x3");
  near(measured[0].ct, 0.17245, 1e-4, "the Ct their published run implies");
});

test("propsFor keeps a 15-inch propeller away from a 22 mm motor", () => {
  const small = propsFor("2206.5").map((p) => p.diameter_in);
  assert.ok(Math.max(...small) <= 7, "nothing oversized offered to the 2206.5");
  assert.ok(propsFor("4112").some((p) => p.diameter_in >= 12), "the 4112 gets the big ones");
  assert.ok(propsFor("unknown").length === PROPS.length, "an unknown frame gets everything");
});

/* ───────────────────────── inverting for throttle ───────────────────────── */

test("throttleForThrust finds the throttle that produces a wanted thrust", () => {
  for (const grams of [50, 150, 300]) {
    const thrust_n = (grams / 1000) * KGF_N;
    const throttle = throttleForThrust({ motor: PATHFINDER, prop: FIVE, cells: 4, thrust_n });
    assert.ok(throttle > 0 && throttle <= 1, `${grams} g is reachable at ${throttle}`);
    // Check by solving forward at the throttle it returned.
    const r = solve({ motor: PATHFINDER, prop: FIVE, volts: throttle * 14.8 });
    near(r.thrust_n, thrust_n, 1e-3, `${grams} g round trip`);
  }
});

test("an unreachable thrust returns null rather than a throttle above one", () => {
  const absurd = (5000 / 1000) * KGF_N;
  assert.equal(
    throttleForThrust({ motor: PATHFINDER, prop: FIVE, cells: 4, thrust_n: absurd }),
    null,
    "5 kg from a 48 g motor is not a design, it is a wish",
  );
});

test("wanting more thrust needs more throttle", () => {
  let last = 0;
  for (const grams of [50, 100, 200, 400]) {
    const t = throttleForThrust({
      motor: PATHFINDER, prop: FIVE, cells: 4, thrust_n: (grams / 1000) * KGF_N,
    });
    assert.ok(t > last, `${grams} g needs more throttle than the step below`);
    last = t;
  }
});

/* ──────────────────────────── evaluating one ───────────────────────────── */

test("a workable pairing is marked feasible and carries its numbers", () => {
  const c = evaluate({ motor: PATHFINDER, prop: FIVE, requirement: REQUIREMENT });
  assert.equal(c.feasible, true, "300 g on 4S is comfortably inside this motor");
  assert.equal(c.verdict, "ok");
  assert.ok(c.throttle > 0 && c.throttle < 1, "and not at full throttle");
  assert.ok(c.current_a > 0 && c.specific_thrust_g_per_w > 0, "metrics present");
  near(c.thrust_g, REQUIREMENT.thrust_per_motor_g, 0.5, "hits the requirement");
  assert.equal(c.limits.length, 0, "nothing binding");
});

test("a target the motor cannot reach is reported, not approximated", () => {
  const c = evaluate({
    motor: PATHFINDER, prop: FIVE,
    requirement: { ...REQUIREMENT, thrust_per_motor_g: 5000 },
  });
  assert.equal(c.feasible, false);
  assert.equal(c.verdict, "unreachable");
  assert.equal(c.throttle, null, "no throttle is invented for an impossible ask");
});

test("drawing more than the published peak current is a hard fail", () => {
  // An eight-inch propeller on a 48 g motor at 6S: it reaches the thrust,
  // and it does so by pulling roughly twice the rated current.
  const c = evaluate({
    motor: PATHFINDER,
    prop: propByLabel("8x4.5"),
    requirement: { ...REQUIREMENT, cells: 6, thrust_per_motor_g: 2000 },
  });
  assert.notEqual(c.verdict, "unreachable", "this pairing can reach 2 kg");
  assert.ok(c.current_a > PATHFINDER.peak_a, `draws ${c.current_a.toFixed(1)} A against a 23 A rating`);
  assert.equal(c.over_current, true);
  assert.equal(c.feasible, false, "over the rating is never feasible");
  assert.ok(c.limits.includes("current"), "and names current as the reason");
});

test("heat binds before current, which is the whole point of the thermal model", () => {
  // The finding this project exists to surface. Asking a 2206.5 for 900 g on
  // a 7-inch propeller draws 18.3 A — comfortably inside the published 23 A
  // peak — and makes 55 W of heat in a 48 g motor, which the magnets cannot
  // survive. A tool that validated only against the current rating would
  // pass this design, and the rotor would come back quietly demagnetised.
  const c = evaluate({
    motor: PATHFINDER,
    prop: propByLabel("7x4"),
    requirement: { ...REQUIREMENT, thrust_per_motor_g: 900 },
  });
  assert.notEqual(c.verdict, "unreachable", "900 g is reachable");
  assert.equal(c.over_current, false, "and legal on current");
  assert.ok(c.current_a < PATHFINDER.peak_a, `${c.current_a.toFixed(1)} A is inside the rating`);
  assert.equal(c.feasible, false, "but still not a design you should build");
  assert.deepEqual(c.limits, ["thermal"], "thermal alone is what stops it");
  assert.equal(c.thermal.sustainable, false);
  assert.equal(c.thermal.binds, "magnet");
});

test("a design that cannot hold its heat is flagged even when the current is legal", () => {
  // The quiet failure mode: inside the current rating, outside the thermal
  // budget. This is the case a tool that only checks amps would pass.
  const hot = evaluate({
    motor: PATHFINDER, prop: FIVE,
    requirement: { ...REQUIREMENT, thrust_per_motor_g: 430, hA: 0.02 },
  });
  assert.ok(hot.thermal, "a thermal budget is always computed");
  if (hot.verdict !== "unreachable" && hot.over_current === false) {
    assert.equal(hot.feasible, false, "not sustainable is not feasible");
    assert.ok(hot.limits.includes("thermal"), "and thermal is named");
  }
});

test("the binding thermal limit is always the magnet", () => {
  const c = evaluate({ motor: PATHFINDER, prop: FIVE, requirement: REQUIREMENT });
  assert.equal(c.thermal.binds, "magnet");
  assert.equal(c.thermal.limit_c, 150);
  // Ambient eats headroom directly, so a hot day must shorten the budget.
  const hotDay = evaluate({
    motor: PATHFINDER, prop: FIVE, requirement: { ...REQUIREMENT, ambient_c: 45 },
  });
  assert.ok(
    hotDay.thermal.headroom_c < c.thermal.headroom_c,
    "less room to play with when it is warmer",
  );
});

test("every candidate carries the assumptions behind it", () => {
  const c = evaluate({ motor: PATHFINDER, prop: FIVE, requirement: REQUIREMENT });
  assert.ok(Array.isArray(c.assumes) && c.assumes.length > 0, "assumptions travel with it");
  assert.ok(
    c.assumes.some((a) => /estimated|provenance|coefficient/i.test(a)),
    "an estimated propeller coefficient is declared",
  );
  assert.equal(c.prop_provenance, "estimated", "and the provenance is on the candidate");
});

/* ──────────────────────────── the design search ─────────────────────────── */

test("design returns ranked candidates, feasible ones first", () => {
  const out = design(REQUIREMENT);
  assert.ok(out.candidates.length > 3, "a real search space");
  const firstInfeasible = out.candidates.findIndex((c) => !c.feasible);
  if (firstInfeasible > -1) {
    for (let i = firstInfeasible; i < out.candidates.length; i++) {
      assert.equal(out.candidates[i].feasible, false, "no feasible design hides below a failing one");
    }
  }
});

test("feasible candidates are ranked by endurance, best first", () => {
  const feasible = design(REQUIREMENT).candidates.filter((c) => c.feasible);
  assert.ok(feasible.length > 1, "more than one way to do it");
  for (let i = 1; i < feasible.length; i++) {
    assert.ok(
      feasible[i].specific_thrust_g_per_w <= feasible[i - 1].specific_thrust_g_per_w + 1e-9,
      "grams per watt never increases down the list",
    );
  }
});

test("the recommendation is the top feasible candidate, or nothing", () => {
  const out = design(REQUIREMENT);
  assert.equal(out.recommended, out.candidates.find((c) => c.feasible) ?? null);
  assert.ok(out.recommended, "300 g per motor on 4S is achievable");

  const impossible = design({ ...REQUIREMENT, thrust_per_motor_g: 9000 });
  assert.equal(impossible.recommended, null, "and nothing is recommended when nothing works");
  assert.ok(impossible.candidates.length > 0, "the failures are still shown, with reasons");
});

test("a motor with no published constants is never recommended", () => {
  // Atlas lists Kv options it publishes no constants for. Those must not
  // appear in a search at all, because the only way to include them would be
  // to borrow a neighbour's numbers and call it a design.
  for (const c of design(REQUIREMENT).candidates) {
    assert.ok(c.rm_ohm > 0, `${c.motor} @ ${c.kv} was modelled from real constants`);
  }
  const kvs = new Set(design(REQUIREMENT).candidates.map((c) => `${c.motor}@${c.kv}`));
  assert.ok(!kvs.has("2206.5@1700"), "an unpublished variant is absent");
  assert.ok(!kvs.has("3115@1100"), "including the one Atlas tested");
});

test("the search is deterministic", () => {
  // A design tool that returns a different answer to the same question is not
  // a design tool. No randomness, no clock, no map iteration order.
  const a = JSON.stringify(design(REQUIREMENT));
  const b = JSON.stringify(design(REQUIREMENT));
  assert.equal(a, b, "same requirement, same answer");
});

test("a heavier requirement pushes the recommendation to a bigger motor", () => {
  const light = design({ ...REQUIREMENT, thrust_per_motor_g: 200 });
  const heavy = design({ ...REQUIREMENT, thrust_per_motor_g: 1500, cells: 6 });
  assert.ok(light.recommended, "the light case is solvable");
  if (heavy.recommended) {
    assert.notEqual(heavy.recommended.motor, "2206.5", "1.5 kg is not a 48 g motor's job");
  }
});

test("the result states the requirement it answered", () => {
  const out = design(REQUIREMENT);
  assert.deepEqual(out.requirement, REQUIREMENT, "echoed back so a result is self-describing");
  assert.ok(out.assumes.length > 0, "and the search states its own assumptions");
});

test("the search names the smallest motor that works, not just the most efficient", () => {
  // Ranking by grams per watt alone always favours the biggest disc, because
  // momentum theory says a bigger disc is always cheaper per gram of thrust.
  // That is true and, on its own, useless advice: it recommends a 180 g motor
  // on a 15-inch propeller to lift 300 g. The smallest motor that clears every
  // limit is a different answer to a different question, and an aircraft
  // designer needs both to make the trade.
  const out = design(REQUIREMENT);
  const feasible = out.candidates.filter((c) => c.feasible);
  assert.ok(feasible.length > 1, "more than one way to do it");

  assert.ok(out.lightest, "a lightest feasible design exists");
  assert.equal(out.lightest.feasible, true, "and it is actually feasible");
  assert.equal(
    out.lightest.mass_g,
    Math.min(...feasible.map((c) => c.mass_g)),
    "it is the least massive of the feasible designs",
  );
  assert.ok(
    out.lightest.mass_g <= out.recommended.mass_g,
    "never heavier than the efficiency pick",
  );
});

test("every candidate carries the motor mass it was modelled with", () => {
  for (const c of design(REQUIREMENT).candidates) {
    assert.ok(c.mass_g > 0, `${c.motor} carries its published mass`);
  }
});

test("nothing is nominated when nothing is feasible", () => {
  const out = design({ ...REQUIREMENT, thrust_per_motor_g: 9000 });
  assert.equal(out.recommended, null);
  assert.equal(out.lightest, null, "no lightest among none");
});

test("a cell count outside the motor's rated range is a limit, not a detail", () => {
  // Atlas rates the 2206.5 at 2S-6S and the 4112 at 4S-8S. Modelling a 2206.5
  // on 8S is not a conservative approximation of anything: it is 29.6 V into a
  // motor the manufacturer did not rate for it, and a design tool that returns
  // a tidy thrust figure for it is lying by omission.
  const over = evaluate({
    motor: PATHFINDER,
    prop: FIVE,
    requirement: { ...REQUIREMENT, cells: 8, thrust_per_motor_g: 200 },
  });
  assert.equal(over.feasible, false, "outside the rated range is never feasible");
  assert.ok(over.limits.includes("voltage"), "and voltage is named as the reason");
  assert.deepEqual(over.rated_cells, [2, 6], "the published range travels with the candidate");

  const under = evaluate({
    motor: variant("4112", 450),
    prop: propByLabel("12x6"),
    requirement: { ...REQUIREMENT, cells: 2, thrust_per_motor_g: 200 },
  });
  assert.ok(under.limits.includes("voltage"), "below the rated range counts too");
});

test("a cell count inside the rated range raises no voltage limit", () => {
  for (const cells of [2, 3, 4, 6]) {
    const c = evaluate({ motor: PATHFINDER, prop: FIVE, requirement: { ...REQUIREMENT, cells } });
    assert.ok(!c.limits.includes("voltage"), `${cells}S is inside the 2S-6S rating`);
  }
});

test("the search never recommends a motor outside its rated voltage", () => {
  for (const cells of [2, 8]) {
    const out = design({ ...REQUIREMENT, cells, thrust_per_motor_g: 250 });
    if (out.recommended) {
      const [lo, hi] = out.recommended.rated_cells;
      assert.ok(cells >= lo && cells <= hi, `${cells}S recommendation is within its rating`);
    }
  }
});
