import test from "node:test";
import assert from "node:assert/strict";
import { variant } from "./catalog.mjs";
import {
  SPECIFIC_HEAT,
  adiabaticRise,
  bindingLimit,
  riseAt,
  steadyStateRise,
  thermalBudget,
  timeConstant,
  timeToRise,
  timeToRiseCooled,
} from "./thermal.mjs";

const near = (got, want, tol, what) =>
  assert.ok(Math.abs(got - want) <= tol, `${what}: expected ${want} +/- ${tol}, got ${got}`);

const PATHFINDER = variant("2206.5", 1550);
const MASS_KG = PATHFINDER.mass_g / 1000;

test("with no cooling at all, temperature rise is just energy over heat capacity", () => {
  // The assumption-free bound. It needs no convection coefficient, which is
  // the one number nobody can look up, so it is the only thermal claim here
  // that stands on published data alone.
  const power = 100;
  const seconds = 10;
  const expected = (power * seconds) / (MASS_KG * SPECIFIC_HEAT);
  near(adiabaticRise(power, MASS_KG, seconds), expected, 1e-12, "dT = Pt/mc");
});

test("adiabatic rise is linear in both power and time", () => {
  const a = adiabaticRise(50, MASS_KG, 10);
  near(adiabaticRise(100, MASS_KG, 10), 2 * a, 1e-12, "double the power");
  near(adiabaticRise(50, MASS_KG, 20), 2 * a, 1e-12, "double the time");
  near(adiabaticRise(0, MASS_KG, 10), 0, 1e-12, "no power, no rise");
});

test("timeToRise inverts adiabaticRise", () => {
  for (const power of [25, 150, 900]) {
    for (const rise of [10, 60, 130]) {
      const t = timeToRise(power, MASS_KG, rise);
      near(adiabaticRise(power, MASS_KG, t), rise, 1e-9, `${power} W to ${rise} C`);
    }
  }
  assert.equal(timeToRise(0, MASS_KG, 50), Infinity, "no heat means the limit never arrives");
});

test("the adiabatic bound is always the pessimistic one", () => {
  // Cooling can only ever slow the rise, so the no-cooling case must reach
  // any given temperature first. If this inverted, the cooled model would be
  // unsafe to quote.
  const power = 300;
  const hA = 0.4;
  for (const t of [1, 5, 20, 60]) {
    assert.ok(
      riseAt(t, power, MASS_KG, hA) <= adiabaticRise(power, MASS_KG, t) + 1e-9,
      `cooling cannot heat faster at t=${t}`,
    );
  }
});

test("with cooling, temperature approaches a steady state and stops", () => {
  const power = 120;
  const hA = 0.35;
  const ss = steadyStateRise(power, hA);
  near(ss, power / hA, 1e-12, "steady state is power over conductance");
  near(riseAt(0, power, MASS_KG, hA), 0, 1e-12, "starts at ambient");

  // One time constant gets you 63.2% of the way, by definition.
  const tau = timeConstant(MASS_KG, hA);
  near(tau, (MASS_KG * SPECIFIC_HEAT) / hA, 1e-12, "tau = mc/hA");
  near(riseAt(tau, power, MASS_KG, hA), ss * (1 - Math.exp(-1)), 1e-9, "63.2% after one tau");

  // And it genuinely levels off rather than creeping past.
  near(riseAt(tau * 20, power, MASS_KG, hA), ss, 1e-6, "settled");
  assert.ok(riseAt(1e6, power, MASS_KG, hA) <= ss + 1e-9, "never exceeds steady state");
});

test("early on, a cooled motor heats almost exactly as fast as an uncooled one", () => {
  // Cooling has not had time to matter yet, which is why a short burst is
  // survivable at currents that would destroy the motor if held.
  const power = 500;
  const hA = 0.4;
  const t = 0.25;
  const cooled = riseAt(t, power, MASS_KG, hA);
  const bare = adiabaticRise(power, MASS_KG, t);
  assert.ok(Math.abs(cooled - bare) / bare < 0.01, "within 1% at a quarter second");
});

test("a limit that steady state never reaches is never reached", () => {
  const hA = 0.4;
  const power = 20; // settles at 50 C of rise
  near(steadyStateRise(power, hA), 50, 1e-9, "settles well short");
  assert.equal(timeToRiseCooled(130, power, MASS_KG, hA), Infinity, "so the limit never arrives");
  // Right at the asymptote it is also never reached, and must not return NaN.
  assert.equal(timeToRiseCooled(50, power, MASS_KG, hA), Infinity, "asymptote is not attained");
});

test("timeToRiseCooled inverts riseAt", () => {
  const power = 400;
  const hA = 0.4;
  for (const rise of [20, 60, 100]) {
    const t = timeToRiseCooled(rise, power, MASS_KG, hA);
    assert.ok(Number.isFinite(t), `${rise} C is reachable at ${power} W`);
    near(riseAt(t, power, MASS_KG, hA), rise, 1e-9, `round trip at ${rise} C`);
  }
});

test("the magnet is the binding limit, not the winding", () => {
  // Atlas publishes 150 C for the magnets and 180 C for Class H insulation,
  // so a tool that checks only the winding would clear a design that quietly
  // demagnetises the rotor. The magnet always goes first.
  const limit = bindingLimit(PATHFINDER, 20);
  assert.equal(limit.binds, "magnet");
  near(limit.headroom_c, 130, 1e-12, "150 C magnet limit from 20 C ambient");
  assert.equal(limit.magnet_c, 150);
  assert.equal(limit.winding_c, 180);

  // A hot day eats headroom directly.
  near(bindingLimit(PATHFINDER, 45).headroom_c, 105, 1e-12, "45 C ambient");
});

test("a thermal budget says how long a current can be held, and against which limit", () => {
  const budget = thermalBudget({
    motor: PATHFINDER,
    heat_w: 150,
    ambient_c: 20,
  });
  assert.equal(budget.binds, "magnet", "reports which limit it is working to");
  assert.ok(budget.seconds_adiabatic > 0, "a positive time");
  assert.ok(Number.isFinite(budget.seconds_adiabatic), "and a finite one at this power");
  // 150 W into 48 g: hot in seconds, which is the whole point of the exercise.
  assert.ok(budget.seconds_adiabatic < 30, `expected seconds, got ${budget.seconds_adiabatic}`);
  assert.equal(budget.sustainable, false, "cannot be held indefinitely");
});

test("a low enough heat load is sustainable forever", () => {
  const budget = thermalBudget({
    motor: PATHFINDER,
    heat_w: 3,
    ambient_c: 20,
    hA: 0.4,
  });
  assert.equal(budget.sustainable, true, "settles below the magnet limit");
  assert.equal(budget.seconds_cooled, Infinity, "so the limit is never reached");
  assert.ok(budget.steady_state_c < 150, "and the steady state is below the limit");
});

test("every thermal result names the assumption it stands on", () => {
  const budget = thermalBudget({ motor: PATHFINDER, heat_w: 150, ambient_c: 20 });
  assert.ok(Array.isArray(budget.assumes) && budget.assumes.length > 0, "assumptions travel with it");
  assert.ok(
    budget.assumes.some((a) => /specific heat|blended/i.test(a)),
    "the specific heat is declared as an estimate",
  );
  assert.ok(
    budget.assumes.some((a) => /lumped|single|uniform/i.test(a)),
    "the lumped-mass simplification is declared",
  );
});

test("bad inputs are refused rather than silently producing a number", () => {
  assert.throws(() => adiabaticRise(100, 0, 10), /mass/);
  assert.throws(() => steadyStateRise(100, 0), /conductance|hA/);
  assert.throws(() => timeConstant(0, 0.4), /mass/);
});
