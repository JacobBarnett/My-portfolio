// Hand-authored SVG charts for the bench. No charting library: the shapes
// here are a polyline and some ticks, and a dependency that renders them
// would cost more than it saves and would own the accessibility story.
//
// Two rules shape all of this.
//
// No dual axis, ever. Thrust, current and efficiency share a throttle axis
// and nothing else: their scales have no relationship, and drawing them
// against two y-axes would invent a correlation the data does not contain.
// They are small multiples instead, stacked, sharing one x-axis and one
// crosshair, so a reader compares them by position rather than by a scale
// somebody chose.
//
// Every value is reachable without hovering. The tooltip is an enhancement;
// the table underneath each chart is the same numbers in a form a screen
// reader, a printer and a keyboard can all reach.

import { useCallback, useMemo, useRef, useState } from "react";

/* Validated against the dark surface #181818 in both CVD and normal vision.
   The neutrals match Atlas's own tokens; the series colours deliberately do
   not, because those encode data and have to stay apart from each other and
   from the thermal palette. */
export const INK = {
  surface: "#1c1c1b",
  text: "#fffde0",
  secondary: "#c0c0c0",
  muted: "#999999",
  grid: "#2e2e2d",
  axis: "#3a3a38",
};

export const SERIES = {
  thrust: "#3987e5",
  current: "#d95926",
  efficiency: "#199e70",
};

export const STATUS = {
  good: "#0ca30c",
  warning: "#fab219",
  critical: "#d03b3b",
};

const PAD = { left: 52, right: 16, top: 20, bottom: 8 };
/* Room for the tick row and the axis title on its own line beneath it, so the
 * title never lands on top of the last tick. */
const AXIS_BAND = 38;

/** Nice round tick values spanning [0, max]. */
function ticks(max, count = 4) {
  if (!(max > 0)) return [0];
  const raw = max / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? mag * 10;
  const out = [];
  for (let v = 0; v <= max * 1.0001; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

/**
 * One panel of the small multiple: a single series on its own y-scale.
 *
 * One series means no legend is needed, so the panel's own heading names it
 * and the endpoint is labelled directly. A reference line (a current rating,
 * a temperature limit) is drawn as an annotation in a status colour, never as
 * another series, because it is not data.
 */
function Panel({
  label,
  unit,
  color,
  points,
  height = 92,
  width = 640,
  refLine = null,
  hover = null,
  format = (v) => v.toFixed(0),
}) {
  const maxY = Math.max(...points.map((p) => p.y), refLine?.y ?? 0) || 1;
  const headroom = maxY * 1.12;
  const plotH = height - PAD.top;
  const plotW = width - PAD.left - PAD.right;

  const sx = (x) => PAD.left + x * plotW;
  const sy = (y) => PAD.top + plotH - (y / headroom) * plotH;

  const d = points.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(2)},${sy(p.y).toFixed(2)}`).join("");
  const last = points[points.length - 1];
  const yTicks = ticks(headroom, 3);
  const at = hover != null ? points[hover] : null;

  return (
    <g>
      <text x={0} y={PAD.top - 3} className="ab-panel-label" fill={INK.secondary}>
        {label} <tspan fill={INK.muted}>({unit})</tspan>
      </text>

      {yTicks.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={width - PAD.right} y1={sy(t)} y2={sy(t)} stroke={INK.grid} strokeWidth="1" />
          <text x={PAD.left - 8} y={sy(t) + 3.5} textAnchor="end" className="ab-tick" fill={INK.muted}>
            {format(t)}
          </text>
        </g>
      ))}

      {refLine && refLine.y <= headroom && (
        <g>
          <line
            x1={PAD.left}
            x2={width - PAD.right}
            y1={sy(refLine.y)}
            y2={sy(refLine.y)}
            stroke={STATUS.critical}
            strokeWidth="2"
          />
          <text x={width - PAD.right} y={sy(refLine.y) - 5} textAnchor="end" className="ab-ref" fill={STATUS.critical}>
            {refLine.label}
          </text>
        </g>
      )}

      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />

      {/* The endpoint, labelled directly, so the headline value never
          depends on anybody hovering. */}
      <circle cx={sx(last.x)} cy={sy(last.y)} r="4" fill={color} stroke={INK.surface} strokeWidth="2" />

      {at && (
        <g>
          <line x1={sx(at.x)} x2={sx(at.x)} y1={PAD.top} y2={PAD.top + plotH} stroke={INK.axis} strokeWidth="1" />
          <circle cx={sx(at.x)} cy={sy(at.y)} r="4.5" fill={color} stroke={INK.surface} strokeWidth="2" />
          <text
            x={sx(at.x) + (at.x > 0.72 ? -9 : 9)}
            y={sy(at.y) - 8}
            textAnchor={at.x > 0.72 ? "end" : "start"}
            className="ab-callout"
            fill={INK.text}
          >
            {format(at.y)}
          </text>
        </g>
      )}
    </g>
  );
}

/**
 * Thrust, current and efficiency against throttle.
 *
 * Three panels, one crosshair. Hovering anywhere reads all three at the same
 * throttle, which is the comparison that matters when choosing an operating
 * point: more thrust always costs current, and the question is how much.
 */
export function SweepChart({ rows, ratedCurrent = null, width = 640 }) {
  const [hover, setHover] = useState(null);
  const ref = useRef(null);

  const panels = useMemo(
    () => [
      {
        key: "thrust",
        label: "Thrust",
        unit: "g",
        color: SERIES.thrust,
        format: (v) => v.toFixed(0),
        points: rows.map((r) => ({ x: r.throttle, y: r.thrust_kgf * 1000 })),
      },
      {
        key: "current",
        label: "Current",
        unit: "A",
        color: SERIES.current,
        format: (v) => v.toFixed(0),
        points: rows.map((r) => ({ x: r.throttle, y: r.current_a })),
        refLine: ratedCurrent ? { y: ratedCurrent, label: `${ratedCurrent} A rated` } : null,
      },
      {
        key: "efficiency",
        label: "Specific thrust",
        unit: "g/W",
        color: SERIES.efficiency,
        format: (v) => v.toFixed(1),
        points: rows.map((r) => ({ x: r.throttle, y: r.specific_thrust_g_per_w })),
      },
    ],
    [rows, ratedCurrent],
  );

  const panelH = 106;
  const height = panels.length * panelH + AXIS_BAND;

  const pick = useCallback(
    (clientX) => {
      const el = ref.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      const plotW = width - PAD.left - PAD.right;
      const frac = ((clientX - box.left) / box.width) * width;
      const t = (frac - PAD.left) / plotW;
      const i = Math.round(t * (rows.length - 1));
      setHover(Math.max(0, Math.min(rows.length - 1, i)));
    },
    [rows.length, width],
  );

  const onKey = (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setHover((h) => {
      const next = (h ?? 0) + (e.key === "ArrowRight" ? 1 : -1);
      return Math.max(0, Math.min(rows.length - 1, next));
    });
  };

  const at = hover != null ? rows[hover] : null;

  return (
    <figure className="ab-figure">
      <svg
        ref={ref}
        viewBox={`0 0 ${width} ${height}`}
        className="ab-svg"
        role="img"
        aria-label="Thrust, current and specific thrust against throttle, with the motor's rated current marked"
        tabIndex={0}
        onKeyDown={onKey}
        onMouseMove={(e) => pick(e.clientX)}
        onMouseLeave={() => setHover(null)}
        onTouchStart={(e) => pick(e.touches[0].clientX)}
        onTouchMove={(e) => pick(e.touches[0].clientX)}
      >
        {panels.map((p, i) => (
          <g key={p.key} transform={`translate(0 ${i * panelH})`}>
            <Panel {...p} width={width} height={panelH} hover={hover} />
          </g>
        ))}

        <g transform={`translate(0 ${panels.length * panelH})`}>
          <line
            x1={PAD.left}
            x2={width - PAD.right}
            y1={0}
            y2={0}
            stroke={INK.axis}
            strokeWidth="1"
          />
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <text
              key={t}
              x={PAD.left + t * (width - PAD.left - PAD.right)}
              y={16}
              textAnchor="middle"
              className="ab-tick"
              fill={INK.muted}
            >
              {Math.round(t * 100)}%
            </text>
          ))}
          {/* On its own line under the ticks. Sharing that line put the title
              on top of the 100% tick at every width. */}
          <text
            x={PAD.left + (width - PAD.left - PAD.right) / 2}
            y={31}
            textAnchor="middle"
            className="ab-axis-title"
            fill={INK.muted}
          >
            THROTTLE
          </text>
        </g>
      </svg>

      <figcaption className="ab-caption">
        {at ? (
          <span className="ab-readout">
            At <b>{Math.round(at.throttle * 100)}%</b> throttle:{" "}
            <b style={{ color: SERIES.thrust }}>{Math.round(at.thrust_kgf * 1000)} g</b> ·{" "}
            <b style={{ color: SERIES.current }}>{at.current_a.toFixed(1)} A</b> ·{" "}
            <b style={{ color: SERIES.efficiency }}>{at.specific_thrust_g_per_w.toFixed(2)} g/W</b> ·{" "}
            {Math.round(at.rpm).toLocaleString()} RPM
          </span>
        ) : (
          <span>Hover or use arrow keys to read any throttle setting. Full values in the table below.</span>
        )}
      </figcaption>
    </figure>
  );
}

/**
 * Winding temperature against time, against the limit that actually binds.
 *
 * Two bounds rather than one line, because the honest answer to "how long can
 * I hold this" is a range. The upper curve assumes no cooling at all and is
 * the earliest the limit can arrive; the lower assumes a cooling conductance
 * that is an input rather than a measurement. The truth is between them.
 */
export function ThermalChart({ curves, limit_c, ambient_c, width = 640, height = 190 }) {
  const [hover, setHover] = useState(null);
  const ref = useRef(null);

  const span = Math.max(...curves.flatMap((c) => c.points.map((p) => p.x)));
  const maxY = Math.max(limit_c * 1.18, ...curves.flatMap((c) => c.points.map((p) => p.y)));
  const plotW = width - PAD.left - PAD.right;
  const plotH = height - PAD.top - AXIS_BAND;

  const sx = (x) => PAD.left + (x / span) * plotW;
  const sy = (y) => PAD.top + plotH - (y / maxY) * plotH;

  const pick = (clientX) => {
    const el = ref.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const frac = ((clientX - box.left) / box.width) * width;
    const t = ((frac - PAD.left) / plotW) * span;
    const n = curves[0].points.length;
    const i = Math.round((t / span) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  return (
    <figure className="ab-figure">
      <svg
        ref={ref}
        viewBox={`0 0 ${width} ${height}`}
        className="ab-svg"
        role="img"
        aria-label={`Motor temperature over time against the ${limit_c} degree magnet limit`}
        tabIndex={0}
        onMouseMove={(e) => pick(e.clientX)}
        onMouseLeave={() => setHover(null)}
        onTouchStart={(e) => pick(e.touches[0].clientX)}
        onTouchMove={(e) => pick(e.touches[0].clientX)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const n = curves[0].points.length;
          setHover((h) => Math.max(0, Math.min(n - 1, (h ?? 0) + (e.key === "ArrowRight" ? 1 : -1))));
        }}
      >
        {ticks(maxY, 4).map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={sy(t)} y2={sy(t)} stroke={INK.grid} strokeWidth="1" />
            <text x={PAD.left - 8} y={sy(t) + 3.5} textAnchor="end" className="ab-tick" fill={INK.muted}>
              {t.toFixed(0)}
            </text>
          </g>
        ))}

        <line
          x1={PAD.left}
          x2={width - PAD.right}
          y1={sy(limit_c)}
          y2={sy(limit_c)}
          stroke={STATUS.critical}
          strokeWidth="2"
        />
        <text x={width - PAD.right} y={sy(limit_c) - 6} textAnchor="end" className="ab-ref" fill={STATUS.critical}>
          {limit_c}&deg;C magnet limit
        </text>

        {curves.map((c) => (
          <path
            key={c.key}
            d={c.points.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(2)},${sy(p.y).toFixed(2)}`).join("")}
            fill="none"
            stroke={c.color}
            strokeWidth="2"
            strokeLinejoin="round"
          />
        ))}

        {hover != null && (
          <g>
            <line
              x1={sx(curves[0].points[hover].x)}
              x2={sx(curves[0].points[hover].x)}
              y1={PAD.top}
              y2={PAD.top + plotH}
              stroke={INK.axis}
              strokeWidth="1"
            />
            {curves.map((c) => (
              <circle
                key={c.key}
                cx={sx(c.points[hover].x)}
                cy={sy(c.points[hover].y)}
                r="4.5"
                fill={c.color}
                stroke={INK.surface}
                strokeWidth="2"
              />
            ))}
          </g>
        )}

        <g transform={`translate(0 ${PAD.top + plotH})`}>
          <line x1={PAD.left} x2={width - PAD.right} y1={0} y2={0} stroke={INK.axis} strokeWidth="1" />
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <text key={f} x={PAD.left + f * plotW} y={16} textAnchor="middle" className="ab-tick" fill={INK.muted}>
              {(f * span).toFixed(0)}s
            </text>
          ))}
        </g>
      </svg>

      <div className="ab-legend">
        {curves.map((c) => (
          <span key={c.key} className="ab-legend-item">
            <i style={{ background: c.color }} aria-hidden="true" />
            {c.label}
          </span>
        ))}
      </div>

      <figcaption className="ab-caption">
        {hover != null ? (
          <span className="ab-readout">
            At <b>{curves[0].points[hover].x.toFixed(1)}s</b>:{" "}
            {curves.map((c, i) => (
              <span key={c.key}>
                {i > 0 && " · "}
                <b style={{ color: c.color }}>{c.points[hover].y.toFixed(0)}&deg;C</b> {c.label.toLowerCase()}
              </span>
            ))}
          </span>
        ) : (
          <span>
            Starting from {ambient_c}&deg;C ambient. The truth sits between the two curves.
          </span>
        )}
      </figcaption>
    </figure>
  );
}

/* ─────────────────────── which limit binds, and where ──────────────────
 *
 * Both limits on one axis, each as the fraction of itself being used, so
 * they can be compared without a second y-scale inventing a relationship
 * between amps and degrees. 1.0 is failure for both. The band between the
 * two crossings is the finding: throttle settings where the ammeter reads
 * comfortable and the magnets cook anyway.
 *
 * Heat takes the warm hue and current the cool one. Both come from the
 * validated three-slot set, so the pair stays separable in CVD, and the
 * mapping matches the glowing windings elsewhere on the page. */

const HEAT = SERIES.current;
const AMPS = SERIES.thrust;

export function LimitChart({ rows, thermalAt, currentAt, gap, width = 640, height = 250 }) {
  const [hover, setHover] = useState(null);
  const ref = useRef(null);

  const plotH = height - PAD.top;
  const plotW = width - PAD.left - PAD.right;
  const maxY = Math.max(1.35, ...rows.map((r) => r.thermal_frac)) * 1.06;

  const sx = (t) => PAD.left + t * plotW;
  const sy = (v) => PAD.top + plotH - (Math.min(v, maxY) / maxY) * plotH;

  const line = (pick) =>
    rows
      .filter((r) => pick(r) != null)
      .map((r, i) => `${i ? "L" : "M"}${sx(r.throttle).toFixed(2)},${sy(pick(r)).toFixed(2)}`)
      .join("");

  const pick = useCallback(
    (clientX) => {
      const el = ref.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      const t = (((clientX - box.left) / box.width) * width - PAD.left) / plotW;
      const i = Math.round(t * (rows.length - 1));
      setHover(Math.max(0, Math.min(rows.length - 1, i)));
    },
    [rows.length, width, plotW],
  );

  const onKey = (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setHover((h) => {
      const next = (h ?? 0) + (e.key === "ArrowRight" ? 1 : -1);
      return Math.max(0, Math.min(rows.length - 1, next));
    });
  };

  const at = hover != null ? rows[hover] : null;
  const pc = (v) => `${Math.round(v * 100)}%`;
  const last = rows[rows.length - 1];

  return (
    <figure className="ab-figure">
      <svg
        ref={ref}
        viewBox={`0 0 ${width} ${height + AXIS_BAND}`}
        className="ab-svg"
        role="img"
        aria-label={
          `How much of each limit is used against throttle. The thermal limit is reached at ` +
          `${pc(thermalAt)} throttle and the current limit at ${pc(currentAt)}, so between them ` +
          `the motor is over its thermal limit while still inside its current rating.`
        }
        tabIndex={0}
        onKeyDown={onKey}
        onMouseMove={(e) => pick(e.clientX)}
        onMouseLeave={() => setHover(null)}
        onTouchStart={(e) => pick(e.touches[0].clientX)}
        onTouchMove={(e) => pick(e.touches[0].clientX)}
      >
        <text x={0} y={PAD.top - 3} className="ab-panel-label" fill={INK.secondary}>
          Share of each limit used <tspan fill={INK.muted}>(1.0 = at the limit)</tspan>
        </text>

        {[0, 0.5, 1, 1.5, 2, 2.5].filter((t) => t <= maxY).map((t) => (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={sy(t)}
              y2={sy(t)}
              stroke={INK.grid}
              strokeWidth="1"
            />
            <text x={PAD.left - 8} y={sy(t) + 3.5} textAnchor="end" className="ab-tick" fill={INK.muted}>
              {t.toFixed(1)}
            </text>
          </g>
        ))}

        {/* The band is the point of the chart, so it is drawn before the
            curves and sits underneath them. */}
        {gap && (
          <g>
            <rect
              x={sx(gap.from)}
              y={PAD.top}
              width={sx(gap.to) - sx(gap.from)}
              height={plotH}
              fill="rgba(217, 89, 38, 0.11)"
            />
            {[gap.from, gap.to].map((t) => (
              <line
                key={t}
                x1={sx(t)}
                x2={sx(t)}
                y1={PAD.top}
                y2={PAD.top + plotH}
                stroke={HEAT}
                strokeWidth="1"
                strokeDasharray="3 3"
                opacity="0.75"
              />
            ))}
            <text
              x={(sx(gap.from) + sx(gap.to)) / 2}
              y={PAD.top + plotH - 30}
              textAnchor="middle"
              className="ab-band"
              fill={INK.text}
            >
              heat says no
            </text>
            <text
              x={(sx(gap.from) + sx(gap.to)) / 2}
              y={PAD.top + plotH - 14}
              textAnchor="middle"
              className="ab-band"
              fill={INK.secondary}
            >
              current says fine
            </text>
          </g>
        )}

        {/* 1.0 is failure. It is an annotation, not a series. */}
        <line
          x1={PAD.left}
          x2={width - PAD.right}
          y1={sy(1)}
          y2={sy(1)}
          stroke={STATUS.critical}
          strokeWidth="2"
        />
        <text x={PAD.left + 4} y={sy(1) - 6} className="ab-ref" fill={STATUS.critical}>
          at the limit
        </text>

        <path d={line((r) => r.current_frac)} fill="none" stroke={AMPS} strokeWidth="2"
              strokeLinejoin="round" strokeLinecap="round" />
        <path d={line((r) => r.thermal_frac)} fill="none" stroke={HEAT} strokeWidth="2"
              strokeLinejoin="round" strokeLinecap="round" />

        {/* Direct labels at the right-hand end, so the two curves are named
            on the chart as well as in the legend. */}
        <text x={sx(1) - 6} y={sy(Math.min(last.thermal_frac, maxY)) + 14} textAnchor="end"
              className="ab-callout" fill={HEAT}>
          heat {last.thermal_frac.toFixed(1)}&times;
        </text>
        {last.current_frac != null && (
          <text x={sx(1) - 6} y={sy(last.current_frac) - 9} textAnchor="end"
                className="ab-callout" fill={AMPS}>
            current {last.current_frac.toFixed(2)}&times;
          </text>
        )}

        {at && (
          <g>
            <line x1={sx(at.throttle)} x2={sx(at.throttle)} y1={PAD.top} y2={PAD.top + plotH}
                  stroke={INK.axis} strokeWidth="1" />
            <circle cx={sx(at.throttle)} cy={sy(at.thermal_frac)} r="4.5" fill={HEAT}
                    stroke={INK.surface} strokeWidth="2" />
            {at.current_frac != null && (
              <circle cx={sx(at.throttle)} cy={sy(at.current_frac)} r="4.5" fill={AMPS}
                      stroke={INK.surface} strokeWidth="2" />
            )}
          </g>
        )}

        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <text key={t} x={sx(t)} y={height + 12} textAnchor="middle" className="ab-tick" fill={INK.muted}>
            {pc(t)}
          </text>
        ))}
        <text x={PAD.left + plotW / 2} y={height + 30} textAnchor="middle" className="ab-axis-title"
              fill={INK.muted}>
          THROTTLE
        </text>
      </svg>

      <div className="ab-legend">
        <span className="ab-legend-item">
          <i style={{ background: HEAT }} /> Thermal, against the lumped magnet limit
        </span>
        <span className="ab-legend-item">
          <i style={{ background: AMPS }} /> Current, against the rated peak
        </span>
      </div>

      <figcaption className="ab-caption">
        {at ? (
          <>
            At {pc(at.throttle)} throttle: {at.current_a.toFixed(1)}&nbsp;A
            {at.current_frac != null && <> ({(at.current_frac * 100).toFixed(0)}% of rating)</>},
            heat settling at {(at.thermal_frac * 100).toFixed(0)}% of what the magnets allow.
          </>
        ) : (
          <>
            Hover or use arrow keys to read any throttle setting. Both curves are fractions of
            their own limit, so 1.0 is failure for either.
          </>
        )}
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------------ *
 * The flight.
 *
 * Temperature and current over one mission, stacked, sharing a time axis.
 * Stacked rather than overlaid for the usual reason — degrees and amps have
 * no common scale and two y-axes would invent a relationship — but here the
 * separation is also the argument. The reader is meant to look at the lower
 * panel staying flat and well inside its rating while the upper one climbs,
 * because that is precisely what a pilot watching an ammeter would see.
 *
 * The temperature panel's baseline is ambient, not zero. A motor cannot be
 * colder than the air around it, so zero is not a meaningful floor here; the
 * axis says which it is rather than leaving a reader to assume.
 * ------------------------------------------------------------------------ */

/* The phase names get a band of their own above the panel label, because the
 * two sat on the same baseline and collided. */
const STRIP = 34;
const PHASE_Y = 13;
const TEMP_H = 142;
const PANEL_GAP = 30;
const AMPS_H = 92;

export function MissionChart({ flight, width = 640 }) {
  const [hover, setHover] = useState(null);
  const ref = useRef(null);

  const { trace, limit_c, ambient_c, peak_a, seconds } = flight;
  const flyable = useMemo(() => flight.phases.filter((p) => p.flyable), [flight.phases]);

  // Cumulative phase spans, so the bands are the flight's own structure and
  // not a set of marks placed by eye.
  const bands = useMemo(() => {
    let t = 0;
    return flyable.map((p) => {
      const from = t;
      t += p.seconds;
      return { ...p, from, to: t };
    });
  }, [flyable]);

  const plotW = width - PAD.left - PAD.right;
  const tempTop = STRIP + PAD.top;
  /* Roughly the width of a monospace character at the phase label's size.
   * A full name is used when it fits, a short one when it does not, and
   * nothing at all rather than a name overflowing into its neighbour. */
  const fits = (text, w) => text.length * 6.3 < w - 6;
  const ampsTop = tempTop + TEMP_H + PANEL_GAP;
  const height = ampsTop + AMPS_H;

  const maxTemp = Math.max(limit_c, ...trace.map((r) => r.temp_c)) * 1.05;
  const maxAmps = Math.max(peak_a ?? 0, ...trace.map((r) => r.current_a)) * 1.14;

  const sx = (t) => PAD.left + (t / seconds) * plotW;
  const syT = (c) =>
    tempTop + TEMP_H - ((c - ambient_c) / (maxTemp - ambient_c)) * TEMP_H;
  const syA = (a) => ampsTop + AMPS_H - (a / maxAmps) * AMPS_H;

  const path = (y) =>
    trace.map((r, i) => `${i ? "L" : "M"}${sx(r.t).toFixed(2)},${y(r).toFixed(2)}`).join("");

  const pick = useCallback(
    (clientX) => {
      const el = ref.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      const t = (((clientX - box.left) / box.width) * width - PAD.left) / plotW;
      const i = Math.round(t * (trace.length - 1));
      setHover(Math.max(0, Math.min(trace.length - 1, i)));
    },
    [trace.length, width, plotW],
  );

  const onKey = (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const stride = Math.max(1, Math.round(trace.length / 60));
    setHover((h) => {
      const next = (h ?? 0) + (e.key === "ArrowRight" ? stride : -stride);
      return Math.max(0, Math.min(trace.length - 1, next));
    });
  };

  const at = hover != null ? trace[hover] : null;
  const atPhase = at ? bands.find((b) => at.t >= b.from && at.t <= b.to) : null;
  const tempTicks = ticks(maxTemp - ambient_c, 3).map((v) => v + ambient_c);
  const ampTicks = ticks(maxAmps, 3);
  const timeTicks = ticks(seconds, 4);

  return (
    <figure className="ab-figure">
      <svg
        ref={ref}
        viewBox={`0 0 ${width} ${height + AXIS_BAND}`}
        className="ab-svg"
        role="img"
        aria-label={
          `Motor temperature and current over a ${Math.round(seconds)} second flight of ` +
          `${bands.length} phases. Temperature peaks at ${Math.round(flight.peak_c)} °C against a ` +
          `${limit_c} °C magnet limit, while current peaks at ${flight.peak_current_a.toFixed(1)} A ` +
          `against a ${peak_a} A rating.`
        }
        tabIndex={0}
        onKeyDown={onKey}
        onMouseMove={(e) => pick(e.clientX)}
        onMouseLeave={() => setHover(null)}
        onTouchStart={(e) => pick(e.touches[0].clientX)}
        onTouchMove={(e) => pick(e.touches[0].clientX)}
      >
        {/* Phase bands, drawn first and underneath everything. Alternating
            rather than coloured: they are structure, not data, and seven
            categorical hues here would read as seven series. */}
        {bands.map((b, i) => (
          <g key={b.key}>
            {i % 2 === 1 && (
              <rect
                x={sx(b.from)}
                y={0}
                width={sx(b.to) - sx(b.from)}
                height={height}
                fill={INK.text}
                fillOpacity="0.035"
              />
            )}
            {i > 0 && (
              <line
                x1={sx(b.from)}
                x2={sx(b.from)}
                y1={0}
                y2={height}
                stroke={INK.axis}
                strokeWidth="1"
              />
            )}
            {(() => {
              const w = sx(b.to) - sx(b.from);
              const text = fits(b.label, w) ? b.label : fits(b.short, w) ? b.short : null;
              return text == null ? null : (
                <text
                  x={(sx(b.from) + sx(b.to)) / 2}
                  y={PHASE_Y}
                  textAnchor="middle"
                  className="ab-phase"
                  fill={INK.muted}
                >
                  {text}
                </text>
              );
            })()}
          </g>
        ))}

        {/* Temperature. */}
        <text x={0} y={tempTop - 7} className="ab-panel-label" fill={INK.secondary}>
          Motor temperature <tspan fill={INK.muted}>(°C, from {ambient_c} ambient)</tspan>
        </text>
        {tempTicks.map((c) => (
          <g key={c}>
            <line x1={PAD.left} x2={width - PAD.right} y1={syT(c)} y2={syT(c)} stroke={INK.grid} strokeWidth="1" />
            <text x={PAD.left - 8} y={syT(c) + 3.5} textAnchor="end" className="ab-tick" fill={INK.muted}>
              {Math.round(c)}
            </text>
          </g>
        ))}
        <line
          x1={PAD.left}
          x2={width - PAD.right}
          y1={syT(limit_c)}
          y2={syT(limit_c)}
          stroke={STATUS.critical}
          strokeWidth="2"
        />
        <text x={width - PAD.right} y={syT(limit_c) - 5} textAnchor="end" className="ab-ref" fill={STATUS.critical}>
          {`${limit_c} °C — magnets`}
        </text>
        <path d={path((r) => syT(r.temp_c))} fill="none" stroke={SERIES.current} strokeWidth="2" />

        {/* Current. */}
        <text x={0} y={ampsTop - 5} className="ab-panel-label" fill={INK.secondary}>
          Current <tspan fill={INK.muted}>(A per motor)</tspan>
        </text>
        {ampTicks.map((a) => (
          <g key={a}>
            <line x1={PAD.left} x2={width - PAD.right} y1={syA(a)} y2={syA(a)} stroke={INK.grid} strokeWidth="1" />
            <text x={PAD.left - 8} y={syA(a) + 3.5} textAnchor="end" className="ab-tick" fill={INK.muted}>
              {Math.round(a)}
            </text>
          </g>
        ))}
        {peak_a != null && (
          <>
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={syA(peak_a)}
              y2={syA(peak_a)}
              stroke={STATUS.critical}
              strokeWidth="2"
            />
            <text x={width - PAD.right} y={syA(peak_a) - 5} textAnchor="end" className="ab-ref" fill={STATUS.critical}>
              {`${peak_a} A — rated`}
            </text>
          </>
        )}
        <path d={path((r) => syA(r.current_a))} fill="none" stroke={SERIES.thrust} strokeWidth="2" />

        {/* Time axis, shared. */}
        <line x1={PAD.left} x2={width - PAD.right} y1={height} y2={height} stroke={INK.axis} strokeWidth="1" />
        {timeTicks.map((t) => (
          <text key={t} x={sx(t)} y={height + 15} textAnchor="middle" className="ab-tick" fill={INK.muted}>
            {Math.round(t)}
          </text>
        ))}
        <text x={PAD.left + plotW / 2} y={height + 31} textAnchor="middle" className="ab-axis-title" fill={INK.secondary}>
          Seconds into the flight
        </text>

        {/* Crosshair across both panels, because the whole point is reading
            one moment in both at once. */}
        {at && (
          <g>
            <line
              x1={sx(at.t)}
              x2={sx(at.t)}
              y1={tempTop}
              y2={height}
              stroke={INK.text}
              strokeWidth="1"
              strokeDasharray="3 3"
              opacity="0.6"
            />
            <circle cx={sx(at.t)} cy={syT(at.temp_c)} r="4" fill={SERIES.current} stroke={INK.surface} strokeWidth="2" />
            <circle cx={sx(at.t)} cy={syA(at.current_a)} r="4" fill={SERIES.thrust} stroke={INK.surface} strokeWidth="2" />
          </g>
        )}
      </svg>

      <figcaption>
        {at ? (
          <>
            <b>{atPhase?.label ?? "In flight"}</b> at {Math.round(at.t)} s —{" "}
            {at.temp_c.toFixed(1)} °C of a {limit_c} °C limit, drawing{" "}
            {at.current_a.toFixed(1)} A of {peak_a} A.
          </>
        ) : (
          <>
            Peak {Math.round(flight.peak_c)} °C and {flight.peak_current_a.toFixed(1)} A across{" "}
            {Math.round(seconds)} seconds. Hover or use the arrow keys to read a moment.
          </>
        )}
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------------ *
 * What the aircraft is allowed to weigh, and which ceiling it hits first.
 *
 * One axis, in grams, with two markers on it. Not a chart of a series — a
 * number line with the answer marked, which is the honest form for two
 * scalars and a span.
 * ------------------------------------------------------------------------ */

export function PayloadBar({ ceiling, width = 640 }) {
  const { design_g, thermal_g, thrust_g, binds } = ceiling;
  if (thermal_g == null || thrust_g == null) return null;

  const height = 78;
  const top = 26;
  const barH = 16;
  const max = Math.max(thermal_g, thrust_g) * 1.07;
  const plotW = width - PAD.left - PAD.right;
  const sx = (g) => PAD.left + (g / max) * plotW;

  const first = Math.min(thermal_g, thrust_g);
  const marks = [
    { g: thermal_g, label: "heat", color: SERIES.current },
    { g: thrust_g, label: "thrust", color: SERIES.thrust },
  ].sort((a, b) => a.g - b.g);

  return (
    <figure className="ab-figure">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="ab-svg"
        role="img"
        aria-label={
          `All-up weight. The aircraft is designed at ${Math.round(design_g)} g. Heat limits it to ` +
          `${Math.round(thermal_g)} g and available thrust to ${Math.round(thrust_g)} g, so ` +
          `${binds} is what binds.`
        }
      >
        {/* Usable weight, then the span between the two ceilings. */}
        <rect x={sx(0)} y={top} width={sx(first) - sx(0)} height={barH} rx="4" fill={INK.text} fillOpacity="0.14" />
        <rect x={sx(0)} y={top} width={sx(design_g) - sx(0)} height={barH} rx="4" fill={INK.text} fillOpacity="0.3" />
        <rect
          x={sx(first)}
          y={top}
          width={sx(Math.max(thermal_g, thrust_g)) - sx(first)}
          height={barH}
          fill={STATUS.critical}
          fillOpacity="0.14"
        />

        <line x1={sx(design_g)} x2={sx(design_g)} y1={top - 8} y2={top + barH + 8} stroke={INK.text} strokeWidth="2" />
        <text x={sx(design_g)} y={top - 13} textAnchor="middle" className="ab-tick" fill={INK.secondary}>
          {`${Math.round(design_g)} g as built`}
        </text>

        {marks.map((m, i) => {
          const text = `${m.label} ${Math.round(m.g)} g`;
          // Both ceilings sit near the right-hand end by construction, so a
          // centred label runs off the edge. Nudged back inside rather than
          // clipped, which is why the tick keeps its own exact position.
          const half = (text.length * 6.3) / 2;
          const x = Math.min(Math.max(sx(m.g), PAD.left + half), width - PAD.right - half);
          return (
            <g key={m.label}>
              <line x1={sx(m.g)} x2={sx(m.g)} y1={top - 4} y2={top + barH + 4} stroke={m.color} strokeWidth="2" />
              <text
                x={x}
                y={i === 0 ? top + barH + 18 : top + barH + 32}
                textAnchor="middle"
                className="ab-tick"
                fill={m.color}
              >
                {text}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption>
        {`Flyable up to ${Math.round(first)} g, where ${binds} runs out. `}
        {ceiling.spare_a != null
          ? `At that weight the motors are still ${ceiling.spare_a.toFixed(1)} A short of their ` +
            `rating, so nothing an ammeter could show would have warned you.`
          : "The motors are not what stops it — the aircraft simply runs out of thrust."}
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------------ *
 * The same two limits, read against a gear ratio instead of a throttle.
 *
 * Deliberately the same chart as the throttle crossover: same two colours,
 * same dimensionless fractions of the same two published limits, same red
 * line at 1.0, same shaded span between the crossings. The point of the
 * repetition is that it is the same finding — only the axis belongs to a
 * robot rather than an aircraft.
 *
 * The y axis stops at a little over 2. Both curves come in from the top,
 * because at a small reduction this motor is not marginally over its limits
 * but multiples over them, and a scale that showed the worst of it would
 * squash the part that matters flat against the bottom. What the chart is
 * for is where each curve crosses 1.0.
 * ------------------------------------------------------------------------ */

export function RatioChart({ rows, currentAt, thermalAt, gap, width = 640, height = 250 }) {
  const [hover, setHover] = useState(null);
  const ref = useRef(null);
  const clipId = "ab-ratio-clip";

  const from = rows[0].ratio;
  const to = rows[rows.length - 1].ratio;
  const maxY = 2.2;

  const plotH = height - PAD.top;
  const plotW = width - PAD.left - PAD.right;
  const sx = (n) => PAD.left + ((n - from) / (to - from)) * plotW;
  const sy = (v) => PAD.top + plotH - (v / maxY) * plotH;

  const line = (pick) =>
    rows
      .filter((r) => pick(r) != null)
      .map((r, i) => `${i ? "L" : "M"}${sx(r.ratio).toFixed(2)},${sy(pick(r)).toFixed(2)}`)
      .join("");

  const pick = useCallback(
    (clientX) => {
      const el = ref.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      const t = (((clientX - box.left) / box.width) * width - PAD.left) / plotW;
      const i = Math.round(t * (rows.length - 1));
      setHover(Math.max(0, Math.min(rows.length - 1, i)));
    },
    [rows.length, width, plotW],
  );

  const onKey = (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setHover((h) => {
      const next = (h ?? 0) + (e.key === "ArrowRight" ? 1 : -1);
      return Math.max(0, Math.min(rows.length - 1, next));
    });
  };

  const at = hover != null ? rows[hover] : null;
  const ticks4 = [4, 8, 12, 16, 20, 24, 28].filter((n) => n >= from && n <= to);

  return (
    <figure className="ab-figure">
      <svg
        ref={ref}
        viewBox={`0 0 ${width} ${height + AXIS_BAND}`}
        className="ab-svg"
        role="img"
        aria-label={
          `How much of each limit a held joint uses, against gear ratio. The current rating is ` +
          `cleared at ${currentAt.toFixed(1)} to 1, but the thermal limit not until ` +
          `${thermalAt.toFixed(1)} to 1, so between those two ratios the joint sits inside its ` +
          `published current and still overheats.`
        }
        tabIndex={0}
        onKeyDown={onKey}
        onMouseMove={(e) => pick(e.clientX)}
        onMouseLeave={() => setHover(null)}
        onTouchStart={(e) => pick(e.touches[0].clientX)}
        onTouchMove={(e) => pick(e.touches[0].clientX)}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={PAD.left} y={PAD.top} width={plotW} height={plotH} />
          </clipPath>
        </defs>

        <text x={0} y={PAD.top - 3} className="ab-panel-label" fill={INK.secondary}>
          Share of each limit used <tspan fill={INK.muted}>(1.0 = at the limit)</tspan>
        </text>

        {[0, 0.5, 1, 1.5, 2].map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={sy(t)} y2={sy(t)} stroke={INK.grid} strokeWidth="1" />
            <text x={PAD.left - 8} y={sy(t) + 3.5} textAnchor="end" className="ab-tick" fill={INK.muted}>
              {t.toFixed(1)}
            </text>
          </g>
        ))}

        {/* The gearbox the ammeter never asks for. */}
        {gap && (
          <g>
            <rect
              x={sx(gap.from)}
              y={PAD.top}
              width={sx(gap.to) - sx(gap.from)}
              height={plotH}
              fill="rgba(217, 89, 38, 0.11)"
            />
            {[gap.from, gap.to].map((n) => (
              <line
                key={n}
                x1={sx(n)}
                x2={sx(n)}
                y1={PAD.top}
                y2={PAD.top + plotH}
                stroke={SERIES.current}
                strokeWidth="1"
                strokeDasharray="3 3"
                opacity="0.75"
              />
            ))}
            <text
              x={(sx(gap.from) + sx(gap.to)) / 2}
              y={PAD.top + plotH - 30}
              textAnchor="middle"
              className="ab-band"
              fill={INK.text}
            >
              amps say fine
            </text>
            <text
              x={(sx(gap.from) + sx(gap.to)) / 2}
              y={PAD.top + plotH - 14}
              textAnchor="middle"
              className="ab-band"
              fill={INK.secondary}
            >
              heat says no
            </text>
          </g>
        )}

        {/* 1.0 is failure. An annotation, not a series. */}
        <line
          x1={PAD.left}
          x2={width - PAD.right}
          y1={sy(1)}
          y2={sy(1)}
          stroke={STATUS.critical}
          strokeWidth="2"
        />
        <text x={width - PAD.right} y={sy(1) - 5} textAnchor="end" className="ab-ref" fill={STATUS.critical}>
          at the limit
        </text>

        <g clipPath={`url(#${clipId})`}>
          <path d={line((r) => r.thermal_frac)} fill="none" stroke={SERIES.current} strokeWidth="2" />
          <path d={line((r) => r.current_frac)} fill="none" stroke={SERIES.thrust} strokeWidth="2" />
        </g>

        {/* Direct labels where each curve settles, so the legend is a
            courtesy rather than the only way to read it. */}
        <text x={width - PAD.right - 4} y={sy(rows[rows.length - 1].thermal_frac) - 7} textAnchor="end" className="ab-callout" fill={SERIES.current}>
          heat
        </text>
        <text x={width - PAD.right - 4} y={sy(rows[rows.length - 1].current_frac) + 14} textAnchor="end" className="ab-callout" fill={SERIES.thrust}>
          current
        </text>

        <line x1={PAD.left} x2={width - PAD.right} y1={height} y2={height} stroke={INK.axis} strokeWidth="1" />
        {ticks4.map((n) => (
          <text key={n} x={sx(n)} y={height + 15} textAnchor="middle" className="ab-tick" fill={INK.muted}>
            {`${n}:1`}
          </text>
        ))}
        <text x={PAD.left + plotW / 2} y={height + 31} textAnchor="middle" className="ab-axis-title" fill={INK.secondary}>
          Gear reduction
        </text>

        {at && (
          <g>
            <line x1={sx(at.ratio)} x2={sx(at.ratio)} y1={PAD.top} y2={PAD.top + plotH} stroke={INK.text} strokeWidth="1" strokeDasharray="3 3" opacity="0.6" />
            {at.thermal_frac <= maxY && (
              <circle cx={sx(at.ratio)} cy={sy(at.thermal_frac)} r="4" fill={SERIES.current} stroke={INK.surface} strokeWidth="2" />
            )}
            {at.current_frac != null && at.current_frac <= maxY && (
              <circle cx={sx(at.ratio)} cy={sy(at.current_frac)} r="4" fill={SERIES.thrust} stroke={INK.surface} strokeWidth="2" />
            )}
          </g>
        )}
      </svg>

      <figcaption>
        {at ? (
          <>
            <b>{at.ratio.toFixed(1)}:1</b> — {at.current_a.toFixed(1)} A, {Math.round(at.heat_w)} W of
            heat, settling at {Math.round(at.steady_c)} °C.{" "}
            {at.sustainable ? "Holds indefinitely." : `Holds ${at.seconds_cooled.toFixed(0)} s.`}
          </>
        ) : (
          <>
            Current clears its rating at <b>{currentAt.toFixed(1)}:1</b>, heat not until{" "}
            <b>{thermalAt.toFixed(1)}:1</b>. Hover or use the arrow keys to read a ratio.
          </>
        )}
      </figcaption>
    </figure>
  );
}
