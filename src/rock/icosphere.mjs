// A sphere with evenly spread vertices.
//
// The old rock was a UV sphere, which crowds vertices at the poles and
// stretches them at the equator. Displacement on top of that resolves fine
// detail at the poles and coarse detail round the middle, and every triangle
// converges on a singularity at each pole, which puckers as soon as you push
// the surface about. Subdividing an icosahedron instead gives near-uniform
// density with no poles at all, so detail lands evenly and costs the same
// everywhere.
//
// Indexed output, because sharing vertices is what lets normals be smoothed
// across a crater rim instead of faceting it.

const T = (1 + Math.sqrt(5)) / 2;

const BASE_VERTS = [
  [-1, T, 0], [1, T, 0], [-1, -T, 0], [1, -T, 0],
  [0, -1, T], [0, 1, T], [0, -1, -T], [0, 1, -T],
  [T, 0, -1], [T, 0, 1], [-T, 0, -1], [-T, 0, 1],
];

const BASE_FACES = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
  [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
  [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
];

/**
 * @param {number} detail  Subdivision count. 0 is the bare icosahedron; each
 *   step quadruples the triangles. 4 is 5,120 triangles, 5 is 20,480.
 * @returns {{positions: Float32Array, indices: Uint32Array, count: number}}
 *   Positions are unit length, so they double as surface directions.
 */
export function icosphere(detail = 4) {
  const verts = BASE_VERTS.map((v) => {
    const l = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / l, v[1] / l, v[2] / l];
  });
  let faces = BASE_FACES.map((f) => [...f]);

  for (let step = 0; step < detail; step++) {
    // A midpoint is shared by the two faces either side of its edge, so it has
    // to be created once and looked up the second time or the mesh comes apart
    // into unwelded triangles and every seam shades as a crack.
    const mid = new Map();
    const midpoint = (a, b) => {
      const key = a < b ? a * 1e7 + b : b * 1e7 + a;
      const found = mid.get(key);
      if (found !== undefined) return found;
      const [ax, ay, az] = verts[a];
      const [bx, by, bz] = verts[b];
      let x = ax + bx;
      let y = ay + by;
      let z = az + bz;
      const l = Math.hypot(x, y, z);
      x /= l;
      y /= l;
      z /= l;
      const idx = verts.push([x, y, z]) - 1;
      mid.set(key, idx);
      return idx;
    };

    const next = [];
    for (const [a, b, c] of faces) {
      const ab = midpoint(a, b);
      const bc = midpoint(b, c);
      const ca = midpoint(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = next;
  }

  const positions = new Float32Array(verts.length * 3);
  for (let i = 0; i < verts.length; i++) {
    positions[i * 3] = verts[i][0];
    positions[i * 3 + 1] = verts[i][1];
    positions[i * 3 + 2] = verts[i][2];
  }

  const indices = new Uint32Array(faces.length * 3);
  for (let i = 0; i < faces.length; i++) {
    indices[i * 3] = faces[i][0];
    indices[i * 3 + 1] = faces[i][1];
    indices[i * 3 + 2] = faces[i][2];
  }

  return { positions, indices, count: verts.length };
}

/** Area-weighted vertex normals. Smooth across shared edges by construction. */
export function computeNormals(positions, indices) {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    const e1x = positions[b] - positions[a];
    const e1y = positions[b + 1] - positions[a + 1];
    const e1z = positions[b + 2] - positions[a + 2];
    const e2x = positions[c] - positions[a];
    const e2y = positions[c + 1] - positions[a + 1];
    const e2z = positions[c + 2] - positions[a + 2];
    // Unnormalised cross product, so its length is twice the triangle area and
    // bigger triangles pull harder. That is the weighting you want.
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    for (const v of [a, b, c]) {
      normals[v] += nx;
      normals[v + 1] += ny;
      normals[v + 2] += nz;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= l;
    normals[i + 1] /= l;
    normals[i + 2] /= l;
  }
  return normals;
}
