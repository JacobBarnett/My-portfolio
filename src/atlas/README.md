# Pathfinder Bench

A first-order physics model of [Atlas Motion Systems](https://atlasmotion.com)' motor
catalogue, built from their published specifications and checked against the one real test
run they have put out. I wrote it to show Atlas what I can do, so the page it feeds is
addressed to them directly. This file is for whoever opens the source afterwards.

**Live:** [jacobbarnett.dev/atlas](https://www.jacobbarnett.dev/atlas)

---

## Why

Atlas publishes three electrical constants per motor (Kv, winding resistance, no-load
current) with a mass, a magnet grade and a temperature limit. They publish **no thrust
figures at all**, and the peak current has no duration printed beside it.

So the two questions a buyer actually has go unanswered: *what will it pull*, and *how long
can it pull it*. Three constants turn out to be enough to answer both.

The headline result is the second question. Put both of a motor's limits on one scale, as the
share of each being used, and they do not arrive together: a 2206.5 at 1550 Kv on a 7×4 spends
its **thermal** budget at **70% throttle** and its **current** budget not until **99%**.

Everything between those two reads as healthy on an ammeter and cooks anyway. At the midpoint,
85% throttle, it draws **17.9 A of a 23 A rating** with five amps still spare, makes 880 g of
thrust, and reaches the 150 °C magnet limit in **51 to 78 seconds**. At full throttle it sits
at 1.02× its current rating and **2.7× its thermal one**. Nothing on the datasheet says so,
because a peak current published without a duration cannot.

`mission.mjs` takes that result off the bench and puts it in an aircraft, where heat carries
across the phases of a flight instead of starting fresh at each one. The useful output is a
payload ceiling. The aircraft is a parts list rather than a round number — four catalogue
motors at 48 g each plus a representative 7-inch build, **837 g all up**, every line marked
published or typical. Flown in still air it stops at **1,787 g all-up because the magnets
cook** — 324 g short of where the aircraft runs out of thrust, and
with 3.1 A of the 23 A rating still unused. Mount the same motors in their own prop wash
(0.6 W/K instead of 0.25) and the thermal ceiling moves past the thrust ceiling: the motor
stops being the limit at all.

Which limit binds is therefore not a property of the motor. It is a property of the frame it
is bolted to, and that is a thing a datasheet cannot tell anyone.

`joint.mjs` does the same for the other half of what Atlas builds. A robot joint lives at
zero speed under load, where there is no back EMF to limit the current, no mechanical output
to carry power away, and no prop wash to cool anything — so **every watt in is heat**. Torque
at the output scales with the gear ratio, which means the current falls as 1/N and the heat
as 1/N², and that square decides the actuator. Holding a 12 kg quadruped's knee on a 4112,
a gearbox sized off the published current rating lands at **6.4:1, where the ammeter reads
exactly 49.0 A of a 49 A rating** — and the joint reaches the 150 °C magnet limit in
**46 seconds**. Holding it indefinitely takes **16.5:1**. Unlike the aircraft, this gap does
not die under better cooling: it survives to 1.9 W/K, roughly eight times what the motor
manages standing in open air.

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

**Check 2 — the propeller.** Assuming a figure of merit and then announcing that the model
agrees with reality would be circular. So the figure of merit is *derived* from their
measurement and then checked against the band real propellers occupy. It came out at
**0.604**, inside the 0.5–0.7 range, with nothing tuned to put it there.

**Check 3 — where the residual goes.** Closing the voltage check exactly needs **92 mΩ**
against a catalogued **85 mΩ**. Copper gains about 0.4% resistance per degree, so the
missing 7 mΩ is roughly **21 °C of winding rise** — and Atlas ran this motor *until the
winding insulation melted*.

A first-order model holds resistance constant, which is wrong, and 3.4% is about how wrong.
The error is not scattered: it lands at the one operating point hot enough to expose it,
which is the same divergence at the edges of the power band Atlas describes in that
article. Their caveat falling out of my arithmetic is the reason I trust the rest of it.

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

## Which part fails, and the two models that disagree

`thermal.mjs` holds the motor as one lump. Every duration quoted on the page is that
model's, because it is the only one the published figures support unaided: it needs a
mass and a specific heat and nothing else.

A single mass has a single temperature, so it decides which part fails by measuring two
different limits against the same number, and it concludes the magnets reach 150 °C
before the windings reach 180 °C.

`network.mjs` gives the motor four nodes instead, with the conductances derived from the
same published geometry. The air gap is computed rather than assumed: conduction across
the published clearance, enhanced by rotation at the Taylor number the solver's own RPM
gives. It reaches the opposite conclusion, and not narrowly. At full throttle:

| node | °C |
|---|---|
| Windings | 220 |
| Stator | 112 |
| Magnets | 55 |
| Bell | 54 |

The magnets sit across the air gap from the only thing making heat, and a quarter of a
millimetre of air is a good insulator, so they never catch up. The winding binds, at
every cooling figure tried. A test pins that.

**Atlas's own run is the tie-breaker.** They ran a 3115 until *the winding insulation
melted*. The distributed model predicts their failure; the lumped model predicts a
different one.

So the page says both, deliberately: the time is the lump's, because that is what the
data supports, and the part is the network's, because that is what the failure shows.
Three interface conductances are estimates, named in the source, and the slot figure is
the one that sets how hot the winding reads. A thermocouple in a slot closes it.

## Check four: their infrared recording

Atlas published a thermal video with the article. It is the only measurement anywhere of
the thing this project spends its time predicting, so the four node model is pointed at
it with nothing tuned to it.

Read off the camera overlay across 66.87 seconds: the scene is flat at 37.5 °C for the
first thirty seconds, then 39.2, 57.0, 87.2, 151.1 and a peak of **198.5 °C** at T+51.5,
which is about twenty one seconds into a 27.19 second run and inside the window the
article says full command was held. Ambient reads 20 °C throughout. The samples live in
`PUBLISHED_THERMAL` in `catalog.mjs`.

**The model loses this one.** It predicts a peak winding near 410 °C, roughly twice the
hottest pixel in the recording.

What keeps that from being a straight refutation: a camera reads surfaces, so the winding
really was hotter than 198.5 °C, and the melted insulation puts it past 180. The current
profile fed to the check is also a staircase inferred from one sentence of the article
rather than a log.

What it does establish is that the slot conductance is too low. It is the weakest input
in the model and the measurement says so. Raising it alone does not close the gap either:
weld the winding thermally to the stator and the peak still lands near 230 °C, so there
is more wrong than that one number. `checkAgainstRecording` runs the comparison and two
tests pin it, including one that fails if the over-prediction ever quietly becomes an
agreement.

## The thermal view

Atlas recorded thermal video of the 3115 run and
[published it](https://atlasmotion.com/media/thermal-test) with the article. So the live
motor has a thermal camera mode, and the interesting thing about it is what it refuses to
draw.

`thermal.mjs` is a lumped single-mass model: the winding, stator, magnets and bell are one
node at one temperature. A real camera of the same motor shows a gradient. The honest
rendering of a one-node model is therefore **flat** — every assembly comes out the same
colour, the corner readout prints the same number for max, min and centre, and the frame
says `LUMPED MODEL · NOT A MEASUREMENT`.

Giving it a plausible-looking gradient would have been three lines of shader and the only
invented thing on the page. It is also the one lie Atlas is specifically equipped to catch,
since they have the real footage. So the view states the direction the real gradient runs
(windings, stator, magnets, bell) in words, without numbers on it, and links their
recording as the measurement that would replace the flat colour with a field.

The palette and scale live in `thermography.mjs` with their own tests, including one that
asserts max and min are equal, so the moment the picture gains a spread that the model did
not compute, the suite fails.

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
| `limits.mjs` | Which limit binds first, and the throttle band between them |
| `mission.mjs` | One motor flying a real profile, and what the payload ceiling costs |
| `joint.mjs` | The same motor held at zero speed, and the gear ratio heat demands |
| `thermography.mjs` | The ironbow palette and the scale |
| `network.mjs` | Four nodes, the conductances between them, and which limit they bind on |
| `independent.node-test.mjs` | Every headline figure re-derived in closed form, importing only the catalogue |
| `anatomy.mjs` | The nine assemblies: published dimensions, and the derived split |
| `ui/Charts.jsx` | Hand-authored SVG, no charting library |
| `ui/Motor3D.jsx` | The motor, built from `anatomy.mjs`, pickable and exploding |
| `ui/LiveRun.jsx` | Run it until it fails; take it apart; see it as a thermal camera |
| `ui/MotorLineup.jsx` | All three frames in one scene, at true relative scale |
| `ui/Airframe.jsx` | The aircraft in plan view, drawn from the layout it derives |
| `ui/Actuator.jsx` | A quasi-direct-drive joint in longitudinal section |

```bash
npm run test:atlas    # 185 tests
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
- **The thermal model is one lump.** A real motor is several temperatures at once. The
  winding runs hotter than the stator and the magnets sit across an air gap from where the
  heat is made, so one lump understates the winding peak and overstates how fast the
  magnets follow it.
- **Throttle is modelled as scaled terminal voltage.** A real ESC adds commutation and
  switching losses that grow with throttle, and the pack sags under load.
- **Static thrust only.** No forward flight, no propeller unloading, no ground effect.
- **The figure of merit behind `cqFromCt` is an input, not a measurement.** It is the single
  assumption that most moves a predicted torque.

Every one of these narrows with a load cell in the loop, which is why the shelf already
tags coefficients `measured` or `estimated`. There is somewhere for real data to land the
day there is any.

---

Specifications read from [atlasmotion.com](https://atlasmotion.com/order) on 30 November
2026. Built by [Jacob Barnett](https://www.jacobbarnett.dev). Not affiliated with Atlas
Motion Systems.
