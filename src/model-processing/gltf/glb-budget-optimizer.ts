import { Logger } from '@nestjs/common';
import type { Document, NodeIO } from '@gltf-transform/core';
import {
  cloneDocument,
  dedup,
  dequantize,
  draco,
  getBounds,
  prune,
  simplify,
  textureCompress,
  transformMesh,
  weld,
} from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { MODEL_PROCESSING } from '../../utils/constants.js';
import { createGltfIo } from './create-gltf-io.js';
import {
  bakeNodeTransforms,
  estimateUsdzBytes,
  getMainScene,
  listTrianglePrimitives,
  readGlbDocument,
} from './gltf-document.helpers.js';
import { addSmoothNormals } from './smooth-normals.js';
import {
  buildPlateFitMatrix,
  formatMegabytes,
  listTextureSizesPx,
} from './glb-budget-optimizer.helpers.js';
import { ModelProcessingError } from '../model-processing.error.js';

const fitToPlate = (document: Document, plateDiameterCm: number): void => {
  const scene = getMainScene(document);
  if (!scene)
    throw new ModelProcessingError('MODEL_INVALID', 'the model has no scene');
  const matrix = buildPlateFitMatrix(getBounds(scene), plateDiameterCm);
  for (const mesh of document.getRoot().listMeshes()) {
    transformMesh(mesh, matrix);
  }
};

// JPEG holds no alpha channel: a material that relied on the texture alpha
// would render with holes, so every material becomes opaque.
const makeMaterialsOpaque = (document: Document): void => {
  for (const material of document.getRoot().listMaterials()) {
    material.setAlphaMode('OPAQUE');
  }
};

/**
 * Turns the raw photogrammetry .glb into the AR-ready one (spec §6):
 * - dedup, weld and prune, with smooth normals added when missing;
 * - JPEG textures (quality 85) of at most 2048 px;
 * - scaled to the plate diameter, centered on X/Z, base at Y = 0;
 * - Draco geometry;
 * - at most 5 MB, and small enough for the .usdz (which has no Draco) too.
 *   Otherwise the textures go down to 1024 px and the mesh is simplified
 *   step by step; MODEL_TOO_LARGE when even the last step does not fit.
 *
 * CPU-heavy (simplify, Draco, sharp): runs inside the model processing
 * worker thread, never on the API event loop (see ModelWorkerRunner).
 *
 * Orientation: glTF is +Y up by definition, so the model is taken as it
 * comes. KIRI's docs say nothing about the axis of its exports.
 */
export class GlbBudgetOptimizer {
  private readonly logger = new Logger(GlbBudgetOptimizer.name);
  private ioPromise?: Promise<NodeIO>;

  async optimize(glb: Buffer, plateDiameterCm: number): Promise<Buffer> {
    const io = await this.getIo();
    const document = await readGlbDocument(io, glb);
    await document.transform(dedup(), dequantize(), weld(), prune());
    for (const primitive of listTrianglePrimitives(document))
      addSmoothNormals(document, primitive);
    await bakeNodeTransforms(document);

    for (const maxTextureSizePx of listTextureSizesPx()) {
      const textured = await this.compressTextures(document, maxTextureSizePx);
      const steps = MODEL_PROCESSING.BUDGET_STEPS.filter(
        (step) => step.maxTextureSizePx === maxTextureSizePx,
      );
      for (const { keptVertexRatio } of steps) {
        const output = await this.buildCandidate(
          io,
          textured,
          keptVertexRatio,
          plateDiameterCm,
        );
        if (output) return output;
      }
    }
    throw new ModelProcessingError(
      'MODEL_TOO_LARGE',
      `no budget step fits ${formatMegabytes(MODEL_PROCESSING.MAX_OUTPUT_BYTES)}`,
    );
  }

  private getIo(): Promise<NodeIO> {
    this.ioPromise ??= createGltfIo();
    return this.ioPromise;
  }

  private async compressTextures(
    document: Document,
    maxTextureSizePx: number,
  ): Promise<Document> {
    const textured = cloneDocument(document);
    await textured.transform(
      textureCompress({
        encoder: sharp,
        targetFormat: 'jpeg',
        quality: MODEL_PROCESSING.JPEG_QUALITY,
        resize: [maxTextureSizePx, maxTextureSizePx],
      }),
    );
    makeMaterialsOpaque(textured);
    return textured;
  }

  // The .glb of one budget step, or null when it (or the .usdz it would
  // become) is over the budget.
  private async buildCandidate(
    io: NodeIO,
    textured: Document,
    keptVertexRatio: number,
    plateDiameterCm: number,
  ): Promise<Buffer | null> {
    const candidate = cloneDocument(textured);
    if (keptVertexRatio < 1) {
      await candidate.transform(
        simplify({
          simplifier: MeshoptSimplifier,
          ratio: keptVertexRatio,
          error: MODEL_PROCESSING.SIMPLIFY_MAX_ERROR,
        }),
        prune(),
      );
    }
    // After simplifying, which may move the outermost vertices.
    fitToPlate(candidate, plateDiameterCm);

    await candidate.transform(draco());
    const glb = Buffer.from(await io.writeBinary(candidate));
    // Estimated from the glb as the converter reads it: Draco decoding splits
    // vertices on attribute seams (×1.5 on a real KIRI scan, Task 10), so the
    // pre-Draco document undercounts the usdz geometry.
    const usdzBytes = Math.round(
      estimateUsdzBytes(await io.readBinary(new Uint8Array(glb))) *
        MODEL_PROCESSING.USDZ_OVERHEAD_FACTOR,
    );

    const fits =
      glb.length <= MODEL_PROCESSING.MAX_OUTPUT_BYTES &&
      usdzBytes <= MODEL_PROCESSING.MAX_OUTPUT_BYTES;
    const textureSizes = candidate
      .getRoot()
      .listTextures()
      .map((texture) => texture.getSize()?.join('x') ?? '?')
      .join(', ');
    this.logger.log(
      `Budget step (textures ${textureSizes}, vertices ×${keptVertexRatio}): ` +
        `glb ${formatMegabytes(glb.length)}, usdz ≈ ${formatMegabytes(usdzBytes)}` +
        (fits ? '' : ' — over budget'),
    );
    return fits ? glb : null;
  }
}
