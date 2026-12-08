// Atlas's published catalogue, transcribed from their own spec pages on
// 2026-11-30, plus the one motor they have published test data for.
//
// Every figure here came from atlasmotion.com. Nothing is estimated, and
// anything Atlas does not publish is `null` rather than a guess, because a
// plausible invented constant is far more dangerous in a design tool than a
// missing one. `unpublished` on each variant says what is absent and why.
//
// Two things worth knowing about the source:
//
//   1. Atlas publishes no thrust, efficiency or propeller pairing for any
//      motor in the catalogue. That is the gap this project fills.
//   2. The Kv selector on each product page currently serves the lowest Kv's
//      specification table for every option, so only one variant per frame
//      size has published electrical constants. The others are listed here
//      with their Kv and nothing else, which is all that is actually known.

/** Where every number in this file came from. */
export const SOURCE = {
  catalogue: "https://atlasmotion.com/order",
  read_on: "2026-11-30",
  note: "Internal resistance includes lead wires. Motor weight includes lead wires.",
};

/**
 * The three frame sizes.
 *
 * `variants` holds every Kv Atlas lists. Only those with `rm_ohm` can be
 * modelled; the rest are catalogued so the tool can say "Atlas lists this but
 * has not published its constants" instead of pretending it does not exist.
 */
export const MOTORS = [
  {
    id: "2206.5",
    name: "Atlas Pathfinder 2206.5",
    cells: [2, 6],
    poles: 14,
    slots: 12,
    magnet_grade: "N42SH",
    magnet_max_c: 150,
    winding_max_c: 180,
    insulation_class: "H",
    bearings: "2x 85-2Z",
    mass_g: 48,
    height_mm: 18.25,
    base_height_mm: 3.0,
    shaft_length_mm: 13.25,
    shaft_diameter_mm: 5,
    shaft_note: null,
    diameter_mm: 29.05,
    stator_diameter_mm: 22,
    stator_stack_mm: 6.5,
    mount_spacing_mm: 16,
    mount_thread: "M3x0.5",
    shaft_thread: "M5x0.8",
    variants: [
      { kv: 1550, peak_a: 23, i0_a: 0.79, rm_ohm: 0.14 },
      { kv: 1700, peak_a: null, i0_a: null, rm_ohm: null, unpublished: "specs not served" },
      { kv: 1850, peak_a: null, i0_a: null, rm_ohm: null, unpublished: "specs not served" },
    ],
  },
  {
    id: "3115",
    name: "Atlas Pathfinder 3115",
    cells: [4, 6],
    poles: 14,
    slots: 12,
    magnet_grade: "N42SH",
    magnet_max_c: 150,
    winding_max_c: 180,
    insulation_class: "H",
    bearings: "2x 105-2Z",
    mass_g: 125,
    height_mm: 31.0,
    base_height_mm: 4.0,
    shaft_length_mm: 15.0,
    shaft_diameter_mm: 5,
    shaft_note: null,
    diameter_mm: 37.8,
    stator_diameter_mm: 31,
    stator_stack_mm: 15,
    mount_spacing_mm: 19,
    mount_thread: "M3x0.5",
    shaft_thread: "M5x0.8",
    variants: [
      { kv: 760, peak_a: 40, i0_a: 0.99, rm_ohm: 0.085 },
      { kv: 870, peak_a: null, i0_a: null, rm_ohm: null, unpublished: "specs not served" },
      { kv: 1000, peak_a: null, i0_a: null, rm_ohm: null, unpublished: "specs not served" },
      // The motor in Atlas's own test article. It is not in the catalogue at
      // all, and no constants are published for it anywhere on the site.
      {
        kv: 1100,
        peak_a: null,
        i0_a: null,
        rm_ohm: null,
        unpublished: "tested in Atlas Testing (2026-09-15) but not catalogued",
      },
    ],
  },
  {
    id: "4112",
    name: "Atlas Pathfinder 4112",
    cells: [4, 8],
    poles: 14,
    slots: 12,
    magnet_grade: "N40SH",
    magnet_max_c: 150,
    winding_max_c: 180,
    insulation_class: "H",
    bearings: "2x 695-2Z",
    mass_g: 180,
    height_mm: 28.8,
    base_height_mm: 4.0,
    // Atlas publishes no shaft length for this one.
    shaft_length_mm: null,
    shaft_diameter_mm: 4,
    shaft_note: "Specification table lists 4 mm; the dimension drawing labels it 3.95 mm.",
    diameter_mm: 46.5,
    stator_diameter_mm: 40.6,
    stator_stack_mm: 12,
    mount_spacing_mm: 25,
    mount_thread: "M3x0.5",
    shaft_thread: null,
    variants: [
      { kv: 450, peak_a: 49, i0_a: 0.64, rm_ohm: 0.1 },
      { kv: 520, peak_a: null, i0_a: null, rm_ohm: null, unpublished: "specs not served" },
      { kv: 600, peak_a: null, i0_a: null, rm_ohm: null, unpublished: "specs not served" },
    ],
  },
];

/**
 * The only measured performance Atlas has published, from "Atlas Testing",
 * 15 September 2026.
 *
 * The caveats are part of the data, not footnotes to it. Atlas states plainly
 * that these peaks happened at different moments in the run, so treating them
 * as one operating point is an assumption the reader has to be told about
 * every single time it is made.
 */
export const PUBLISHED_RUN = {
  source: "https://atlasmotion.com/writing/atlas-testing/",
  dated: "2026-09-15",
  // Atlas recorded thermal video of this run and published it. It is the one
  // measurement that would replace the flat colour in the thermal view with a
  // real field, so it is cited where that view is, not buried in a footnote.
  thermal_recording: "https://atlasmotion.com/media/thermal-test",
  motor: "3115",
  kv: 1100,
  propeller: { diameter_in: 10, pitch_in: 5, blades: 3 },
  run_seconds: 27.19,
  full_command_from_s: 19.32,
  full_command_to_s: 25.06,
  peak_current_a: 105.4,
  peak_electrical_w: 2300,
  peak_electrical_at_s: 19.41,
  peak_thrust_kgf: 4.425,
  peak_thrust_at_s: 19.96,
  peak_rpm: 13329,
  caveats: [
    "These peaks occurred at different moments during the run.",
    "They do not represent a single operating point or continuous ratings.",
    "No battery voltage, cell count, ESC or ambient temperature is published.",
    "No constants are published for the 1100 Kv variant that was tested.",
  ],
};

/**
 * The thermal recording Atlas published with that run, read off the camera's
 * own overlay.
 *
 * Their article links an infrared video of the 3115 test. These are the
 * figures its heads-up display prints, sampled across the 66.87 seconds of
 * footage: scene maximum, scene centre and scene minimum, in Celsius, with
 * the camera's own elapsed clock.
 *
 * Two things about it matter before anybody compares a model to it.
 *
 * It is a surface measurement. A thermal camera sees the outside of things,
 * so the hottest pixel is a lead or a casing, never the winding inside. The
 * winding was hotter than any number here.
 *
 * And the run does not start when the recording does. The scene sits at
 * 37.5 C for the first thirty seconds, which is the motor warm from handling
 * and nothing more. Power begins around T+30, which puts the 198.5 C peak at
 * roughly 21 seconds into a 27.19 second run, inside the window their
 * article says full command was held.
 */
export const PUBLISHED_THERMAL = {
  source: "https://atlasmotion.com/media/thermal-test",
  recorded: "2026-08-27",
  motor: "3115",
  emissivity: 0.97,
  distance_m: 1.5,
  duration_s: 66.87,
  /** The scene is flat at this until power starts; it is not the test. */
  idle_max_c: 37.5,
  /** Where the run appears to begin in the recording. */
  power_from_s: 30,
  ambient_c: 20,
  peak_max_c: 198.5,
  peak_at_s: 51.47,
  samples: [
    { t: 0.01, max_c: 37.8, centre_c: 29.5, min_c: 20.0 },
    { t: 10.31, max_c: 37.7, centre_c: 29.1, min_c: 20.0 },
    { t: 20.59, max_c: 37.5, centre_c: 29.0, min_c: 19.9 },
    { t: 25.71, max_c: 37.0, centre_c: 27.1, min_c: 20.0 },
    { t: 30.82, max_c: 39.2, centre_c: 27.1, min_c: 20.1 },
    { t: 36.05, max_c: 57.0, centre_c: 27.4, min_c: 20.0 },
    { t: 41.18, max_c: 87.2, centre_c: 30.1, min_c: 20.0 },
    { t: 46.29, max_c: 151.1, centre_c: 34.0, min_c: 20.0 },
    { t: 51.47, max_c: 198.5, centre_c: 44.3, min_c: 18.3 },
    { t: 56.58, max_c: 166.3, centre_c: 44.7, min_c: 18.6 },
    { t: 61.80, max_c: 148.4, centre_c: 46.3, min_c: 18.2 },
    { t: 66.80, max_c: 137.6, centre_c: 46.0, min_c: 18.4 },
  ],
  caveats: [
    "A camera reads surfaces, so the winding was hotter than the hottest pixel here.",
    "The scene is flat at 37.5 C for the first thirty seconds; power starts around T+30.",
    "Emissivity is the camera's 0.97 setting, not a measured property of the parts.",
    "The tested motor is the 1100 Kv variant, whose constants Atlas does not publish.",
  ],
};

/** Look up one frame size. */
export const motorById = (id) => MOTORS.find((m) => m.id === id) ?? null;

/**
 * One modelled variant, flattened into the shape the physics takes.
 *
 * Returns null when Atlas has not published that variant's constants, which
 * the caller is expected to surface rather than fall back on a neighbour.
 */
export function variant(id, kv) {
  const motor = motorById(id);
  if (!motor) return null;
  const v = motor.variants.find((x) => x.kv === kv);
  if (!v || v.rm_ohm == null) return null;
  return {
    id,
    name: motor.name,
    kv: v.kv,
    rm_ohm: v.rm_ohm,
    i0_a: v.i0_a,
    peak_a: v.peak_a,
    cells: motor.cells,
    mass_g: motor.mass_g,
    magnet_max_c: motor.magnet_max_c,
    winding_max_c: motor.winding_max_c,
  };
}

/** Every variant that can actually be modelled. */
export const modelled = () =>
  MOTORS.flatMap((m) =>
    m.variants.filter((v) => v.rm_ohm != null).map((v) => variant(m.id, v.kv)),
  );
