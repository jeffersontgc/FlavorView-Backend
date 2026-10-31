import { Document, Primitive } from '@gltf-transform/core';
import { ModelProcessingError } from '../model-processing.error.js';
import {
  buildPlateFitMatrix,
  formatMegabytes,
  listTextureSizesPx,
} from './glb-budget-optimizer.helpers.js';
import { addSmoothNormals } from './smooth-normals.js';

// Column-major 4x4 matrix times a point.
const transformPoint = (matrix: number[], [x, y, z]: number[]): number[] => [
  matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
  matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
  matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
];

describe('buildPlateFitMatrix', () => {
  it('scales the widest horizontal extent to the plate, centers X/Z and grounds the base', () => {
    const bounds = {
      min: [-1, -2, 0] as [number, number, number],
      max: [3, 4, 1] as [number, number, number],
    };

    const matrix = buildPlateFitMatrix(bounds, 27);

    expect(transformPoint(matrix, bounds.min)).toEqual([
      expect.closeTo(-0.135),
      expect.closeTo(0),
      expect.closeTo(-0.03375),
    ]);
    expect(transformPoint(matrix, bounds.max)).toEqual([
      expect.closeTo(0.135),
      expect.closeTo(0.405),
      expect.closeTo(0.03375),
    ]);
  });

  it('uses Z when it is the widest axis', () => {
    const matrix = buildPlateFitMatrix({ min: [0, 0, -5], max: [1, 1, 5] }, 50);

    expect(
      transformPoint(matrix, [0, 0, 5])[2] -
        transformPoint(matrix, [0, 0, -5])[2],
    ).toBeCloseTo(0.5);
  });

  it.each([
    ['a flat point', { min: [1, 0, 1], max: [1, 2, 1] }],
    [
      'empty bounds',
      {
        min: [Infinity, Infinity, Infinity],
        max: [-Infinity, -Infinity, -Infinity],
      },
    ],
  ])('refuses %s with MODEL_INVALID', (_case, bounds) => {
    expect(() => buildPlateFitMatrix(bounds as never, 27)).toThrow(
      ModelProcessingError,
    );
    expect(() => buildPlateFitMatrix(bounds as never, 27)).toThrow(
      'MODEL_INVALID',
    );
  });
});

describe('budget helpers', () => {
  it('tries each texture size once, largest first', () => {
    expect(listTextureSizesPx()).toEqual([2048, 1024]);
  });

  it('formats megabytes', () => {
    expect(formatMegabytes(5 * 1024 * 1024)).toBe('5.00 MB');
  });
});

describe('addSmoothNormals', () => {
  const buildQuad = (document: Document): Primitive => {
    const buffer = document.createBuffer();
    // A flat square on the table (Y = 0), wound to face up.
    const positions = new Float32Array([0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0]);
    return document
      .createPrimitive()
      .setAttribute(
        'POSITION',
        document
          .createAccessor()
          .setType('VEC3')
          .setArray(positions)
          .setBuffer(buffer),
      )
      .setIndices(
        document
          .createAccessor()
          .setType('SCALAR')
          .setArray(new Uint32Array([0, 1, 2, 0, 2, 3]))
          .setBuffer(buffer),
      );
  };

  it('gives a flat face +Y unit normals without adding vertices', () => {
    const document = new Document();
    const quad = buildQuad(document);

    addSmoothNormals(document, quad);

    const normals = quad.getAttribute('NORMAL')!;
    expect(normals.getCount()).toBe(quad.getAttribute('POSITION')!.getCount());
    for (let vertex = 0; vertex < normals.getCount(); vertex++) {
      expect(normals.getElement(vertex, [])).toEqual([
        expect.closeTo(0),
        expect.closeTo(1),
        expect.closeTo(0),
      ]);
    }
  });

  it('leaves existing normals alone', () => {
    const document = new Document();
    const quad = buildQuad(document);
    const existing = document
      .createAccessor()
      .setType('VEC3')
      .setArray(new Float32Array(12).fill(0.5));
    quad.setAttribute('NORMAL', existing);

    addSmoothNormals(document, quad);

    expect(quad.getAttribute('NORMAL')).toBe(existing);
  });
});
