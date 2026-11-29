// Where things sit in the world, and how much of it the camera can see.
//
// Kept apart from three.js so the arithmetic that decides whether the board
// fits on a phone can be tested without a browser. Getting a camera frustum
// wrong is quiet: nothing throws, the board is just half off the screen.

import { COLS, ROWS } from "./sim.mjs";

/** World units per board cell. Everything else is expressed in these. */
export const CELL = 1;

/** How far the camera leans back from straight down, in radians. */
export const TILT = Math.PI / 3.1; // 58 degrees, leaning back far enough that
                                   // the board reads as ground rather than a grid

/** The tallest thing standing on the board, for framing. */
const CONTENT_HEIGHT = 1.2;

/** Default margin round the board, as a multiplier. */
const PAD = 1.06;

/**
 * Centre of a cell in world space.
 *
 * Row 0 is the far bank, so rows run into the screen as z decreases, and the
 * start kerb at the bottom of the board has the largest z. Columns run left to
 * right as x increases.
 */
export function cellToWorld(row, col) {
  return {
    x: (col - (COLS - 1) / 2) * CELL,
    z: (row - (ROWS - 1) / 2) * CELL,
  };
}

/** The z of a whole lane, which is all one row. */
export function laneZ(row) {
  return (row - (ROWS - 1) / 2) * CELL;
}

export function boardExtent() {
  return { width: COLS * CELL, depth: ROWS * CELL };
}

/**
 * An orthographic frustum that holds the whole board at a given viewport
 * aspect, leaning back by TILT.
 *
 * A tilted board is foreshortened: its depth takes up only `depth·cos(tilt)`
 * of the screen's height, while anything standing on it leans into
 * `height·sin(tilt)` more. Fit both, then grow whichever side is short until
 * the frustum matches the viewport's aspect, because an orthographic camera
 * whose aspect disagrees with its canvas stretches everything in it.
 */
export function fitOrtho(aspect, pad = PAD) {
  const { width, depth } = boardExtent();
  const needW = width * pad;
  const needH = (depth * Math.cos(TILT) + CONTENT_HEIGHT * Math.sin(TILT)) * pad;

  let halfW = needW / 2;
  let halfH = needH / 2;
  if (halfW / halfH < aspect) halfW = halfH * aspect;
  else halfH = halfW / aspect;

  return { halfW, halfH };
}

fitOrtho.PAD = PAD;
