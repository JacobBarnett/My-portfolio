// What a motor is made of, as data.
//
// Separated from the renderer on purpose: these are the published numbers
// and the few derived ones, with no three.js anywhere, so they can be
// tested the same way the physics is. `Motor3D` builds triangles from
// `geometryOf` and the part cards read `partSpecs`, which means the figure
// quoted on a card is the figure the mesh was built from. There is no
// second copy to drift.

/**
 * Miniature bearing designations, to their standard dimensions in mm.
 *
 * Atlas publishes the designation rather than the dimensions, which is
 * better than publishing the dimensions: the designation is a standard, so
 * the numbers follow from it instead of being read off a drawing. Anything
 * not in this table falls back to a shaft-derived guess and says so.
 */
const BEARING_MM = {
  85: { bore: 5, od: 8, width: 2.5 },
  105: { bore: 5, od: 10, width: 4 },
  115: { bore: 5, od: 11, width: 4 },
  695: { bore: 5, od: 13, width: 4 },
  696: { bore: 6, od: 15, width: 5 },
};

/** Parse `"2x 85-2Z"` into a count and the standard dimensions behind it. */
export function bearingSpec(motor) {
  const raw = (motor.bearings ?? "").trim();
  const split = raw.split(/\s*x\s*/i);
  const counted = split.length > 1 && /^\d+$/.test(split[0]);
  const count = counted ? Number(split[0]) : 1;
  const designation = counted ? split.slice(1).join("x").trim() : raw;
  const code = /^(\d+)/.exec(designation)?.[1] ?? null;
  const known = code ? BEARING_MM[code] : null;
  const shaft = motor.shaft_diameter_mm;
  return {
    count,
    designation: designation || null,
    published: known != null,
    bore: known ? known.bore : shaft,
    od: known ? known.od : shaft * 1.8,
    width: known ? known.width : shaft * 0.55,
  };
}

/**
 * Every radius and height the mesh uses, derived once.
 *
 * `buildMotor` and `partSpecs` both read this, so the number quoted on a
 * part card is the same number the triangle was built from. There is no
 * second copy to drift.
 */
export function geometryOf(m) {
  const R = m.diameter_mm / 2;
  const statorR = m.stator_diameter_mm / 2;
  const bearing = bearingSpec(m);

  // The published diameters leave this much room for everything between the
  // stator teeth and the outside world. The proportions below are typical
  // of an outrunner this size; they are not published, and the part cards
  // say so.
  const clearance = Math.max(R - statorR, R * 0.1);
  const wall = clearance * 0.26;
  const ironT = clearance * 0.25;
  const magT = clearance * 0.42;
  const gap = clearance - wall - ironT - magT;

  const baseH = m.base_height_mm;
  const bellH = m.height_mm - baseH;
  const stackH = m.stator_stack_mm;
  const statorY = baseH + bellH * 0.36;

  const hubR = bearing.od / 2 + Math.max(0.35, bearing.od * 0.05);
  const boreR = hubR + 0.1;
  const yokeR = boreR + (statorR - boreR) * 0.3;
  const shoeR = statorR * 0.84;

  const magOut = R - wall - ironT;
  const magIn = magOut - magT;
  const bearingY = stackH / 2 + bearing.width / 2 + Math.min(0.8, bellH * 0.05);

  const shaftTop = m.height_mm + (m.shaft_length_mm ?? m.height_mm * 0.72);
  const shaftBottom = baseH * 0.5;

  return {
    R, statorR, bearing, clearance, wall, ironT, magT, gap,
    baseH, bellH, stackH, statorY, hubR, boreR, yokeR, shoeR,
    magOut, magIn, bearingY, shaftTop, shaftBottom,
    shaftR: m.shaft_diameter_mm / 2,
    layers: Math.max(6, Math.min(16, Math.round(stackH / 0.5))),
  };
}

const mm = (v, places = 2) => Number(v.toFixed(places)).toString();

/**
 * The nine assemblies, with what is published about each one and what is not.
 *
 * This is the text the UI shows; it lives next to the geometry on purpose.
 */
export function partSpecs(motor) {
  const g = geometryOf(motor);
  const b = g.bearing;
  return [
    {
      key: "bell",
      label: "Bell",
      line: `Ø${motor.diameter_mm} × ${motor.height_mm} mm · ${mm(g.wall)} mm wall`,
      body:
        "The can is the rotor. On an outrunner the magnets ride inside the shell and the " +
        "windings stand still, so the whole outside turns with the prop. Drawn translucent, " +
        "because a solid can hides the eight parts worth looking at.",
      source: "diameter and height published, wall thickness derived",
    },
    {
      key: "magnets",
      label: "Magnets",
      line: `${motor.poles} × ${motor.magnet_grade} · ${mm(g.magT)} mm · ${motor.magnet_max_c}°C max`,
      body:
        `SH is the high-temperature grade. ${motor.magnet_max_c}°C is where the run on this ` +
        `page stops, which is ${motor.winding_max_c - motor.magnet_max_c}°C before the winding ` +
        "limit. The magnets failing first is the quieter of the two failures, and the reason " +
        "this page treats them as the binding constraint.",
      source: "count, grade and limit published, thickness derived",
    },
    {
      key: "backiron",
      label: "Back iron",
      line: `${mm(g.ironT)} mm ring · Ø${mm(g.magOut * 2)} mm bore`,
      body:
        "Closes the magnetic circuit behind the magnets so the flux crosses the gap twice " +
        "instead of leaking into the airframe. Some bells are steel and do this job themselves. " +
        "Drawn as a separate ring here because that's the more common build, and it's a guess.",
      source: "not published — entirely derived",
    },
    {
      key: "shaft",
      label: "Shaft",
      line:
        `Ø${motor.shaft_diameter_mm} mm` +
        (motor.shaft_length_mm == null
          ? " · length not published"
          : ` · ${motor.shaft_length_mm} mm exposed`) +
        (motor.shaft_thread ? ` · ${motor.shaft_thread}` : ""),
      body:
        "Pressed into the bell top, so it turns with the can. The thread on the end is the " +
        "propeller mount and the clip at the bottom is what stops the rotor walking off the " +
        "bearings under thrust." +
        (motor.shaft_length_mm == null
          ? " Atlas publishes no exposed length for this frame, so the one drawn is a " +
            "proportion of the body and isn't a figure to measure off the screen."
          : "") +
        (motor.shaft_note ? ` ${motor.shaft_note}` : ""),
      source: [
        "diameter published",
        motor.shaft_length_mm == null ? "length derived" : "length published",
        motor.shaft_note ? "with one disagreement in their own drawing" : null,
      ].filter(Boolean).join(", "),
    },
    {
      key: "bearings",
      label: "Bearings",
      line: `${b.count} × ${b.designation} · Ø${b.bore}/Ø${b.od} × ${b.width} mm`,
      body:
        b.published
          ? `An ${b.designation} is a ${b.bore} mm bore, ${b.od} mm outside, ` +
            `${b.width} mm wide shielded ball bearing. Publishing the designation is more useful ` +
            "than publishing the dimensions would have been, because the numbers then come from " +
            "a standard instead of from my reading of a drawing. The -2Z is why there are no " +
            "balls to see: it means shielded."
          : "Atlas does not publish a designation for this frame, so these are scaled off the " +
            "shaft diameter and should not be trusted.",
      source: b.published ? "designation published, dimensions from the standard" : "derived",
    },
    {
      key: "stator",
      label: "Stator",
      line: `Ø${motor.stator_diameter_mm} × ${motor.stator_stack_mm} mm · ${motor.slots} slots · ${mm(g.gap)} mm gap`,
      body:
        `${motor.slots} slots against ${motor.poles} poles. Laminated to break up eddy currents, ` +
        "and the stack height is most of what decides how much torque this frame can make. The " +
        `air gap is whatever is left of the ${mm(g.clearance)} mm between your stator and bell ` +
        "diameters once the wall, back iron and magnet are taken out of it. That makes it a " +
        "consequence of how I split those, so treat it as mine rather than yours.",
      source: "diameters, stack and slot count published, gap derived",
    },
    {
      key: "windings",
      label: "Windings",
      line: `${motor.slots} coils · class ${motor.insulation_class} · ${motor.winding_max_c}°C max`,
      body:
        "Every watt of copper loss in the model lands here. I²Rm is the term that runs away at " +
        "high throttle, so these are the parts that glow. Turn count and wire gauge are not " +
        "published, which is fine: you publish the thing they add up to, as a resistance.",
      source: "slot count, insulation class and limit published, winding derived",
    },
    {
      key: "base",
      label: "Base & mount",
      line:
        `${motor.mount_spacing_mm} mm square · ${motor.mount_thread} · ` +
        `${motor.base_height_mm} mm thick`,
      body:
        "The only part of the motor the airframe actually touches, and the one dimension on " +
        "this list a customer checks first. Four holes on a published square is the difference " +
        "between a drop-in and a redesign.",
      source: "published",
    },
    {
      key: "leads",
      label: "Phase leads",
      line: "3 phases · gauge not published",
      body:
        `Three wires out of ${motor.slots} coils, because the slots are wound in three groups ` +
        "and terminated wye or delta. Length, gauge and termination are all unpublished, so this " +
        "is the one part on the list drawn purely from convention.",
      source: "not published — entirely derived",
    },
  ];
}
