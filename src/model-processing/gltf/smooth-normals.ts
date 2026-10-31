import type { Document, Primitive } from '@gltf-transform/core';

const VEC3_SIZE = 3;

const readVertex = (positions: Float32Array, vertex: number): number[] =>
  Array.from(
    positions.subarray(vertex * VEC3_SIZE, vertex * VEC3_SIZE + VEC3_SIZE),
  );

const addFaceNormal = (
  normals: Float32Array,
  positions: Float32Array,
  [a, b, c]: number[],
): void => {
  const [ax, ay, az] = readVertex(positions, a);
  const [bx, by, bz] = readVertex(positions, b);
  const [cx, cy, cz] = readVertex(positions, c);
  const [ux, uy, uz] = [bx - ax, by - ay, bz - az];
  const [vx, vy, vz] = [cx - ax, cy - ay, cz - az];
  // Cross product: its length is twice the triangle area, so bigger faces
  // weigh more in the vertex normal.
  const faceNormal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  for (const vertex of [a, b, c]) {
    for (let axis = 0; axis < VEC3_SIZE; axis++)
      normals[vertex * VEC3_SIZE + axis] += faceNormal[axis];
  }
};

const normalizeAll = (normals: Float32Array): void => {
  for (let offset = 0; offset < normals.length; offset += VEC3_SIZE) {
    const length = Math.hypot(
      normals[offset],
      normals[offset + 1],
      normals[offset + 2],
    );
    if (length === 0) {
      // Unused or degenerate vertex: any unit vector will do.
      normals[offset + 1] = 1;
      continue;
    }
    for (let axis = 0; axis < VEC3_SIZE; axis++)
      normals[offset + axis] /= length;
  }
};

/**
 * Adds area-weighted smooth normals to a welded triangle primitive without
 * them. gltf-transform's `normals()` makes flat normals by unwelding the
 * mesh, which multiplies the vertex count and leaves nothing to simplify.
 */
export const addSmoothNormals = (
  document: Document,
  primitive: Primitive,
): void => {
  const positionAccessor = primitive.getAttribute('POSITION');
  if (!positionAccessor || primitive.getAttribute('NORMAL')) return;

  const vertexCount = positionAccessor.getCount();
  const positions = new Float32Array(vertexCount * VEC3_SIZE);
  const element: number[] = [];
  for (let vertex = 0; vertex < vertexCount; vertex++) {
    positionAccessor.getElement(vertex, element);
    positions.set(element, vertex * VEC3_SIZE);
  }

  const indices = primitive.getIndices();
  const normals = new Float32Array(vertexCount * VEC3_SIZE);
  const triangleCount = (indices?.getCount() ?? vertexCount) / VEC3_SIZE;
  for (let triangle = 0; triangle < triangleCount; triangle++) {
    const corners = [0, 1, 2].map((corner) => {
      const position = triangle * VEC3_SIZE + corner;
      return indices ? indices.getScalar(position) : position;
    });
    addFaceNormal(normals, positions, corners);
  }
  normalizeAll(normals);

  primitive.setAttribute(
    'NORMAL',
    document
      .createAccessor()
      .setType('VEC3')
      .setArray(normals)
      .setBuffer(positionAccessor.getBuffer()),
  );
};
