import { parentPort, workerData } from 'node:worker_threads';
import { createGltfIo } from '../gltf/create-gltf-io.js';
import { GlbBudgetOptimizer } from '../gltf/glb-budget-optimizer.js';
import {
  bakeNodeTransforms,
  readGlbDocument,
} from '../gltf/gltf-document.helpers.js';
import { ModelProcessingError } from '../model-processing.error.js';
import { buildUsdPackageSource } from '../usdz/usd-layer.builder.js';
import type {
  ModelWorkerJob,
  ModelWorkerResult,
} from './model-worker.messages.js';

/**
 * Worker thread entry (one job, then exit): the CPU-heavy model work runs
 * here so the API event loop keeps answering requests meanwhile.
 */
const runJob = async (job: ModelWorkerJob): Promise<ModelWorkerResult> => {
  if (job.kind === 'optimize') {
    const glb = await new GlbBudgetOptimizer().optimize(
      Buffer.from(job.glb),
      job.plateDiameterCm,
    );
    return { ok: true, kind: 'optimize', glb: new Uint8Array(glb) };
  }
  const document = await readGlbDocument(
    await createGltfIo(),
    Buffer.from(job.glb),
  );
  await bakeNodeTransforms(document);
  return {
    ok: true,
    kind: 'usd-source',
    source: buildUsdPackageSource(document),
  };
};

const listTransferables = (result: ModelWorkerResult): ArrayBuffer[] => {
  if (!result.ok) return [];
  const views =
    result.kind === 'optimize'
      ? [result.glb]
      : result.source.textures.map((texture) => texture.data);
  // Only views that own their whole buffer can be moved without copying.
  return views
    .filter(
      (view) =>
        view.byteOffset === 0 && view.byteLength === view.buffer.byteLength,
    )
    .map((view) => view.buffer as ArrayBuffer);
};

const toFailure = (error: unknown): ModelWorkerResult => ({
  ok: false,
  code: error instanceof ModelProcessingError ? error.code : null,
  message:
    error instanceof ModelProcessingError
      ? error.detail
      : error instanceof Error
        ? error.message
        : String(error),
});

const main = async (): Promise<void> => {
  const result = await runJob(workerData as ModelWorkerJob).catch(toFailure);
  const transferables = [...new Set(listTransferables(result))];
  parentPort?.postMessage(result, transferables);
};

void main();
