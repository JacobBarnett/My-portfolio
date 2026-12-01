import test from "node:test";
import assert from "node:assert/strict";
import { MOTORS, PUBLISHED_RUN, modelled, motorById, variant } from "./catalog.mjs";
import { operatingPoint } from "./motor.mjs";
import { COPPER_ALPHA, summarise, validatePublishedRun } from "./validate.mjs";

const near = (got, want, tol, what) =>
  assert.ok(Math.abs(got - want) <= tol, `${what}: expected ${want} +/- ${tol}, got ${got}`);

/* ───────────────────────────── the catalogue ───────────────────────────── */

test("every catalogued constant is either published or explicitly absent", () => {
  for (const motor of MOTORS) {
    for (const v of motor.variants) {
      assert.ok(v.kv > 0, `${motor.id} has a Kv`);
      if (v.rm_ohm == null) {
        // An unmodellable variant must say why, or it looks like an oversight
        // rather than a fact about what Atlas publishes.
        assert.ok(v.unpublished, `${motor.id} @ ${v.kv} must explain its missing constants`);
        assert.equal(v.i0_a, null, "a variant with no resistance has no idle current either");
      } else {
        assert.ok(v.rm_ohm > 0, `${motor.id} @ ${v.kv} resistance`);
        assert.ok(v.i0_a > 0, `${motor.id} @ ${v.kv} idle current`);
        assert.ok(v.peak_a > 0, `${motor.id} @ ${v.kv} peak current`);
      }
    }
  }
});

test("only the variants Atlas actually publishes can be modelled", () => {
  // The Kv selector on their site serves the lowest Kv's table for every
  // option, so exactly one variant per frame size has real constants.
  assert.equal(modelled().length, 3, "three modellable variants across three frame sizes");
  assert.ok(variant("2206.5", 1550), "the 2206.5 at 1550 is published");
  assert.equal(variant("2206.5", 1700), null, "1700 is listed but unpublished");
  assert.equal(variant("3115", 1100), null, "the motor Atlas tested is not catalogued");
  assert.equal(variant("nope", 1000), null, "an unknown frame size is null, not a throw");
});

test("the published figures match Atlas's spec pages", () => {
  const p = variant("2206.5", 1550);
  assert.deepEqual(
    { kv: p.kv, rm: p.rm_ohm, i0: p.i0_a, peak: p.peak_a },
    { kv: 1550, rm: 0.14, i0: 0.79, peak: 23 },
  );
  const big = motorById("4112");
  assert.equal(big.magnet_grade, "N40SH", "the 4112 uses a different magnet to the other two");
  assert.equal(big.shaft_thread, null, "Atlas publishes no shaft thread for the 4112");
  for (const m of MOTORS) {
    assert.equal(m.winding_max_c, 180, `${m.id} Class H winding limit`);
    assert.equal(m.magnet_max_c, 150, `${m.id} magnet limit`);
    assert.ok(m.magnet_max_c < m.winding_max_c, "the magnet is always the binding limit");
  }
});

test("the published run carries its caveats with it", () => {
  assert.ok(PUBLISHED_RUN.caveats.length >= 3, "Atlas's warnings travel with the data");
  assert.ok(
    PUBLISHED_RUN.caveats.some((c) => /different moments/i.test(c)),
    "the peaks-are-not-simultaneous caveat is present",
  );
});

/* ───────────────────────────── the validation ──────────────────────────── */

test("the model accounts for Atlas's published run", () => {
  const r = validatePublishedRun();

  // Derived from power over current; Atlas publishes no voltage. 21.8 V is a
  // 6S pack sagging under 105 A, which is the only sensible reading.
  near(r.derived.terminal_voltage.value, 21.82, 0.01, "terminal voltage");
  near(r.derived.back_emf.value, 12.12, 0.01, "back EMF at 13,329 RPM and 1100 Kv");
  near(r.derived.copper_loss.value, 944.3, 0.5, "copper loss at 105.4 A");
  near(r.derived.shaft_power.value, 1343.7, 1, "shaft power");
  near(r.derived.thrust_coefficient.value, 0.1725, 1e-3, "implied Ct");
});

test("two independent routes to the terminal voltage agree to within 4%", () => {
  // One route is back EMF plus the winding drop, from published constants.
  // The other is electrical power over current, from the measurement. They
  // share no term, so agreement is evidence and not arithmetic.
  const { voltage } = validatePublishedRun().checks;
  assert.ok(Math.abs(voltage.error) < 0.04, `voltage error was ${voltage.error}`);
  assert.ok(voltage.predicted < voltage.measured, "the cold-resistance model under-predicts");
});

test("the implied figure of merit lands where real propellers live", () => {
  // Derived from the measurement, never assumed. Had it come out at 0.2 or
  // 1.3, the model or the reading would be wrong.
  const { figure_of_merit: fm } = validatePublishedRun().checks;
  near(fm.implied, 0.604, 5e-3, "implied FM");
  assert.equal(fm.plausible, true, "inside 0.5-0.7");
});

test("the residual is the size warm copper would explain", () => {
  const { reconciliation: rec } = validatePublishedRun();
  near(rec.required_rm_ohm, 0.0921, 1e-4, "resistance needed to close the check");
  assert.ok(rec.required_rm_ohm > rec.catalogued_rm_ohm, "more resistance than the cold figure");
  // About twenty degrees of winding rise, against a motor Atlas ran until the
  // insulation melted. The gap is the omitted term, not noise.
  near(rec.implied_winding_rise_c, 21.2, 1, "implied winding temperature rise");
  assert.ok(
    rec.implied_winding_rise_c < rec.winding_limit_c,
    "and it stays below the Class H limit, so it is a physically possible explanation",
  );
  near((rec.ratio - 1) / COPPER_ALPHA, rec.implied_winding_rise_c, 1e-9, "consistent with alpha");
});

test("no derived number travels without its assumptions", () => {
  const r = validatePublishedRun();
  for (const [name, fig] of Object.entries(r.derived)) {
    assert.ok(Array.isArray(fig.assumes), `${name} carries an assumes list`);
    assert.ok(fig.assumes.length > 0, `${name} states at least one assumption`);
  }
  for (const key of ["voltage", "figure_of_merit"]) {
    assert.ok(r.checks[key].assumes.length > 0, `${key} states its assumptions`);
  }
});

test("the model's own numbers reproduce the validation's electrical side", () => {
  // Cross-check the validation against motor.mjs rather than against itself,
  // so an error in one would not hide in the other.
  const proxy = variant("3115", 760);
  const r = validatePublishedRun();
  const op = operatingPoint(PUBLISHED_RUN.peak_rpm, r.checks.voltage.predicted, {
    kv: PUBLISHED_RUN.kv,
    rm_ohm: proxy.rm_ohm,
    i0_a: proxy.i0_a,
  });
  near(op.current_a, PUBLISHED_RUN.peak_current_a, 1e-6, "current at the predicted voltage");
  near(op.copper_w, r.derived.copper_loss.value, 1e-6, "copper loss agrees");
});

test("the summary says what it rests on", () => {
  const lines = summarise();
  assert.equal(lines.length, 3);
  assert.ok(/different moments/i.test(lines.join(" ")), "the caveat survives summarising");
});
