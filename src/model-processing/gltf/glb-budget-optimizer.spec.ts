import type { Document, NodeIO } from '@gltf-transform/core';
import { getBounds } from '@gltf-transform/functions';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  buildHeavyGlb,
  buildKiriLikeGlb,
  buildMeshlessGlb,
  buildTriangleSoupGlb,
  readGlbJson,
} from '../../../test/support/gltf-fixtures.js';
import { MODEL_PROCESSING } from '../../utils/constants.js';
import { ModelProcessingError } from '../model-processing.error.js';
import { createGltfIo } from './create-gltf-io.js';
import { GlbBudgetOptimizer } from './glb-budget-optimizer.js';
import {
  getMainScene,
  listTrianglePrimitives,
} from './gltf-document.helpers.js';

const FIXTURE_PATH = resolve(
  import.meta.dirname,
  '../../../test/fixtures/plate.glb',
);
const MILLIMETER = 0.001;
const HEAVY_TIMEOUT_MS = 180_000;
const MAX_FIRST_STEP_TEXTURE_PX = 2048;
const MAX_REDUCED_TEXTURE_PX = 1024;

interface PlacedModel {
  minY: number;
  centerX: number;
  centerZ: number;
  horizontalExtent: number;
}

const measure = (document: Document): PlacedModel => {
  const { min, max } = getBounds(getMainScene(document)!);
  return {
    minY: min[1],
    centerX: (min[0] + max[0]) / 2,
    centerZ: (min[2] + max[2]) / 2,
    horizontalExtent: Math.max(max[0] - min[0], max[2] - min[2]),
  };
};

const countVertices = (document: Document): number =>
  listTrianglePrimitives(document).reduce(
    (total, primitive) =>
      total + (primitive.getAttribute('POSITION')?.getCount() ?? 0),
    0,
  );

const captureError = async (
  promise: Promise<unknown>,
): Promise<ModelProcessingError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ModelProcessingError) return error;
    throw error;
  }
  throw new Error('Expected a ModelProcessingError');
};

describe('GlbBudgetOptimizer', () => {
  let io: NodeIO;
  let optimizer: GlbBudgetOptimizer;
  let fixture: Buffer;

  const expectPlacedOnPlate = (
    document: Document,
    plateDiameterCm: number,
  ): void => {
    const placed = measure(document);
    expect(Math.abs(placed.minY)).toBeLessThanOrEqual(MILLIMETER);
    expect(Math.abs(placed.centerX)).toBeLessThanOrEqual(MILLIMETER);
    expect(Math.abs(placed.centerZ)).toBeLessThanOrEqual(MILLIMETER);
    expect(
      Math.abs(placed.horizontalExtent - plateDiameterCm / 100),
    ).toBeLessThanOrEqual(2 * MILLIMETER);
  };

  beforeAll(async () => {
    io = await createGltfIo();
    fixture = await readFile(FIXTURE_PATH);
    optimizer = new GlbBudgetOptimizer();
  });

  describe('on the fake provider fixture (test/fixtures/plate.glb)', () => {
    let output: Buffer;
    let document: Document;

    beforeAll(async () => {
      output = await optimizer.optimize(fixture, 27);
      document = await io.readBinary(new Uint8Array(output));
    }, HEAVY_TIMEOUT_MS);

    it('fits the 5 MB budget', () => {
      expect(output.length).toBeLessThanOrEqual(
        MODEL_PROCESSING.MAX_OUTPUT_BYTES,
      );
    });

    it('rests on Y = 0, centered on X/Z, 27 cm across', () => {
      expectPlacedOnPlate(document, 27);
    });

    it('re-encodes every texture as a JPEG of at most 2048 px', () => {
      const textures = document.getRoot().listTextures();
      expect(textures.length).toBeGreaterThan(0);
      for (const texture of textures) {
        expect(texture.getMimeType()).toBe('image/jpeg');
        expect(
          Math.max(...(texture.getSize() ?? [Infinity])),
        ).toBeLessThanOrEqual(MAX_FIRST_STEP_TEXTURE_PX);
      }
    });

    it('compresses the geometry with Draco and keeps every material opaque', () => {
      const json = readGlbJson(output);
      expect(json.extensionsUsed).toContain('KHR_draco_mesh_compression');
      expect(json.extensionsRequired).toContain('KHR_draco_mesh_compression');
      expect(
        document
          .getRoot()
          .listMaterials()
          .map((material) => material.getAlphaMode()),
      ).toEqual(['OPAQUE']);
    });

    it('keeps smooth normals on the mesh', () => {
      expect(
        listTrianglePrimitives(document).every(
          (primitive) => primitive.getAttribute('NORMAL') !== null,
        ),
      ).toBe(true);
    });
  });

  it.each([10, 60])(
    'scales the fixture to a %i cm plate',
    async (plateDiameterCm) => {
      const output = await optimizer.optimize(fixture, plateDiameterCm);

      expectPlacedOnPlate(
        await io.readBinary(new Uint8Array(output)),
        plateDiameterCm,
      );
    },
    HEAVY_TIMEOUT_MS,
  );

  it(
    'places a KIRI-shaped download (Z-up mesh under a rotated node, ×2.76 scale) upright on the plate',
    async () => {
      const output = await optimizer.optimize(await buildKiriLikeGlb(io), 23);
      const document = await io.readBinary(new Uint8Array(output));

      expectPlacedOnPlate(document, 23);
      expect(output.length).toBeLessThanOrEqual(
        MODEL_PROCESSING.MAX_OUTPUT_BYTES,
      );
      const texture = document.getRoot().listTextures()[0];
      expect(texture.getMimeType()).toBe('image/jpeg');
      expect(texture.getSize()).toEqual([
        MAX_FIRST_STEP_TEXTURE_PX,
        MAX_FIRST_STEP_TEXTURE_PX,
      ]);
      // Upright: the widest ring (the cake base) lies on the table, not on top.
      const positions =
        listTrianglePrimitives(document)[0].getAttribute('POSITION')!;
      const { max } = getBounds(getMainScene(document)!);
      const radiusAt = (isBase: boolean): number => {
        const element: number[] = [];
        let widest = 0;
        for (let i = 0; i < positions.getCount(); i++) {
          positions.getElement(i, element);
          const isNearBase = element[1] < max[1] * 0.1;
          const isNearTop = element[1] > max[1] * 0.9;
          if ((isBase && isNearBase) || (!isBase && isNearTop))
            widest = Math.max(widest, Math.hypot(element[0], element[2]));
        }
        return widest;
      };
      expect(radiusAt(true)).toBeGreaterThan(radiusAt(false));
    },
    HEAVY_TIMEOUT_MS,
  );

  it(
    'steps the textures down to 1024 px and simplifies the mesh until a heavy model fits',
    async () => {
      const heavy = await buildHeavyGlb(io, 320, 2048);
      const inputVertices = countVertices(
        await io.readBinary(new Uint8Array(heavy)),
      );

      const output = await optimizer.optimize(heavy, 27);
      const document = await io.readBinary(new Uint8Array(output));

      expect(output.length).toBeLessThanOrEqual(
        MODEL_PROCESSING.MAX_OUTPUT_BYTES,
      );
      expect(
        Math.max(...document.getRoot().listTextures()[0].getSize()!),
      ).toBeLessThanOrEqual(MAX_REDUCED_TEXTURE_PX);
      expect(countVertices(document)).toBeLessThan(inputVertices);
      expectPlacedOnPlate(document, 27);
    },
    HEAVY_TIMEOUT_MS,
  );

  it(
    'gives up with MODEL_TOO_LARGE (final) when even the last step does not fit',
    async () => {
      const error = await captureError(
        optimizer.optimize(await buildTriangleSoupGlb(io, 60_000), 27),
      );

      expect(error.code).toBe('MODEL_TOO_LARGE');
      expect(error.retryable).toBe(false);
    },
    HEAVY_TIMEOUT_MS,
  );

  it.each([
    [
      'random bytes',
      async () =>
        Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 31) % 256)),
    ],
    [
      'a truncated .glb',
      async () => fixture.subarray(0, Math.floor(fixture.length / 2)),
    ],
    ['a .glb without a mesh', async () => buildMeshlessGlb(io)],
    ['an empty buffer', async () => Buffer.alloc(0)],
  ])('rejects %s with MODEL_INVALID', async (_case, buildInput) => {
    const error = await captureError(
      optimizer.optimize(await buildInput(), 27),
    );

    expect(error.code).toBe('MODEL_INVALID');
    expect(error.failureReason).toBe(
      'El modelo que devolvió KIRI está dañado. Intenta de nuevo.',
    );
  });
});
