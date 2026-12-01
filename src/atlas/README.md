# Pathfinder Bench

A first-order physics model of [Atlas Motion Systems](https://atlasmotion.com)' motor
catalogue, built from their published specifications and checked against the one real
test run they have published.

**Live:** [jacobbarnett.dev/atlas](https://www.jacobbarnett.dev/atlas)

---

## Why

Atlas publishes three electrical constants for each motor — Kv, winding resistance and
no-load current — along with a mass, a magnet grade and a temperature limit. They publish
**no thrust figures for any motor in the catalogue**, and they publish a peak current with
no duration beside it.

That leaves two questions a buyer actually has, unanswered: *what will it pull*, and *how
long can it pull it*. Three constants are enough to answer both, so this answers both.

## Does the model mean anything?

Everything here is built from the catalogue alone. Nothing is fitted to Atlas's test data.
Then it is pointed at that data.

In [Atlas Testing](https://atlasmotion.com/writing/atlas-testing/) (15 September 2026) they
report a 3115 at 1100 Kv on a 10×5×3, peaking at **105.4 A, 2.30 kW, 4.425 kgf and 13,329
RPM**.

**Check 1 — terminal voltage, by two routes that share no terms.**

| Route | Result |
|---|---|
| Measurement: 2300 W ÷ 105.4 A | 21.82 V |
| Model: back-EMF (13,329 ÷ 1100) + I·R (105.4 × 85 mΩ) | 21.08 V |
| | **3.4% apart** |

**Check 2 — the propeller.** Rather than assume a figure of merit and then announce that the
model agrees with reality, the figure of merit is *derived* from their measurement and
checked against the band real propellers occupy. It came out at **0.604**, inside the
0.5–0.7 range, without being tuned to land there.

**Check 3 — where the residual goes.** Closing the voltage check exactly needs **92 mΩ**
against a catalogued **85 mΩ**. Copper gains about 0.4% resistance per degree, so the
missing 7 mΩ is roughly **21 °C of winding rise** — and Atlas ran this motor *until the
winding insulation melted*.

A first-order model holds resistance constant. The 3.4% is not noise; it is the one term
the model omits, appearing at the only operating point extreme enough to expose it. Which
is the same divergence at the edges of the power band that Atlas describes in that article.

## The thermal result

A peak current with no duration cannot be acted on. For the 2206.5 at its published 23 A:

| | |
|---|---|
| Heat generated | 83 W into a 48 g motor |
| Binding limit | **magnet, 150 °C** — not the 180 °C winding |
| Time to limit, uncooled | **34 s** |
| Sustainable current | **≈ 12.9 A**, about 56% of the published peak |

From 20 °C ambient. The sustainable figure additionally assumes a cooling conductance of
0.25 W/K, which is an input rather than a measurement; the 34 s assumes no cooling at all
and so needs nothing but the published mass and a specific heat.

The binding limit matters more than it sounds. A melted winding stops the motor and
announces itself. A partly demagnetised rotor keeps flying at a quietly lower Kv — the
aircraft lands fine and the motor is never the same again. A tool that validated only
against the current rating would pass that design.

The design search surfaces this directly: a 2206.5 asked for 900 g on a 7-inch propeller
draws **18.3 A, inside the 23 A rating**, and still cooks. There is a test for exactly that
case.

## Layout

| File | What it holds |
|---|---|
| `motor.mjs` | The three-constant BLDC model: torque, current, power, losses |
| `prop.mjs` | Thrust and torque coefficients, momentum theory, figure of merit |
| `bench.mjs` | Solves where a motor and a propeller actually meet |
| `thermal.mjs` | Adiabatic and lumped-cooling models against the published limits |
| `catalog.mjs` | Atlas's published figures, transcribed, with gaps marked `null` |
| `shelf.mjs` | Propellers, each tagged `measured` or `estimated` |
| `designer.mjs` | Requirements in, ranked motion systems out |
| `validate.mjs` | The checks against Atlas's published run |
| `anatomy.mjs` | The nine assemblies: published dimensions, and the derived split |
| `ui/Charts.jsx` | Hand-authored SVG, no charting library |
| `ui/Motor3D.jsx` | The motor, built from `anatomy.mjs`, pickable and exploding |
| `ui/LiveRun.jsx` | Run it until it fails; take it apart |

```bash
npm run test:atlas    # 101 tests
```

## The motor on the page

`Motor3D` generates every piece of geometry from the catalogue entry: bell diameter and
overall height, base thickness, stator diameter and stack height, slot and pole counts,
mount spacing, shaft diameter and the bearing designation. Nothing is modelled to taste,
and nothing is a mesh file — change a number in `catalog.mjs` and the drawing changes.

The part Atlas does not publish is how the 3.53 mm between the published stator diameter
and the published bell diameter divides up between the bell wall, the back iron, the
magnet and the air gap. `geometryOf` splits it in proportions typical of an outrunner this
size, a test asserts the four add back up to the published clearance, and the part card
for each piece says which of its numbers came from Atlas and which came from here.

Three things the drawing refuses to invent. The bearings are drawn **shielded**, because
`-2Z` is the shielded suffix: exposed balls would look better and contradict the
designation two lines above them. The 4112's shaft is drawn at a proportion of its body
and its card says the exposed length is not published, rather than printing a number from
nowhere. And the back iron and the phase leads, which Atlas publishes nothing about at
all, say so outright.

## Two rules the code keeps

**No number travels without its assumptions.** Every derived figure carries an `assumes`
list, and a test fails if any of them is empty. The UI surfaces them behind a disclosure on
every result.

**An unpublished constant is `null`, never a neighbour's.** Atlas lists nine motor variants
and publishes electrical constants for three of them; their Kv selector currently serves the
lowest Kv's specification table for every option. The other six are catalogued with their Kv
and nothing else, and the design search skips them rather than borrowing numbers.

## Where this model is wrong

- **Propeller coefficients are mostly estimates.** One shelf entry is inferred from Atlas's
  published run and tagged `measured`; the rest are typical values for their class. Good
  enough to rank candidates against each other, not good enough to promise an absolute
  thrust.
- **Resistance is held constant.** Every full-throttle figure is therefore optimistic. The
  validation above measures that error against real data and finds it worth about 3.4%.
- **The thermal model is one lump.** A real motor is not one temperature — the winding is
  hotter than the stator, and the magnets sit across an air gap from the heat. This
  understates the winding peak and overstates how fast the magnets follow it.
- **Throttle is modelled as scaled terminal voltage.** A real ESC adds commutation and
  switching losses that grow with throttle, and the pack sags under load.
- **Static thrust only.** No forward flight, no propeller unloading, no ground effect.
- **The figure of merit behind `cqFromCt` is an input, not a measurement.** It is the single
  assumption that most moves a predicted torque.

Every one of these narrows with a thrust stand, which is why the shelf already distinguishes
measured coefficients from estimated ones: there is somewhere for real data to go.

---

Specifications read from [atlasmotion.com](https://atlasmotion.com/order) on 30 November
2026. Built by [Jacob Barnett](https://www.jacobbarnett.dev). Not affiliated with Atlas
Motion Systems.
