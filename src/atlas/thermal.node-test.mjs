import test from "node:test";
import assert from "node:assert/strict";
import { motorById, variant } from "./catalog.mjs";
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
  stepTemperature,
  peakCurrentSoak,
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

test("stepping the temperature forward matches the closed form it replaces", () => {
  // The live run needs to integrate frame by frame, because the throttle can
  // move mid-run and a closed-form curve assumes a constant heat input. The
  // two must agree when the input is in fact constant, or the animation is
  // telling a different story to the chart beside it.
  const power = 300;
  const hA = 0.4;
  const dt = 1 / 120;
  let rise = 0;
  for (let t = 0; t < 30; t += dt) rise = stepTemperature(rise, power, MASS_KG, hA, dt);
  const closed = riseAt(30, power, MASS_KG, hA);
  assert.ok(Math.abs(rise - closed) / closed < 0.002, `stepped ${rise} vs closed ${closed}`);
});

test("stepping with no cooling matches the adiabatic bound", () => {
  const dt = 1 / 60;
  let rise = 0;
  for (let t = 0; t < 10; t += dt) rise = stepTemperature(rise, 200, MASS_KG, 0, dt);
  near(rise, adiabaticRise(200, MASS_KG, 10), 1e-9, "no cooling, no divergence");
});

test("stepping settles at the steady state and does not pass it", () => {
  const power = 120;
  const hA = 0.35;
  const ss = steadyStateRise(power, hA);
  let rise = 0;
  for (let t = 0; t < 4000; t += 0.05) rise = stepTemperature(rise, power, MASS_KG, hA, 0.05);
  near(rise, ss, 1e-6, "settled");
  assert.ok(rise <= ss + 1e-9, "never above it");
});

test("a step with no heat cools back toward ambient", () => {
  let rise = 100;
  for (let t = 0; t < 600; t += 0.1) rise = stepTemperature(rise, 0, MASS_KG, 0.4, 0.1);
  assert.ok(rise < 1, `should have shed almost all of it, left ${rise}`);
  assert.ok(rise >= 0, "and never gone below ambient");
});

test("every frame at its own published peak current is not monotonic in size", () => {
  // The reason the lineup is worth colouring at all. Peak current scales
  // faster than mass across this catalogue, so the biggest motor is not the
  // one with the most time. If this ever becomes monotonic the thermal
  // lineup stops saying anything and should be reconsidered.
  const soak = (id) => {
    const m = motorById(id);
    const spec = m.variants.find((v) => v.rm_ohm != null);
    return peakCurrentSoak({ motor: m, spec, ambient_c: 25, seconds: 20 });
  };
  const small = soak("2206.5");
  const mid = soak("3115");
  const big = soak("4112");

  for (const s of [small, mid, big]) {
    assert.ok(s.modelled);
    assert.ok(s.heat_w > 0);
    assert.ok(s.assumes.length > 0, "no figure travels without its assumptions");
  }
  near(small.seconds_to_limit, 36.5, 1, "2206.5 time to the magnet limit");
  near(mid.seconds_to_limit, 51.7, 1, "3115 time to the magnet limit");
  near(big.seconds_to_limit, 42.2, 1, "4112 time to the magnet limit");

  assert.ok(
    big.seconds_to_limit < mid.seconds_to_limit,
    "the 4112 is heavier than the 3115 and still runs out sooner; that is the finding",
  );
  assert.ok(small.seconds_to_limit < big.seconds_to_limit, "the smallest frame is the quickest");
});

test("a frame with no published constants is reported unmodellable, not guessed", () => {
  const m = motorById("2206.5");
  const out = peakCurrentSoak({ motor: m, spec: { peak_a: null, rm_ohm: null }, ambient_c: 25, seconds: 20 });
  assert.equal(out.modelled, false);
  assert.equal(out.temp_c, null);
});
