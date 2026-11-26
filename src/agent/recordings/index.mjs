// The recorded runs the page falls back to.
//
// Each file is the event log of a real run of this code, written by
// `npm run record`. Replaying one calls no model and no tools, so it works with
// no key, no network and a capped day.
//
// The three files in this folder were recorded against the scripted stand in,
// because there was no API key on the machine that built this. Their `live`
// field says so and the page labels them accordingly. Running
// `npm run record -- --live` with a key in place overwrites these same three
// names with recordings of the real model, and nothing else has to change.
//
// The imports are static so webpack bundles them, and this module is loaded
// with a dynamic import so they land in their own chunk rather than in the main
// bundle.

import profitable from "./profitable.json";
import cheapest from "./cheapest.json";
import impossible from "./impossible.json";

/** `match` is the keywords in a goal that choose this recording. */
export const RECORDINGS = [
  {
    id: "profitable",
    title: "Most profitable target",
    match: ["most profitable", "profitable", "water"],
    ...profitable,
  },
  {
    id: "cheapest",
    title: "Cheapest round trip",
    match: ["cheapest", "cheap"],
    ...cheapest,
  },
  {
    id: "impossible",
    title: "Ten thousand tons",
    match: ["10,000", "10000", "ten thousand"],
    ...impossible,
  },
];
