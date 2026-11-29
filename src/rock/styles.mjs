// Which rock an asteroid gets.
//
// Three shapes survived review, and the choice between them is seeded from the
// asteroid's designation rather than rolled at render time, so a given rock
// always looks like itself — across reloads, across visits, and across the two
// places it is drawn.
//
// The metal finish is the part worth explaining. The brief was to make it
// rare. It would have been easy to roll a one-in-fifty chance, but the data
// already answers the question: of the fifty real targets, exactly one is an
// M-type, 163899 (2003 SD220), at 89% iron. So metal is tied to composition
// class instead. It is rare because metal is rare, the right asteroid is the
// metallic one every time, and nothing about it is invented.

/** The three shapes that were approved. Everything else was dropped. */
export const STYLES = {
  weathered: {
    key: "weathered",
    label: "Weathered",
    // Most small bodies have been sitting there being hit for a very long
    // time, so the ordinary case is the common one.
    weight: 45,
    opts: {},
  },
  battered: {
    key: "battered",
    label: "Battered",
    weight: 35,
    opts: { craterCount: 260, craterMax: 0.22 },
  },
  primordial: {
    key: "primordial",
    label: "Primordial",
    // A surface this unmarked means it is young, or something resurfaces it.
    // Neither is the common case, so it is the least common shape.
    weight: 20,
    opts: { lobes: 0.3, facets: 0.04, gravel: 0.012, craterCount: 24, craterMax: 0.34 },
  },
};

/**
 * Surface finishes, keyed by what the asteroid is made of.
 *
 * `base` is the rock's colour before albedo, `roughness` and `metalness` go
 * straight to the renderer.
 */
export const MATERIALS = {
  stony: { key: "stony", base: 0x6f675c, roughness: 0.95, metalness: 0.05 },
  carbon: { key: "carbon", base: 0x3a3a3c, roughness: 0.99, metalness: 0.02 },
  metallic: { key: "metallic", base: 0x9aa3ad, roughness: 0.38, metalness: 0.85 },
};

const CLASS_MATERIAL = {
  S: "stony",
  C: "carbon",
  B: "carbon",
  M: "metallic",
};

/**
 * A stable positive integer from a designation.
 *
 * FNV-1a, because designations are short strings like "99942" and "2013 NX"
 * and a weak hash over those collides readily — two real asteroids sharing a
 * rock would be the one bug nobody would think to look for.
 */
export function seedFromId(id) {
  const text = String(id ?? "");
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h >>> 0) + 1; // never zero: the noise seeds treat zero as a special case
}

/** Pick a shape for a designation, weighted, and the same every time. */
export function styleFor(id) {
  const entries = Object.values(STYLES);
  const total = entries.reduce((a, s) => a + s.weight, 0);
  // A second, differently-salted hash, so the shape choice does not correlate
  // with the shape's own noise seed and every style gets every kind of rock.
  const pick = (Math.imul(seedFromId(id) ^ 0x7f4a7c15, 0x2545f491) >>> 8) % total;
  let run = 0;
  for (const s of entries) {
    run += s.weight;
    if (pick < run) return s.key;
  }
  return entries[entries.length - 1].key;
}

/**
 * The finish for a composition class, with measured albedo brightening it.
 *
 * Albedo is missing for most targets and nonsensical for a few, so it is
 * clamped rather than trusted: a value out of range brightens nothing instead
 * of producing a black rock or a white one.
 */
export function materialFor(compositionClass, albedo) {
  const mat = MATERIALS[CLASS_MATERIAL[compositionClass] ?? "stony"];
  const a = typeof albedo === "number" && Number.isFinite(albedo) && albedo > 0 && albedo <= 1 ? albedo : null;
  // Asteroid albedos run from about 0.03 to 0.4. Map that onto a modest
  // brightness range; unknown sits in the middle at 1.
  const brightness = a === null ? 1 : Math.min(1.45, Math.max(0.62, 0.62 + (a / 0.4) * 0.78));
  return { ...mat, brightness, albedoKnown: a !== null };
}

/**
 * Everything a renderer needs for one asteroid, from the asteroid.
 *
 * Takes the record as the engine supplies it, so the caller never has to know
 * which field drives what.
 */
export function rockFor(asteroid) {
  const id = asteroid?.des ?? asteroid?.id ?? asteroid?.name ?? "unknown";
  const seed = seedFromId(id);
  const style = styleFor(id);
  return {
    id: String(id),
    seed,
    style,
    label: STYLES[style].label,
    opts: { ...STYLES[style].opts, seed },
    material: materialFor(asteroid?.composition_class, asteroid?.albedo),
  };
}
