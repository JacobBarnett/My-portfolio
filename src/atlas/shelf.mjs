// Propellers you could actually buy, with coefficients marked by where they
// came from.
//
// `prop.mjs` deliberately invents no coefficients, because a thrust
// coefficient belongs to a specific blade and not to a printed size. But a
// design tool has to start somewhere, so this is that somewhere, with the
// provenance attached to every entry rather than implied by its presence in
// a table.
//
//   measured   inferred from a published test. One entry qualifies.
//   estimated  a typical value for the class. Useful for ranking candidates
//              against each other, not for quoting an absolute thrust.
//
// The distinction is load bearing. Ranking two propellers by estimated
// coefficients is reasonable, because the errors largely cancel. Telling
// somebody their aircraft will hover is not.

import { cqFromCt, propeller } from "./prop.mjs";

/** Assumed figure of merit for estimated entries. Stated, never buried. */
export const ASSUMED_FM = 0.6;

const entry = ({ diameter_in, pitch_in, blades, ct, fm = ASSUMED_FM, provenance, source }) => ({
  ...propeller({ diameter_in, pitch_in, blades }),
  ct,
  cq: cqFromCt(ct, fm),
  fm,
  provenance,
  source,
});

/**
 * The shelf.
 *
 * The 10x5x3 is the only entry standing on a measurement: its coefficient is
 * what Atlas's own published thrust and RPM imply, which also makes it the
 * only propeller here that can be checked.
 */
export const PROPS = [
  entry({
    diameter_in: 5, pitch_in: 4.5, blades: 2, ct: 0.11,
    provenance: "estimated", source: "typical static Ct for a 5-inch two-blade",
  }),
  entry({
    diameter_in: 5, pitch_in: 4.3, blades: 3, ct: 0.15,
    provenance: "estimated", source: "typical static Ct for a 5-inch three-blade",
  }),
  entry({
    diameter_in: 6, pitch_in: 4, blades: 2, ct: 0.11,
    provenance: "estimated", source: "typical static Ct for a 6-inch two-blade",
  }),
  entry({
    diameter_in: 7, pitch_in: 4, blades: 2, ct: 0.105,
    provenance: "estimated", source: "typical static Ct for a 7-inch two-blade",
  }),
  entry({
    diameter_in: 8, pitch_in: 4.5, blades: 2, ct: 0.10,
    provenance: "estimated", source: "typical static Ct for an 8-inch two-blade",
  }),
  entry({
    diameter_in: 10, pitch_in: 5, blades: 3, ct: 0.17245, fm: 0.604,
    provenance: "measured",
    source: "inferred from Atlas's published 3115 run: 4.425 kgf at 13,329 RPM",
  }),
  entry({
    diameter_in: 12, pitch_in: 6, blades: 2, ct: 0.10,
    provenance: "estimated", source: "typical static Ct for a 12-inch two-blade",
  }),
  entry({
    diameter_in: 15, pitch_in: 5, blades: 2, ct: 0.095,
    provenance: "estimated", source: "typical static Ct for a 15-inch two-blade",
  }),
];

/** Find one by its printed label, for example "10x5x3". */
export const propByLabel = (label) => PROPS.find((p) => p.label === label) ?? null;

/** Only the entries standing on a real measurement. */
export const measuredProps = () => PROPS.filter((p) => p.provenance === "measured");

/**
 * Propellers worth trying on a given motor.
 *
 * Frame size is a decent proxy for how much propeller a motor can turn, and
 * trying a 15-inch propeller on a 2206.5 wastes a search slot on an answer
 * everybody already knows.
 */
export function propsFor(motorId) {
  const bands = {
    "2206.5": [4, 7],
    3115: [7, 12],
    4112: [10, 16],
  };
  const [min, max] = bands[motorId] ?? [0, 99];
  return PROPS.filter((p) => p.diameter_in >= min && p.diameter_in <= max);
}
