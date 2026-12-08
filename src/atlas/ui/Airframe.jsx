// The aircraft the motor is bolted to, drawn from the same numbers that fly it.
//
// A plan view in the draughting sense rather than an illustration: everything
// is at one scale, parts hidden beneath other parts are drawn as dashed
// hidden lines the way a real frame drawing does it, and no dimension is
// invented at the drawing stage. The arms are as long as the propellers force
// them to be. The motors are the catalogue's diameter. The bolt circle under
// each one is Atlas's published M3 pattern at its published spacing.
//
// Two things in here are claims about how a quadcopter works rather than
// about how one looks:
//
//   The propellers alternate direction around the frame. Diagonally opposite
//   ones turn the same way and adjacent ones turn opposite, which is what
//   cancels the yaw torque. An aircraft built any other way rotates on the
//   spot, so the arrows come from `mount.spin` and are not chosen per motor.
//
//   The weight is a parts list that adds up. The one line Atlas supplies is
//   marked published and the rest are marked typical, because the all-up
//   weight is the input that most moves every number further down the page
//   and it should not be a round figure somebody liked the look of.
//
// The labels are HTML beside the drawing rather than text inside it, for one
// practical reason: an SVG scales as a whole, so text set at a readable size
// on a laptop is six pixels on a phone.

import { SERIES } from "./Charts.jsx";

/**
 * The motors, and only the motors, wear the heat colour.
 *
 * Read through a custom property so the thermal view can repaint every
 * motor in the drawing, including the one in the mount detail, without
 * threading a colour through each sub-component. The frame, the arms and
 * the propellers keep the page's neutral ink in both modes, and that is a
 * claim rather than a default: `mission.mjs` models the motors and nothing
 * else, so nothing else is entitled to a temperature colour.
 */
const HEAT = SERIES.current;
const HEAT_VAR = "var(--ab-heat)";

const VB = 460;
const C = VB / 2;
/** Half the drawing's own bounding box, in millimetres: a mount plus a disc. */
const half = (l) => Math.abs(l.mounts[0].x) + l.prop_mm / 2;

const pt = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
const fix = (p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;

/**
 * Chord along a propeller blade, as a fraction of its widest point.
 *
 * Narrow at the root where the blade is all structure, widest a little past
 * half radius, tapering away at the tip. This is the shape of a real small
 * propeller rather than a measurement of one, which is why nothing downstream
 * reads it: the thrust model uses a coefficient, not a planform.
 */
const chordAt = (t) => Math.pow(Math.sin(Math.PI * (0.18 + 0.7 * t)), 0.7);

/** How far the tip trails the root, in radians. Small props sweep a little. */
const SWEEP = 0.2;

function bladePath({ cx, cy, hubR, tipR, chordMax, spin, phase, steps = 18 }) {
  const lead = [];
  const trail = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = hubR + t * (tipR - hubR);
    const halfAng = chordMax * chordAt(t) / 2 / r;
    // Swept back against the direction of travel, like every propeller that
    // has to be quiet.
    const phi = phase - spin * SWEEP * Math.pow(t, 1.5);
    lead.push(pt(cx, cy, r, phi + spin * halfAng));
    trail.push(pt(cx, cy, r, phi - spin * halfAng));
  }
  // A rounded tip rather than a chopped one: the blade still has about a
  // quarter of its chord out there and a straight cut across it looks like
  // a broken propeller.
  const tipR2 = (chordMax * chordAt(1)) / 2;
  return (
    `M${lead.map(fix).join("L")}` +
    `A${tipR2.toFixed(2)},${tipR2.toFixed(2)} 0 0 ${spin > 0 ? 0 : 1} ${fix(trail[trail.length - 1])}` +
    `L${trail.reverse().slice(1).map(fix).join("L")}Z`
  );
}

/** A tapered carbon arm with a rounded pad at the motor end. */
function armPath({ cx, cy, angle, from, to, rootW, tipW }) {
  const n = angle + Math.PI / 2;
  const root = pt(cx, cy, from, angle);
  const tip = pt(cx, cy, to, angle);
  const off = (p, w, s) => [p[0] + s * (w / 2) * Math.cos(n), p[1] + s * (w / 2) * Math.sin(n)];
  return (
    `M${fix(off(root, rootW, 1))}` +
    `L${fix(off(tip, tipW, 1))}` +
    `A${(tipW / 2).toFixed(2)},${(tipW / 2).toFixed(2)} 0 0 0 ${fix(off(tip, tipW, -1))}` +
    `L${fix(off(root, rootW, -1))}Z`
  );
}

/** A curved arrow showing which way a propeller turns. */
function spinArrow({ cx, cy, r, spin, span = 1.6 }) {
  const a0 = -Math.PI / 2 - (spin * span) / 2;
  const a1 = -Math.PI / 2 + (spin * span) / 2;
  const head = pt(cx, cy, r, a1);
  const back = a1 - spin * 0.3;
  return {
    arc: `M${fix(pt(cx, cy, r, a0))}A${r.toFixed(2)},${r.toFixed(2)} 0 0 ${
      spin > 0 ? 1 : 0
    } ${fix(head)}`,
    tip: `M${fix(head)}L${fix(pt(cx, cy, r * 1.07, back))}L${fix(pt(cx, cy, r * 0.93, back))}Z`,
  };
}

/** The detail view's own box, and how many pixels a millimetre gets in it. */
const DET_W = 460;
const DET_H = 220;
const DET_MM = 3.6;

/**
 * How the motor actually bolts on, at four times the plan's scale.
 *
 * A front elevation of the whole aircraft was the obvious second view and it
 * was the wrong one: a quadcopter seen from the front is a thin bar, and
 * drawing it at the plan's scale buys a strip nobody can read. A detail of
 * one installation is the view that carries information, and it happens to
 * be the view where every dimension is one Atlas publishes: the body
 * diameter and height, the M3 bolt circle the arm has to be drilled for, and
 * the M5 thread the propeller nut runs on.
 *
 * The arm is the only part of this drawn from a typical build rather than a
 * published number, and it is the only part not dimensioned.
 */
function MountDetail({ layout, motorName }) {
  const d = (v) => v * DET_MM;
  const cx = DET_W / 2;
  const armUnder = 150;
  const armTop = armUnder - d(layout.stack.arm_t);
  const baseTop = armTop - d(layout.base_h_mm);
  const bellTop = armTop - d(layout.motor_h_mm);
  const motorW = d(layout.motor_mm);
  const hubH = d(layout.stack.hub_h);
  const nutH = d(layout.stack.nut_h);
  const hubTop = bellTop - hubH;
  const nutTop = hubTop - nutH;
  // The published exposed shaft is a propeller hub, a nut, and whatever
  // thread is left. Deriving the shaft's top from the parts on it rather
  // than drawing it to length is what makes the fit visible instead of
  // coincidental, and a test asserts the leftover is not negative.
  const shaftTop = nutTop - d(layout.shaft_len_mm - layout.stack.hub_h - layout.stack.nut_h);
  const boltX = d(layout.mount_spacing_mm / 2);

  const dim = { stroke: "currentColor", strokeOpacity: 0.72, strokeWidth: 1 };

  return (
    <svg
      viewBox={`0 0 ${DET_W} ${DET_H}`}
      className="ab-air-elev"
      role="img"
      aria-label={
        `Detail of one motor installation at four times the plan's scale. The ${motorName} is ` +
        `${layout.motor_mm} mm across and ${layout.motor_h_mm} mm tall, including a ` +
        `${layout.base_h_mm} mm base, bolted through the arm on a ${layout.mount_spacing_mm} mm ` +
        `${layout.mount_thread} pattern, with the propeller held on the shaft's ` +
        `${layout.shaft_thread} thread and three phase leads running out of the base and down ` +
        `through the arm.`
      }
    >
      {/* The propeller, broken off either side because it is 178 mm long and
          this view is 128 mm wide. */}
      <path
        d={
          `M${cx - d(14)},${hubTop + d(1)} L74,${hubTop + d(1.6)} l-7,-4 l-7,8 l-7,-4 ` +
          `L60,${hubTop + d(4.2)} L${cx - d(14)},${hubTop + d(4.6)} Z`
        }
        fill="currentColor"
        fillOpacity="0.3"
        stroke="currentColor"
        strokeOpacity="0.5"
        strokeWidth="1"
      />
      <path
        d={
          `M${cx + d(14)},${hubTop + d(1)} L${DET_W - 74},${hubTop + d(1.6)} l7,-4 l7,8 l7,-4 ` +
          `L${DET_W - 60},${hubTop + d(4.2)} L${cx + d(14)},${hubTop + d(4.6)} Z`
        }
        fill="currentColor"
        fillOpacity="0.3"
        stroke="currentColor"
        strokeOpacity="0.5"
        strokeWidth="1"
      />

      {/* Arm, in section. */}
      <rect x={34} y={armTop} width={DET_W - 68} height={armUnder - armTop} fill="currentColor" fillOpacity="0.34" />
      <line x1={34} x2={DET_W - 68 + 34} y1={armTop} y2={armTop} stroke="currentColor" strokeOpacity="0.6" strokeWidth="1" />

      {/* The two bolts, heads under the arm, threading up into the base. */}
      {[-1, 1].map((k) => (
        <g key={`bolt-${k}`} fill="currentColor" fillOpacity="0.72">
          <rect x={cx + k * boltX - d(1.5)} y={baseTop + d(1)} width={d(3)} height={armUnder - baseTop - d(1)} />
          <rect x={cx + k * boltX - d(3)} y={armUnder} width={d(6)} height={d(2.4)} rx={d(0.6)} />
        </g>
      ))}

      {/* Motor: published base, then the bell. */}
      <rect x={cx - motorW / 2} y={baseTop} width={motorW} height={armTop - baseTop} fill={HEAT_VAR} fillOpacity="0.55" />
      <rect
        x={cx - motorW / 2}
        y={bellTop}
        width={motorW}
        height={baseTop - bellTop}
        rx={d(2)}
        fill={HEAT_VAR}
        fillOpacity="0.95"
      />
      {/* Bell vents, seen edge on. */}
      {[-1, 0, 1].map((k) => (
        <rect
          key={`vent-${k}`}
          x={cx + k * d(8) - d(1.6)}
          y={bellTop + d(3)}
          width={d(3.2)}
          height={d(7)}
          rx={d(1.6)}
          fill="#141617"
          fillOpacity="0.3"
        />
      ))}

      {/* Shaft, propeller hub and the nut on the published thread. */}
      <rect x={cx - d(2.5)} y={shaftTop} width={d(5)} height={bellTop - shaftTop} fill="currentColor" fillOpacity="0.62" />
      <rect x={cx - d(7)} y={hubTop} width={d(14)} height={hubH} rx={d(1)} fill="currentColor" fillOpacity="0.5" />
      <rect x={cx - d(4.5)} y={nutTop} width={d(9)} height={nutH} fill="currentColor" fillOpacity="0.78" />

      {/* The three phase leads, out of the base and down through a slot in
          the arm. Atlas's resistance figure includes them, so they are not
          an accessory. */}
      <g stroke="currentColor" strokeOpacity="0.6" strokeWidth={d(1.1)} fill="none" strokeLinecap="round">
        {[-1, 0, 1].map((k) => (
          <path
            key={`lead-${k}`}
            d={
              `M${cx + motorW / 2 - d(5) + k * d(3)},${baseTop + d(1)} ` +
              `L${cx + motorW / 2 + d(6) + k * d(3)},${baseTop + d(1)} ` +
              `Q${cx + motorW / 2 + d(11) + k * d(3)},${baseTop + d(1)} ` +
              `${cx + motorW / 2 + d(11) + k * d(3)},${armTop + d(2)} ` +
              `L${cx + motorW / 2 + d(11) + k * d(3)},${armUnder - d(0.5)}`
            }
          />
        ))}
      </g>

      {/* Dimensions. Everything called out here is Atlas's own number. */}
      <g {...dim}>
        <line x1={cx - motorW / 2 - d(14)} x2={cx - motorW / 2 - d(14)} y1={bellTop} y2={armTop} />
        <line x1={cx - motorW / 2 - d(17)} x2={cx - motorW / 2 - d(11)} y1={bellTop} y2={bellTop} />
        <line x1={cx - motorW / 2 - d(17)} x2={cx - motorW / 2 - d(11)} y1={armTop} y2={armTop} />
        <line x1={cx - boltX} x2={cx - boltX} y1={armUnder + d(4)} y2={armUnder + d(11)} />
        <line x1={cx + boltX} x2={cx + boltX} y1={armUnder + d(4)} y2={armUnder + d(11)} />
        <line x1={cx - boltX} x2={cx + boltX} y1={armUnder + d(9)} y2={armUnder + d(9)} />
        <line x1={cx + motorW / 2} x2={cx + motorW / 2 + d(22)} y1={bellTop + d(6)} y2={bellTop + d(6)} />
        <line x1={cx + d(4.5)} x2={cx + d(30)} y1={nutTop + nutH / 2} y2={nutTop + nutH / 2} />
      </g>
      <g className="ab-det" fill="currentColor" fillOpacity="0.8">
        <text x={cx - motorW / 2 - d(20)} y={(bellTop + armTop) / 2 + 4} textAnchor="end">
          {`${layout.motor_h_mm} mm`}
        </text>
        <text x={cx} y={armUnder + d(17)} textAnchor="middle">
          {`${layout.mount_spacing_mm} mm, ${layout.mount_thread}`}
        </text>
        <text x={cx + motorW / 2 + d(25)} y={bellTop + d(6) + 4}>
          {`Ø${layout.motor_mm} mm`}
        </text>
        <text x={cx + d(33)} y={nutTop + nutH / 2 + 4}>
          {layout.shaft_thread}
        </text>
      </g>
    </svg>
  );
}

export default function Airframe({
  heatColor = HEAT,
  spinning = false,
  spinSeconds = 1,
  layout,
  hoverG,
  motorName,
  propLabel,
  build = null,
  auwG = null,
  note = null,
}) {
  const scale = (VB / 2 - 20) / half(layout);
  const mm = (v) => v * scale;
  const s = layout.stack;

  const propR = mm(layout.prop_mm / 2);
  const motorR = mm(layout.motor_mm / 2);
  const hubR = mm(6);
  const boltR = mm(layout.mount_spacing_mm / 2);
  const mounts = layout.mounts.map((p) => ({ ...p, px: C + mm(p.x), py: C - mm(p.y) }));

  const bodyL = mm(s.body_l);
  const bodyW = mm(s.body_w);
  const ch = mm(11);
  // A chamfered plate, the shape every carbon frame gets cut to.
  const plate = [
    [C - bodyW / 2, C - bodyL / 2 + ch],
    [C - bodyW / 2 + ch, C - bodyL / 2],
    [C + bodyW / 2 - ch, C - bodyL / 2],
    [C + bodyW / 2, C - bodyL / 2 + ch],
    [C + bodyW / 2, C + bodyL / 2 - ch],
    [C + bodyW / 2 - ch, C + bodyL / 2],
    [C - bodyW / 2 + ch, C + bodyL / 2],
    [C - bodyW / 2, C + bodyL / 2 - ch],
  ]
    .map(fix)
    .join(" ");

  const battW = mm(s.battery_w);
  const battL = mm(76);

  const rows = [
    { swatch: "motor", label: motorName, value: `Ø${layout.motor_mm} mm, ${layout.motor_h_mm} mm tall` },
    {
      swatch: "disc",
      label: `${propLabel}, ${layout.blades}-blade`,
      value: `Ø${Math.round(layout.prop_mm)} mm swept`,
    },
    { swatch: "arm", label: "Wheelbase", value: `${Math.round(layout.wheelbase_mm)} mm, motor to motor` },
    { swatch: "gap", label: "Tip clearance", value: `${layout.tip_gap_mm.toFixed(1)} mm between discs` },
    { swatch: "bolt", label: "Motor mount", value: `${layout.mount_spacing_mm} mm, ${layout.mount_thread}` },
    { swatch: "stack", label: "Stack mount", value: `${layout.stack.fc_pattern} mm, the usual square` },
    { swatch: "lead", label: "Phase leads", value: `${layout.stack.phases} per motor, down the arm` },
    { swatch: "spin", label: "Rotation", value: "Adjacent opposed, so yaw cancels" },
  ];

  return (
    <figure className="ab-figure ab-air" style={{ "--ab-heat": heatColor }}>
      <svg
        viewBox={`0 0 ${VB} ${VB}`}
        className="ab-air-svg ab-air-plan"
        role="img"
        aria-label={
          `Plan view of a ${layout.rotors}-rotor aircraft drawn to scale: four ${motorName} motors ` +
          `at the corners of a ${Math.round(layout.wheelbase_mm)} mm wheelbase, each bolted down on ` +
          `its published ${layout.mount_spacing_mm} mm ${layout.mount_thread} pattern and swinging a ` +
          `${layout.blades}-blade ${propLabel} propeller of ${Math.round(layout.prop_mm)} mm diameter, ` +
          `with ${layout.tip_gap_mm.toFixed(1)} mm of clearance between tips. Adjacent propellers turn ` +
          `in opposite directions so the aircraft's yaw torque cancels, and the motors are numbered ` +
          `M1 to M4 in the Betaflight quad-X order an ESC is wired in: one rear-right, two ` +
          `front-right, three rear-left, four front-left. Each motor carries ` +
          `${Math.round(hoverG)} g of thrust at hover.`
        }
      >
        {/* The swept discs. Dashed because the air a propeller moves through
            is not an object, and faint because it is not the subject. */}
        {mounts.map((p, i) => (
          <circle
            key={`disc-${i}`}
            cx={p.px}
            cy={p.py}
            r={propR}
            fill="currentColor"
            fillOpacity="0.03"
            stroke="currentColor"
            strokeOpacity="0.22"
            strokeWidth="1"
            strokeDasharray="4 5"
          />
        ))}

        {/* Arms, tapering from the plate out to a pad just wide enough to
            take the motor's bolt circle. */}
        {mounts.map((p, i) => (
          <path
            key={`arm-${i}`}
            d={armPath({
              cx: C,
              cy: C,
              angle: Math.atan2(p.py - C, p.px - C),
              from: mm(17),
              to: mm(layout.arm_mm),
              rootW: mm(s.arm_root_w),
              tipW: mm(s.arm_tip_w),
            })}
            fill="currentColor"
            fillOpacity="0.4"
          />
        ))}

        {/* Three phase leads per motor, running down the arm into the stack.
            Worth drawing because they are part of what the catalogue is
            quoting: Atlas's winding resistance and motor mass both include
            the lead wires. */}
        {mounts.map((p, i) => {
          const sa = Math.atan2(p.py - C, p.px - C);
          const nx = -Math.sin(sa);
          const ny = Math.cos(sa);
          const from = mm(layout.arm_mm) - mm(7);
          const to = mm(24);
          return (
            <g key={`leads-${i}`} stroke="currentColor" strokeOpacity="0.5" strokeWidth="1">
              {Array.from({ length: s.phases }, (_, k) => {
                const off = (k - (s.phases - 1) / 2) * mm(2.9);
                return (
                  <line
                    key={k}
                    x1={C + from * Math.cos(sa) + off * nx}
                    y1={C + from * Math.sin(sa) + off * ny}
                    x2={C + to * Math.cos(sa) + off * nx}
                    y2={C + to * Math.sin(sa) + off * ny}
                  />
                );
              })}
            </g>
          );
        })}

        {/* The bolts holding each arm to the plate stack. */}
        {mounts.map((p, i) => {
          const sa = Math.atan2(p.py - C, p.px - C);
          return [mm(22), mm(33)].map((r, k) => (
            <circle
              key={`ab-${i}-${k}`}
              cx={C + r * Math.cos(sa)}
              cy={C + r * Math.sin(sa)}
              r={mm(2.2)}
              fill="currentColor"
              fillOpacity="0.62"
            />
          ));
        })}

        <polygon points={plate} fill="#141617" fillOpacity="0.92" />
        <polygon
          points={plate}
          fill="currentColor"
          fillOpacity="0.26"
          stroke="currentColor"
          strokeOpacity="0.62"
          strokeWidth="1.2"
        />

        {/* Hidden detail: the stack under the battery, drawn dashed the way a
            frame drawing shows what another part covers. */}
        <rect
          x={C - mm(16)}
          y={C - mm(16)}
          width={mm(32)}
          height={mm(32)}
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.4"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
        {[
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([kx, ky]) => (
          <circle
            key={`so-${kx}-${ky}`}
            cx={C + kx * mm(15.25)}
            cy={C + ky * mm(15.25)}
            r={mm(2.6)}
            fill="currentColor"
            fillOpacity="0.5"
          />
        ))}

        {/* Battery, strapped across the stack. */}
        <rect
          x={C - battW / 2}
          y={C - battL / 2 + mm(4)}
          width={battW}
          height={battL}
          rx={mm(4)}
          fill="#141617"
          fillOpacity="0.92"
        />
        <rect
          x={C - battW / 2}
          y={C - battL / 2 + mm(4)}
          width={battW}
          height={battL}
          rx={mm(4)}
          fill="currentColor"
          fillOpacity="0.4"
          stroke="currentColor"
          strokeOpacity="0.8"
          strokeWidth="1.2"
        />
        {[-1, 1].map((k) => (
          <rect
            key={`strap-${k}`}
            x={C - battW / 2 - mm(3)}
            y={C + k * mm(19) - mm(4)}
            width={battW + mm(6)}
            height={mm(8)}
            fill="#141617"
            fillOpacity="0.5"
          />
        ))}

        {/* Camera at the nose, which is also what says which way is forward. */}
        <path
          d={
            `M${fix([C - mm(11), C - bodyL / 2 + mm(4)])}` +
            `L${fix([C - mm(8), C - bodyL / 2 - mm(s.camera)])}` +
            `L${fix([C + mm(8), C - bodyL / 2 - mm(s.camera)])}` +
            `L${fix([C + mm(11), C - bodyL / 2 + mm(4)])}Z`
          }
          fill="currentColor"
          fillOpacity="0.52"
        />
        <circle cx={C} cy={C - bodyL / 2 - mm(9)} r={mm(5)} fill="currentColor" fillOpacity="0.78" />

        {/* Antennas aft, and the GPS puck between them. */}
        {[-1, 1].map((k) => (
          <g key={`ant-${k}`}>
            <line
              x1={C + k * mm(13)}
              y1={C + bodyL / 2 - mm(6)}
              x2={C + k * mm(31)}
              y2={C + bodyL / 2 + mm(25)}
              stroke="currentColor"
              strokeOpacity="0.45"
              strokeWidth="2"
            />
            <circle
              cx={C + k * mm(31)}
              cy={C + bodyL / 2 + mm(25)}
              r={mm(3)}
              fill="currentColor"
              fillOpacity="0.45"
            />
          </g>
        ))}
        <circle
          cx={C}
          cy={C + bodyL / 2 + mm(7)}
          r={mm(9)}
          fill="currentColor"
          fillOpacity="0.3"
          stroke="currentColor"
          strokeOpacity="0.5"
          strokeWidth="1"
        />

        {/* Propellers. Translucent so the frame beneath stays readable, and
            swept the way each one actually turns. */}
        {mounts.map((p, i) => (
          // Each disc is its own group so it can turn about its own hub, in
          // its own direction. Adjacent rotors are opposed, and the drawing
          // keeps that: a quad whose propellers all spun the same way would
          // be drawing a machine that cannot hold a heading.
          <g
            key={`prop-${i}`}
            className={`ab-prop${spinning ? " ab-prop-on" : ""}`}
            style={spinning ? { animationDuration: `${spinSeconds}s`,
              animationDirection: p.spin < 0 ? "reverse" : "normal" } : undefined}
          >
            {Array.from({ length: layout.blades }, (_, b) => (
              <path
                key={`blade-${i}-${b}`}
                d={bladePath({
                  cx: p.px,
                  cy: p.py,
                  hubR,
                  tipR: propR,
                  chordMax: mm(layout.prop_mm * 0.085),
                  spin: p.spin,
                  phase: (b / layout.blades) * Math.PI * 2 + i * 0.7,
                })}
                fill="currentColor"
                fillOpacity="0.13"
                stroke="currentColor"
                strokeOpacity="0.5"
                strokeWidth="1.1"
                strokeLinejoin="round"
              />
            ))}
          </g>
        ))}

        {/* Motors. The bolt circle under each one is dashed because the arm
            hides it, and it is Atlas's published pattern, not a guess. */}
        {mounts.map((p, i) => (
          <g key={`motor-${i}`}>
            {[0, 1, 2, 3].map((k) => {
              const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
              const [bx, by] = pt(p.px, p.py, boltR, a);
              return (
                <circle
                  key={k}
                  cx={bx}
                  cy={by}
                  r={mm(1.5)}
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.6"
                  strokeWidth="1"
                  strokeDasharray="1.6 1.6"
                />
              );
            })}
            <circle cx={p.px} cy={p.py} r={motorR} fill={HEAT_VAR} fillOpacity="0.95" />
            <circle
              cx={p.px}
              cy={p.py}
              r={motorR * 0.78}
              fill="none"
              stroke="#141617"
              strokeOpacity="0.32"
              strokeWidth="1"
            />
            {/* Bell vents, which is what the top of an outrunner looks like. */}
            {Array.from({ length: 6 }, (_, k) => {
              const a = (k / 6) * Math.PI * 2 + i;
              const [vx, vy] = pt(p.px, p.py, motorR * 0.55, a);
              return (
                <circle key={`v${k}`} cx={vx} cy={vy} r={motorR * 0.1} fill="#141617" fillOpacity="0.34" />
              );
            })}
            {/* The propeller hub, drawn as an outline so the bell it covers
                is still readable, and the nut on the published thread. */}
            <circle
              cx={p.px}
              cy={p.py}
              r={mm(6)}
              fill="none"
              stroke="#141617"
              strokeOpacity="0.5"
              strokeWidth="1.2"
            />
            <circle cx={p.px} cy={p.py} r={motorR * 0.26} fill="#f0efec" fillOpacity="0.85" />
          </g>
        ))}

        {/* Which way each propeller turns. Not decoration: adjacent rotors
            must oppose or the aircraft spins on the spot. */}
        {mounts.map((p, i) => {
          const arrow = spinArrow({ cx: p.px, cy: p.py, r: motorR + mm(10), spin: p.spin });
          return (
            <g key={`spin-${i}`} stroke={HEAT_VAR} strokeOpacity="0.9" fill={HEAT_VAR} fillOpacity="0.9">
              <path d={arrow.arc} fill="none" strokeWidth="1.6" />
              <path d={arrow.tip} strokeWidth="0.5" />
            </g>
          );
        })}
        {/* The number each motor answers to. Nothing on a quadcopter is
            wired without them. */}
        {mounts.map((p, i) => {
          const ty = p.py + motorR + mm(12);
          return (
            <g key={`num-${i}`}>
              <rect
                x={p.px - mm(6)}
                y={ty - mm(4.6)}
                width={mm(12)}
                height={mm(7.6)}
                rx={mm(1.4)}
                fill="#141617"
                fillOpacity="0.72"
              />
              <text x={p.px} y={ty + mm(1.2)} textAnchor="middle" className="ab-mnum" fill="#f0efec">
                {`M${p.bf}`}
              </text>
            </g>
          );
        })}
      </svg>

      <MountDetail layout={layout} motorName={motorName} />

      <dl className="ab-air-key">
        {rows.map((r) => (
          <div key={r.label} className="ab-air-row">
            <span className={`ab-air-sw ab-air-sw-${r.swatch}`} aria-hidden="true" />
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
        <div className="ab-air-row ab-air-sum">
          <dt>At hover</dt>
          <dd>{Math.round(hoverG)} g of thrust per motor</dd>
        </div>
      </dl>

      {build && (
        <div className="ab-air-mass">
          <h3>Where the {auwG}&nbsp;g goes</h3>
          <table>
            <tbody>
              {build.map((r) => (
                <tr key={r.key}>
                  <th scope="row">{r.label}</th>
                  <td className="ab-air-det">{r.detail}</td>
                  <td>
                    <span className={`ab-air-src ab-air-src-${r.source}`}>{r.source}</span>
                  </td>
                  <td className="ab-air-g">{r.grams}&nbsp;g</td>
                </tr>
              ))}
              <tr className="ab-air-total">
                <th scope="row">All-up weight</th>
                <td />
                <td />
                <td className="ab-air-g">{auwG}&nbsp;g</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <figcaption>
        {note ??
          `Four ${motorName} motors on a ${Math.round(layout.wheelbase_mm)} mm frame, each on its ` +
            `published ${layout.mount_spacing_mm} mm ${layout.mount_thread} pattern, with one ` +
            `installation drawn beneath at four times the scale. The arms are only as long as they ` +
            `have to be to keep ` +
            `${layout.tip_gap_mm.toFixed(1)} mm between propeller tips, and the weight is a parts list ` +
            `rather than a round number, because it's the input that moves every result further down ` +
            `this page.`}
      </figcaption>
    </figure>
  );
}
