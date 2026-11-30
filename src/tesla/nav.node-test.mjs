import test from "node:test";
import assert from "node:assert/strict";
import {
  distance, bearing, turn, measure, positionAt, pathAhead, measureSteps,
  nextManoeuvre, remainingDuration, manoeuvreText, trimPath, manoeuvreSide, offsetPath, sayDistance, sayDuration,
  arrivalTime, project, camera,
} from "./nav.mjs";

// A degree of latitude is close enough to 111.2 km everywhere that it makes a
// good independent check: nothing in nav.mjs knows that number.
test("distance agrees with the figure a map says", () => {
  const oneDegNorth = distance([0, 0], [1, 0]);
  assert.ok(Math.abs(oneDegNorth - 111195) < 60, `a degree of latitude came out ${oneDegNorth} m`);
  // A degree of longitude shrinks with the cosine of the latitude.
  const atEquator = distance([0, 0], [0, 1]);
  const at60 = distance([60, 0], [60, 1]);
  assert.ok(Math.abs(at60 / atEquator - 0.5) < 0.01, `cos 60 should halve it, got ${at60 / atEquator}`);
  assert.equal(distance([33.1, -117.2], [33.1, -117.2]), 0);
  // And a metre apart has to come back as about a metre, not as nothing. The
  // law of cosines loses this one entirely to rounding.
  const tiny = distance([33.886, -117.887], [33.886009, -117.887]);
  assert.ok(tiny > 0.5 && tiny < 1.5, `a metre came out as ${tiny} m`);
});

test("bearings point the way a compass would", () => {
  assert.ok(Math.abs(bearing([0, 0], [1, 0]) - 0) < 0.01, "north");
  assert.ok(Math.abs(bearing([0, 0], [0, 1]) - 90) < 0.01, "east");
  assert.ok(Math.abs(bearing([1, 0], [0, 0]) - 180) < 0.01, "south");
  assert.ok(Math.abs(bearing([0, 1], [0, 0]) - 270) < 0.01, "west");
});

test("a turn takes the short way round and keeps its sign", () => {
  assert.equal(turn(350, 10), 20);
  assert.equal(turn(10, 350), -20);
  assert.equal(turn(0, 90), 90);
  assert.equal(turn(0, 270), -90);
  assert.ok(Math.abs(turn(180, 0)) === 180);
});

const STRAIGHT_NORTH = measure([
  [33.80, -117.90], [33.81, -117.90], [33.82, -117.90], [33.83, -117.90],
]);

test("measuring a line adds up and stays sorted", () => {
  assert.equal(STRAIGHT_NORTH.at[0], 0);
  for (let i = 1; i < STRAIGHT_NORTH.at.length; i++) {
    assert.ok(STRAIGHT_NORTH.at[i] > STRAIGHT_NORTH.at[i - 1], `point ${i} went backwards`);
  }
  assert.ok(Math.abs(STRAIGHT_NORTH.total - 3 * 1111.9) < 10, `total ${STRAIGHT_NORTH.total}`);
});

test("a position along the route lands where the arithmetic says", () => {
  const half = positionAt(STRAIGHT_NORTH, STRAIGHT_NORTH.total / 2);
  assert.ok(Math.abs(half.lat - 33.815) < 1e-6, `halfway was at ${half.lat}`);
  assert.ok(Math.abs(half.heading - 0) < 0.01, "heading north");
  // Past either end it stops at the end rather than extrapolating off the map.
  assert.ok(Math.abs(positionAt(STRAIGHT_NORTH, -500).lat - 33.80) < 1e-9);
  assert.ok(Math.abs(positionAt(STRAIGHT_NORTH, 1e6).lat - 33.83) < 1e-9);
});

test("the road ahead of a straight road is straight", () => {
  const ahead = pathAhead(STRAIGHT_NORTH, 100, 140, 14);
  assert.equal(ahead.length, 15);
  for (const p of ahead) assert.ok(Math.abs(p.x) < 0.5, `drifted ${p.x} m sideways on a straight road`);
  // And the samples march forward at the spacing they were asked for.
  assert.ok(Math.abs(ahead[0].z) < 0.5, "the first sample is not under the car");
  assert.ok(Math.abs(ahead[14].z - 140) < 2, `the last sample was ${ahead[14].z} m ahead`);
  for (let i = 1; i < ahead.length; i++) assert.ok(ahead[i].z > ahead[i - 1].z);
});

test("a road that bends right comes back bending right", () => {
  // North, then east. Sampled from before the corner, the path has to swing
  // to positive x. Getting this sign wrong draws every turn backwards, and
  // nothing else in the system would notice.
  const corner = measure([
    [33.80, -117.90], [33.81, -117.90], [33.81, -117.89], [33.81, -117.87],
  ]);
  const ahead = pathAhead(corner, 300, 1600, 32);
  const last = ahead[ahead.length - 1];
  assert.ok(last.x > 200, `a right turn only reached x=${last.x}`);
  assert.ok(ahead.every((p, i) => i === 0 || p.x >= ahead[i - 1].x - 1), "it wandered left on a right turn");

  const mirrored = measure([
    [33.80, -117.90], [33.81, -117.90], [33.81, -117.91], [33.81, -117.93],
  ]);
  const left = pathAhead(mirrored, 300, 1600, 32);
  assert.ok(left[left.length - 1].x < -200, "a left turn did not go left");
});

const STEPS = measureSteps([
  { distance: 359, name: "West Campus Drive", maneuver: { type: "depart", modifier: "left" } },
  { distance: 154, name: "Gymnasium Drive", maneuver: { type: "end of road", modifier: "right" } },
  { distance: 229, name: "West Campus Drive", maneuver: { type: "turn", modifier: "left" } },
  { distance: 0, name: "Brea Mall", maneuver: { type: "arrive" } },
]);

test("steps know where they start", () => {
  assert.deepEqual(STEPS.map((s) => s.at), [0, 359, 513, 742]);
});

test("the instruction counts down to the turn, not away from it", () => {
  // Standing 100 m in, the turn being counted down to is the END of step one,
  // which is 259 m away. Reading `at` instead of `at + distance` gives 259 m
  // to a corner already behind the car.
  const m = nextManoeuvre(STEPS, 100);
  assert.equal(m.name, "West Campus Drive");
  assert.ok(Math.abs(m.remaining - 259) < 1, `counted ${m.remaining} m`);

  const later = nextManoeuvre(STEPS, 400);
  assert.equal(later.name, "Gymnasium Drive");
  assert.ok(Math.abs(later.remaining - 113) < 1);

  // Past the end there is still something to say.
  const done = nextManoeuvre(STEPS, 99999);
  assert.ok(done && done.remaining === 0);
});

test("manoeuvres read as instructions", () => {
  assert.deepEqual(manoeuvreText(STEPS[1]), { verb: "Turn right", road: "Gymnasium Drive" });
  assert.deepEqual(manoeuvreText(STEPS[2]), { verb: "Turn left", road: "West Campus Drive" });
  assert.equal(manoeuvreText(STEPS[3]).verb, "Arrive");
  assert.equal(manoeuvreText(null).verb, "Continue");
  assert.equal(manoeuvreSide(STEPS[1]), "right");
  assert.equal(manoeuvreSide(STEPS[2]), "left");
  assert.equal(manoeuvreSide(STEPS[3]), "straight");
});

test("distances are said the way a car says them", () => {
  assert.equal(sayDistance(30), "100 ft");
  assert.equal(sayDistance(120), "400 ft");
  assert.equal(sayDistance(290), "950 ft");
  // A thousand feet is where it stops counting in feet, so half a kilometre
  // is already a third of a mile and not sixteen hundred and forty feet.
  assert.equal(sayDistance(500), "0.3 mi");
  assert.equal(sayDistance(1609.344), "1.0 mi");
  assert.equal(sayDistance(20000), "12 mi");
  assert.equal(sayDistance(300, "km"), "300 m");
  assert.equal(sayDistance(4200, "km"), "4.2 km");
});

test("durations and arrival times", () => {
  assert.equal(sayDuration(30), "1 min");
  assert.equal(sayDuration(671), "11 min");
  assert.equal(sayDuration(3900), "1 hr 5 min");
  const at = arrivalTime(new Date("2026-01-01T16:45:00"), 11 * 60);
  assert.equal(at, "4:56 PM");
});

test("the camera puts distance at the horizon and nothing behind it", () => {
  const cam = camera(600, 420);
  const near = project(0, 5, 0, cam);
  const far = project(0, 200, 0, cam);
  assert.ok(near.sy > far.sy, "the far point is not higher up the frame");
  assert.ok(far.sy > cam.horizon, "the road rose above the horizon");
  assert.ok(near.scale > far.scale * 10, "scale did not fall off with distance");
  // Straight ahead stays on the centre line; right of the car is right of it.
  assert.ok(Math.abs(near.sx - 300) < 1e-9);
  assert.ok(project(3, 5, 0, cam).sx > 300);
  assert.ok(project(-3, 5, 0, cam).sx < 300);
  // Behind the camera is not in front of it.
  assert.equal(project(0, -10, 0, cam), null);
  assert.equal(project(0, 0, 0, cam), null);
  // Two points the same distance away but one raised appears higher.
  assert.ok(project(0, 20, 1.5, cam).sy < project(0, 20, 0, cam).sy);
});

test("a point far enough away converges on the horizon", () => {
  const cam = camera(600, 420);
  const miles = project(0, 20000, 0, cam);
  assert.ok(Math.abs(miles.sy - cam.horizon) < 0.5, `twelve miles out sat ${miles.sy - cam.horizon}px below the horizon`);
});

test("the edges of a road stay the width of a road apart", () => {
  const straight = Array.from({ length: 20 }, (_, i) => ({ x: 0, z: i * 6 }));
  const { left, right } = offsetPath(straight, 3.6);
  for (let i = 0; i < straight.length; i++) {
    assert.ok(Math.abs(left[i].x + 3.6) < 1e-9, `left edge drifted to ${left[i].x}`);
    assert.ok(Math.abs(right[i].x - 3.6) < 1e-9, `right edge drifted to ${right[i].x}`);
  }

  // Around a bend the edges must stay parallel rather than kinking at the
  // joints, which is what taking each segment's own normal would do.
  const bend = Array.from({ length: 40 }, (_, i) => {
    const t = i / 39;
    return { x: 60 * (1 - Math.cos(t * 1.2)), z: 60 * Math.sin(t * 1.2) };
  });
  const e = offsetPath(bend, 3.6);
  for (let i = 0; i < bend.length; i++) {
    const w = Math.hypot(e.right[i].x - e.left[i].x, e.right[i].z - e.left[i].z);
    assert.ok(Math.abs(w - 7.2) < 0.02, `the road was ${w} m wide at sample ${i}`);
    // Both edges sit on opposite sides of the centre line.
    const side = (e.right[i].x - bend[i].x) * (e.left[i].x - bend[i].x)
      + (e.right[i].z - bend[i].z) * (e.left[i].z - bend[i].z);
    assert.ok(side < 0, `both edges fell on the same side at sample ${i}`);
  }
});

test("time remaining counts the slow bits as slow", () => {
  // Two kilometres: the first at motorway speed, the second crawling. Scaling
  // the total by distance remaining would say half way through is half the
  // time left. It is not -- almost all of the time is in the second half.
  const steps = measureSteps([
    { distance: 1000, duration: 40, name: "Freeway", maneuver: { type: "depart" } },
    { distance: 1000, duration: 360, name: "Car park", maneuver: { type: "turn", modifier: "right" } },
    { distance: 0, duration: 0, name: "There", maneuver: { type: "arrive" } },
  ]);
  assert.equal(remainingDuration(steps, 0), 400);
  assert.equal(remainingDuration(steps, 1000), 360);
  assert.equal(remainingDuration(steps, 500), 380);
  assert.equal(remainingDuration(steps, 1500), 180);
  assert.equal(remainingDuration(steps, 99999), 0);
  // The naive version would have said 200 at the halfway mark.
  assert.notEqual(remainingDuration(steps, 1000), 200);
});

test("a path is trimmed at the corner and never at a rounding error", () => {
  const straight = Array.from({ length: 20 }, (_, i) => ({ x: 0, z: i * 6 }));
  assert.equal(trimPath(straight).length, 20, "a straight road lost samples");

  // Samples a millimetre apart carry no direction, and offsetting by the
  // normal of a zero-length tangent is how the kerb ends up off the map.
  const stuttering = [
    { x: 0, z: 0 }, { x: 0, z: 0.001 }, { x: 0, z: 0.002 },
    { x: 0, z: 6 }, { x: 0, z: 12 },
  ];
  assert.deepEqual(trimPath(stuttering), [{ x: 0, z: 0 }, { x: 0, z: 6 }, { x: 0, z: 12 }]);

  // A right-angle turn inside the look-ahead is cut at the corner rather
  // than drawn folding back across the car.
  const corner = [];
  for (let i = 0; i <= 10; i++) corner.push({ x: 0, z: i * 5 });
  for (let i = 1; i <= 10; i++) corner.push({ x: i * 5, z: 50 });
  const cut = trimPath(corner, 55);
  assert.ok(cut.length < corner.length, "the corner was not cut");
  assert.ok(cut.every((p) => p.x < 20), `the trimmed path still reached x=${cut[cut.length - 1].x}`);
  // And it keeps everything up to the corner, not just the first point.
  assert.ok(cut.length >= 10, `only ${cut.length} samples survived a straight run into a corner`);
});

test("the camera is sized by the width, not by however tall the card is", () => {
  // The card this draws into is tall and narrow. Taking the focal length
  // from the height made a car a hundred and fifty pixels wide in a six
  // hundred pixel panel look three hundred wide in a taller one.
  const shortPanel = camera(600, 400);
  const tallPanel = camera(600, 1200);
  assert.equal(shortPanel.f, tallPanel.f, "the focal length moved with the height");
  const a = project(1, 10, 0, shortPanel);
  const b = project(1, 10, 0, tallPanel);
  assert.ok(Math.abs((a.sx - 300) - (b.sx - 300)) < 1e-9, "the same car came out two widths");

  // A taller panel shows more road rather than the same road lower down: the
  // car stays at the same fraction of the way down either frame.
  const carIn = (cam) => project(0, 11, 0, cam).sy / cam.height;
  assert.ok(Math.abs(carIn(shortPanel) - 0.76) < 0.01, `car at ${carIn(shortPanel)} in a short panel`);
  assert.ok(Math.abs(carIn(tallPanel) - 0.76) < 0.01, `car at ${carIn(tallPanel)} in a tall one`);
  // Both frames are composed the same way -- same horizon line as a fraction
  // of the frame -- and the taller one simply holds more road between the
  // horizon and the car.
  assert.ok(Math.abs(tallPanel.horizon / tallPanel.height - shortPanel.horizon / shortPanel.height) < 0.01,
    "the two panels composed differently");
  const band = (cam) => project(0, 11, 0, cam).sy - cam.horizon;
  assert.ok(band(tallPanel) > band(shortPanel) * 2.5,
    `the tall panel held ${band(tallPanel)}px of road against ${band(shortPanel)}px`);
  // The camera climbs to do it, which is what a longer run of road needs.
  assert.ok(tallPanel.eye > shortPanel.eye);
});
