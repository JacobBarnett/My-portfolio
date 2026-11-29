// The thin layer between the shape arithmetic and three.js.
//
// Everything that can be reasoned about — the sphere, the sculpting, which
// shape an asteroid gets, what it is made of — lives in modules with no
// renderer in them and is tested under `node --test`. This file only turns
// those arrays into a BufferGeometry, so there is nothing here worth a test
// that a browser would not catch instantly.

// Named imports, not the three.js namespace.
//
// This used to take `THREE` as an argument, on the reasoning that the file
// then pinned no copy of it. That was wrong, and expensive: webpack can
// tree-shake static property access on a namespace object, but the moment the
// namespace is passed as a value it cannot know which exports the callee
// touches and has to keep every one of them. Doing that here grew
// three.core.js in the bundle by 172 kB uncompressed, about 45 kB gzipped,
// for four hundred lines of arithmetic. Importing the three classes this file
// actually uses costs nothing and tree-shakes properly.
import { BufferAttribute, BufferGeometry, Color } from "three";
import { icosphere, computeNormals } from "./icosphere.mjs";
import { sculpt } from "./shape.mjs";

/**
 * Build geometry and material settings for one asteroid.
 *
 * @param {object} rock   what `rockFor(asteroid)` returned.
 * @param {number} detail icosphere subdivisions; 6 is 81,920 triangles.
 */
export function buildRockGeometry(rock, detail = 6) {
  const ico = icosphere(detail);
  const data = sculpt(ico.positions, ico.count, rock.opts);
  const normals = computeNormals(ico.positions, ico.indices);

  // Surface colour comes from the geometry that is actually there — crater
  // floors darker, rims brighter — rather than from a photograph of the Moon
  // stretched over a shape that is not the Moon's.
  const base = new Color(rock.material.base);
  const colors = new Float32Array(ico.count * 3);
  for (let i = 0; i < ico.count; i++) {
    const shade = data.albedo[i] * rock.material.brightness;
    colors[i * 3] = base.r * shade;
    colors[i * 3 + 1] = base.g * shade;
    colors[i * 3 + 2] = base.b * shade;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(ico.positions, 3));
  geometry.setAttribute("normal", new BufferAttribute(normals, 3));
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  geometry.setIndex(new BufferAttribute(ico.indices, 1));
  geometry.computeBoundingSphere();

  return {
    geometry,
    material: {
      vertexColors: true,
      color: 0xffffff,
      roughness: rock.material.roughness,
      metalness: rock.material.metalness,
    },
    axes: data.axes,
  };
}

/** Fewer triangles on a small screen, where the rock is small anyway. */
export function detailForViewport(width) {
  return width && width < 900 ? 5 : 6;
}
