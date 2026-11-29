import test from "node:test";
import assert from "node:assert/strict";
import { COLS, ROWS } from "./sim.mjs";
import { CELL, TILT, cellToWorld, boardExtent, fitOrtho, laneZ } from "./layout.mjs";

test("the board is centred on the origin", () => {
  const a = cellToWorld(0, 0);
  const b = cellToWorld(ROWS - 1, COLS - 1);
  assert.ok(Math.abs(a.x + b.x) < 1e-9, "not centred across");
  assert.ok(Math.abs(a.z + b.z) < 1e-9, "not centred along");
});

test("rows run away from the camera and columns run across", () => {
  // Row 0 is the far bank, so it must sit further from the viewer than the
  // start kerb. Getting this backwards renders the whole game upside down.
  assert.ok(cellToWorld(0, 4).z < cellToWorld(ROWS - 1, 4).z, "the goal is not at the far end");
  assert.ok(cellToWorld(6, 0).x < cellToWorld(6, COLS - 1).x, "columns run the wrong way");
  assert.equal(cellToWorld(6, 3).z, cellToWorld(6, 8).z, "a row is not level");
  assert.equal(laneZ(6), cellToWorld(6, 0).z);
});

test("neighbouring cells are exactly one cell apart", () => {
  const a = cellToWorld(5, 5);
  assert.ok(Math.abs(cellToWorld(5, 6).x - a.x - CELL) < 1e-9);
  assert.ok(Math.abs(cellToWorld(4, 5).z - a.z + CELL) < 1e-9);
});

test("the board's extent covers every cell", () => {
  const { width, depth } = boardExtent();
  assert.equal(width, COLS * CELL);
  assert.equal(depth, ROWS * CELL);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const p = cellToWorld(r, c);
      assert.ok(Math.abs(p.x) <= width / 2 + 1e-9, `cell ${r},${c} is outside across`);
      assert.ok(Math.abs(p.z) <= depth / 2 + 1e-9, `cell ${r},${c} is outside along`);
    }
  }
});

test("the whole board fits in frame at any shape of viewport", () => {
  const { width, depth } = boardExtent();
  // A tilted board is shorter on screen than it is on the ground, and its
  // contents are tall enough to lean into the top of the frame.
  const needH = depth * Math.cos(TILT) + 1.2 * Math.sin(TILT);
  for (const aspect of [0.45, 0.6, 1, 1.4, 2.2, 3.4]) {
    const f = fitOrtho(aspect);
    assert.ok(Math.abs(f.halfW / f.halfH - aspect) < 1e-6, `aspect ${aspect} was not honoured`);
    assert.ok(f.halfW * 2 >= width, `aspect ${aspect}: board is ${width} wide, frame only ${f.halfW * 2}`);
    assert.ok(f.halfH * 2 >= needH, `aspect ${aspect}: board needs ${needH}, frame only ${f.halfH * 2}`);
  }
});

test("a narrow viewport is framed by its width, a wide one by its height", () => {
  // On a phone held upright the limit is how wide the road is; on a laptop it
  // is how far away the far bank is. If that is the wrong way round the board
  // either overflows or floats in a sea of margin.
  const tall = fitOrtho(0.5);
  const wide = fitOrtho(2.5);
  const { width } = boardExtent();
  assert.ok(Math.abs(tall.halfW * 2 - width * fitOrtho.PAD) < 1e-6, "portrait was not width-limited");
  assert.ok(wide.halfW * 2 > width * fitOrtho.PAD, "landscape should have width to spare");
});

test("padding leaves a margin and never shrinks the frame", () => {
  const { width } = boardExtent();
  assert.ok(fitOrtho(0.5).halfW * 2 > width, "no margin at all");
  assert.ok(fitOrtho(1, 1.4).halfW > fitOrtho(1, 1.0).halfW, "more padding did not zoom out");
});
