// The motor as a robot joint, in longitudinal section.
//
// A section rather than an outside view, because the whole argument is about
// what happens inside: where the heat is made, what it has to get through to
// leave, and how much gearbox sits between the windings and the load. Cut
// material is hatched, the centreline is dash-dot, and the parts that are
// Atlas's are drawn to Atlas's dimensions.
//
// Two stages, not one. The sun gear has to be bored for the shaft and the
// ring has to fit inside the frame, which together cap one planetary stage
// at about five and a half to one on this motor — so the reduction a held
// joint needs is a two-stage actuator whichever limit you size it from.
// `planetary()` works that out; this only draws it.

import { geometryOf } from "../anatomy.mjs";
import { SERIES } from "./Charts.jsx";

/**
 * The motor, and only the motor, wears the heat colour. `joint.mjs` models
 * the motor; the gearbox, the housing and the output are drawn in neutral
 * ink because nothing here computes a temperature for them.
 */
const HEAT = SERIES.current;
const HEAT_VAR = "var(--ab-heat)";

const VB_W = 460;
const VB_H = 364;
/** Axial length of the whole module, in millimetres. */
const LEN = 80;
const S = 352 / LEN;
const X0 = (VB_W - LEN * S) / 2;
const CY = 182;

/** Axial millimetres to x, radial millimetres to y. */
const ax = (v) => X0 + v * S;
const ry = (v) => CY - v * S;

/** A part of the section and its mirror image below the centreline. */
function Ring({ from, to, inner, outer, ...props }) {
  const x = ax(from);
  const w = (to - from) * S;
  const h = (outer - inner) * S;
  return (
    <>
      <rect x={x} y={ry(outer)} width={w} height={h} {...props} />
      <rect x={x} y={ry(-inner)} width={w} height={h} {...props} />
    </>
  );
}

/** Tooth marks along a gear's outside diameter, so it reads as a gear. */
function Teeth({ from, to, at, count = 9, size = 1.3, flip = false }) {
  const step = (to - from) / count;
  const marks = [];
  for (let i = 0; i < count; i++) {
    const x = ax(from + step * (i + 0.5));
    for (const side of [1, -1]) {
      const base = ry(side * at);
      const tip = base + (flip ? -side : side) * -size * S;
      marks.push(
        <line
          key={`${i}-${side}`}
          x1={x - step * S * 0.26}
          x2={x + step * S * 0.26}
          y1={tip}
          y2={tip}
          stroke="currentColor"
          strokeOpacity="0.7"
          strokeWidth="1.4"
        />,
      );
    }
  }
  return <g>{marks}</g>;
}

export default function Actuator({ motor, gear, ratio, stages, note = null, heatColor = HEAT }) {
  // Radii in millimetres, from the published frame outward.
  const shaft = motor.shaft_diameter_mm / 2;
  const stator = motor.stator_diameter_mm / 2;
  const bell = motor.diameter_mm / 2;
  const house = bell + 2.8;
  // The air gap, magnet, back iron and bell wall come from the same derived
  // split the 3D motor is built from, which has its own test asserting the
  // four of them add back up to the published clearance. Drawing this
  // section to its own invented proportions would let the two disagree.
  const g = geometryOf(motor);
  const sun = gear.sun_min_mm / 2;
  const planet = gear.planet_mm / 2;
  const ringIn = gear.ring_max_mm / 2;
  const carrier = sun + planet;

  // Axial stations.
  const enc = [4, 9];
  const mot = [11, 11 + motor.height_mm];
  const s1 = [mot[1] + 1.5, mot[1] + 12.5];
  const s2 = [s1[1] + 1.5, s1[1] + 12.5];
  const out = [s2[1] + 1.5, LEN - 1.5];

  const rows = [
    { k: "motor", label: `Pathfinder ${motor.id}`, v: `Ø${motor.diameter_mm} mm, ${motor.height_mm} mm` },
    { k: "stator", label: "Stator, where the heat is", v: `Ø${motor.stator_diameter_mm} mm, ${motor.stator_stack_mm} mm stack` },
    { k: "gap", label: "Air gap it has to cross", v: `${g.gap.toFixed(2)} mm, then magnet, iron and bell` },
    { k: "gear", label: `${stages}-stage planetary`, v: `${ratio.toFixed(1)}:1 overall` },
    { k: "sun", label: "Sun, bored for the shaft", v: `Ø${gear.sun_min_mm} mm on a Ø${motor.shaft_diameter_mm} mm shaft` },
    { k: "ring", label: "Ring, inside the frame", v: `Ø${gear.ring_max_mm} mm, ${gear.stage_max.toFixed(1)}:1 a stage` },
    { k: "enc", label: "Encoder", v: "On the rotor, not the output" },
  ];

  return (
    <figure className="ab-figure ab-act" style={{ "--ab-heat": heatColor }}>
      <svg
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        className="ab-act-svg"
        role="img"
        aria-label={
          `Longitudinal section of a quasi-direct-drive actuator built around the Atlas ` +
          `Pathfinder ${motor.id}. From the back: a rotor encoder, then the motor at ` +
          `Ø${motor.diameter_mm} mm with its ${motor.stator_diameter_mm} mm stator, then ${stages} ` +
          `planetary stages giving ${ratio.toFixed(1)} to 1 overall, then the output flange. One ` +
          `stage is capped at ${gear.stage_max.toFixed(1)} to 1 because the sun gear has to be bored ` +
          `for the ${motor.shaft_diameter_mm} mm shaft, which is why there are two.`
        }
      >
        <defs>
          <pattern id="ab-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="7" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1" />
          </pattern>
          <pattern id="ab-hatch-heat" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke={HEAT_VAR} strokeOpacity="0.85" strokeWidth="1.6" />
          </pattern>
        </defs>

        {/* Housing shell, drawn first so everything sits inside it. */}
        <Ring from={enc[0]} to={LEN - 1} inner={house - 2.4} outer={house} fill="currentColor" fillOpacity="0.5" />
        <line
          x1={ax(enc[0])}
          x2={ax(enc[0])}
          y1={ry(house)}
          y2={ry(-house)}
          stroke="currentColor"
          strokeOpacity="0.5"
          strokeWidth={2.4 * S}
        />

        {/* Encoder: a magnet on the rotor shaft and a board behind it. The
            placement is the honest one for this architecture — it reads the
            motor, so the gearbox's backlash is outside the loop. */}
        <rect x={ax(enc[0]) + 2} y={ry(13)} width={2.2 * S} height={26 * S} fill="currentColor" fillOpacity="0.42" />
        <Ring from={enc[0] + 3} to={enc[1]} inner={0} outer={4} fill="currentColor" fillOpacity="0.62" />

        {/* Shaft, running from the encoder through the motor into the first
            sun gear. */}
        <rect
          x={ax(enc[0] + 3)}
          y={ry(shaft)}
          width={(s1[1] - enc[0] - 3) * S}
          height={shaft * 2 * S}
          fill="currentColor"
          fillOpacity="0.62"
        />

        {/* Stator: hatched in the heat colour, because this is the one part
            of the assembly that makes the problem. */}
        <Ring from={mot[0] + 2} to={mot[1] - 2} inner={7} outer={stator} fill="url(#ab-hatch-heat)" />
        <Ring
          from={mot[0] + 2}
          to={mot[1] - 2}
          inner={7}
          outer={stator}
          fill="none"
          stroke={HEAT_VAR}
          strokeOpacity="0.9"
          strokeWidth="1.2"
        />

        {/* Rotor: magnets, back iron and the bell wall, at the split the
            anatomy module derives from the published diameters. */}
        <Ring from={mot[0]} to={mot[1]} inner={g.magIn} outer={g.magOut} fill="currentColor" fillOpacity="0.62" />
        <Ring from={mot[0]} to={mot[1]} inner={g.magOut} outer={g.magOut + g.ironT} fill="currentColor" fillOpacity="0.4" />
        <Ring from={mot[0] - 1.2} to={mot[1]} inner={g.magOut + g.ironT} outer={bell} fill="url(#ab-hatch)" />
        <Ring
          from={mot[0] - 1.2}
          to={mot[1]}
          inner={g.magOut + g.ironT}
          outer={bell}
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.65"
          strokeWidth="1"
        />
        {/* The bell's closed end, which is what the propeller or the sun
            gear is actually driven by. */}
        <Ring from={mot[0] - 1.2} to={mot[0]} inner={shaft} outer={bell} fill="url(#ab-hatch)" />

        {/* Two planetary stages. In a longitudinal section a gear is its face
            width, so each one is a band with teeth on its outside. */}
        {[s1, s2].map((st, i) => (
          <g key={`stage-${i}`}>
            {/* Ring gear, fixed to the housing. */}
            <Ring from={st[0]} to={st[1]} inner={ringIn} outer={ringIn + 3} fill="url(#ab-hatch)" />
            <Ring
              from={st[0]}
              to={st[1]}
              inner={ringIn}
              outer={ringIn + 3}
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.65"
              strokeWidth="1"
            />
            <Teeth from={st[0]} to={st[1]} at={ringIn} flip />

            {/* Planets, on the carrier. */}
            <Ring
              from={st[0] + 0.8}
              to={st[1] - 0.8}
              inner={carrier - planet}
              outer={carrier + planet}
              fill="currentColor"
              fillOpacity="0.4"
              stroke="currentColor"
              strokeOpacity="0.65"
              strokeWidth="1"
            />
            <Teeth from={st[0] + 0.8} to={st[1] - 0.8} at={carrier + planet} />
            <Teeth from={st[0] + 0.8} to={st[1] - 0.8} at={carrier - planet} flip />
            <Ring
              from={st[0] - 0.4}
              to={st[1] + 0.4}
              inner={carrier - 1.6}
              outer={carrier + 1.6}
              fill="currentColor"
              fillOpacity="0.72"
            />

            {/* Sun, bored for whatever shaft drives it. */}
            <rect
              x={ax(st[0] + 0.8)}
              y={ry(sun)}
              width={(st[1] - st[0] - 1.6) * S}
              height={sun * 2 * S}
              fill="currentColor"
              fillOpacity="0.58"
            />
            <Teeth from={st[0] + 0.8} to={st[1] - 0.8} at={sun} flip />

            {/* Carrier plate, taking the planets' orbit out to the next sun
                or to the output. */}
            <rect
              x={ax(st[1] - 0.8)}
              y={ry(carrier + planet)}
              width={2.2 * S}
              height={(carrier + planet) * 2 * S}
              fill="currentColor"
              fillOpacity="0.45"
            />
          </g>
        ))}

        {/* Intermediate shaft from carrier one into sun two. */}
        <rect
          x={ax(s1[1])}
          y={ry(sun)}
          width={(s2[0] - s1[1] + 1) * S}
          height={sun * 2 * S}
          fill="currentColor"
          fillOpacity="0.55"
        />

        {/* Output flange and its bearing. */}
        <Ring from={out[0]} to={out[1]} inner={0} outer={16} fill="currentColor" fillOpacity="0.5" />
        <Ring
          from={out[0]}
          to={out[1]}
          inner={0}
          outer={16}
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.72"
          strokeWidth="1.2"
        />
        <Ring from={out[0] - 1.5} to={out[0] + 3} inner={17} outer={house - 3} fill="currentColor" fillOpacity="0.62" />

        {/* Centreline, dash-dot, which is what says this is a section. */}
        <line
          x1={ax(-1)}
          x2={ax(LEN + 1)}
          y1={CY}
          y2={CY}
          stroke="currentColor"
          strokeOpacity="0.55"
          strokeWidth="1"
          strokeDasharray="14 4 2 4"
        />

        {/* Where the heat is made and where it has to get out. */}
        <g>
          <line
            x1={ax((mot[0] + mot[1]) / 2)}
            x2={ax((mot[0] + mot[1]) / 2)}
            y1={ry(stator - 4)}
            y2={ry(house + 7)}
            stroke={HEAT_VAR}
            strokeOpacity="0.75"
            strokeWidth="1"
          />
          <text
            x={ax((mot[0] + mot[1]) / 2)}
            y={ry(house + 9)}
            textAnchor="middle"
            className="ab-det"
            fill={HEAT_VAR}
          >
            every watt, here
          </text>
        </g>
        <g>
          <line
            x1={ax(out[1] - 2)}
            x2={ax(out[1] - 2)}
            y1={ry(-16)}
            y2={ry(-house - 6)}
            stroke="currentColor"
            strokeOpacity="0.6"
            strokeWidth="1"
          />
          <text
            x={ax(out[1] - 2)}
            y={ry(-house - 8)}
            textAnchor="middle"
            className="ab-det"
            fill="currentColor"
            fillOpacity="0.8"
          >
            output
          </text>
        </g>
      </svg>

      <dl className="ab-act-key">
        {rows.map((r) => (
          <div key={r.k} className="ab-air-row ab-act-row">
            <dt>{r.label}</dt>
            <dd>{r.v}</dd>
          </div>
        ))}
      </dl>

      <figcaption>
        {note ??
          `A quasi-direct-drive actuator around the ${motor.id}, in section. The stator is hatched ` +
            `because at a standstill it is where all of the electrical power ends up, and it has the ` +
            `air gap, the rotor and the housing between it and the outside. Two stages rather than ` +
            `one because the sun gear has to be bored for a ${motor.shaft_diameter_mm} mm shaft, ` +
            `which caps a single stage at ${gear.stage_max.toFixed(1)}:1.`}
      </figcaption>
    </figure>
  );
}
