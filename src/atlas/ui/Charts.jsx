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

/* Validated against the dark surface #141617 in both CVD and normal vision. */
export const INK = {
  surface: "#1a1a19",
  text: "#f0efec",
  secondary: "#c3c2b7",
  muted: "#898781",
  grid: "#2c2c2a",
  axis: "#383835",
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
