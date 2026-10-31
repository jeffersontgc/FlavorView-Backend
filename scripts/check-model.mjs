/**
 * Manual check of the model pipeline (Task 5): runs the real optimizer and
 * USDZ converter on test/fixtures/plate.glb and prints what AR needs.
 *
 * Uses the compiled code, so build first:
 *   yarn build && node scripts/check-model.mjs [plateDiameterCm=27] [input.glb]
 *
 * Needs Python with usd-core (src/model-processing/usdz/requirements.txt);
 * USD_PYTHON_BIN overrides the interpreter (default `py` / `python3`).
 */
import { getBounds } from '@gltf-transform/functions';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createGltfIo } from '../dist/model-processing/gltf/create-gltf-io.js';
import { GltfModelOptimizer } from '../dist/model-processing/gltf-model-optimizer.js';
import { PythonUsdzConverter } from '../dist/model-processing/usdz/python-usdz-converter.js';
import { inspectUsdzLayout } from '../dist/model-processing/usdz/usdz-layout.js';
import { ModelWorkerRunner } from '../dist/model-processing/worker/model-worker-runner.js';

const FIXTURE_PATH = resolve(import.meta.dirname, '../test/fixtures/plate.glb');
const DEFAULT_PLATE_DIAMETER_CM = 27;
const MAX_OUTPUT_BYTES = 5 * 1024 * 1024;
const DRACO_EXTENSION = 'KHR_draco_mesh_compression';
const USD_PYTHON_BIN =
  process.env.USD_PYTHON_BIN || (process.platform === 'win32' ? 'py' : 'python3');

// Reads the stage back with usd-core and runs the ARKit checker (the same
// rules as `usdchecker --arkit`, which the usd-core wheel does not ship).
const USD_INSPECT_SCRIPT = `
import json, sys
from pxr import Usd, UsdGeom, UsdUtils
stage = Usd.Stage.Open(sys.argv[1])
cache = UsdGeom.BBoxCache(Usd.TimeCode.Default(), [UsdGeom.Tokens.default_])
box = cache.ComputeWorldBound(stage.GetPseudoRoot()).ComputeAlignedRange()
checker = UsdUtils.ComplianceChecker(arkit=True)
checker.CheckCompliance(sys.argv[1])
print(json.dumps({
  "rootLayer": stage.GetRootLayer().identifier.split("[")[-1].rstrip("]"),
  "upAxis": UsdGeom.GetStageUpAxis(stage),
  "metersPerUnit": UsdGeom.GetStageMetersPerUnit(stage),
  "defaultPrim": str(stage.GetDefaultPrim().GetPath()),
  "meshes": [str(p.GetPath()) for p in stage.Traverse() if p.IsA(UsdGeom.Mesh)],
  "bboxMin": list(box.GetMin()), "bboxMax": list(box.GetMax()),
  "arkitErrors": list(checker.GetErrors()),
  "arkitFailedChecks": list(checker.GetFailedChecks()),
  "arkitWarnings": list(checker.GetWarnings()),
}))
`;

const formatBytes = (bytes) =>
  `${bytes} bytes (${(bytes / 1024 / 1024).toFixed(2)} MB)${bytes <= MAX_OUTPUT_BYTES ? '' : ' OVER 5 MB'}`;
const formatVector = (vector) => `[${vector.map((value) => value.toFixed(4)).join(', ')}]`;

const describeGlb = async (io, glb, plateDiameterCm) => {
  const document = await io.readBinary(new Uint8Array(glb));
  const root = document.getRoot();
  const { min, max } = getBounds(root.getDefaultScene() ?? root.listScenes()[0]);
  const extentX = max[0] - min[0];
  const extentZ = max[2] - min[2];
  console.log('--- optimized .glb');
  console.log(`size: ${formatBytes(glb.length)}`);
  console.log(`bbox min ${formatVector(min)}  max ${formatVector(max)} (m)`);
  console.log(`min Y: ${min[1].toFixed(5)} m (target 0)`);
  console.log(`center X/Z: ${((min[0] + max[0]) / 2).toFixed(5)}, ${((min[2] + max[2]) / 2).toFixed(5)} (target 0, 0)`);
  console.log(`extent X ${extentX.toFixed(5)} m, Z ${extentZ.toFixed(5)} m, max ${Math.max(extentX, extentZ).toFixed(5)} m (target ${(plateDiameterCm / 100).toFixed(3)} for ${plateDiameterCm} cm)`);
  for (const texture of root.listTextures())
    console.log(`texture: ${texture.getSize()?.join('x')} ${texture.getMimeType()} ${texture.getImage()?.length} bytes`);
  const extensions = root.listExtensionsUsed().map((extension) => extension.extensionName);
  console.log(`extensions: ${extensions.join(', ')}`);
  console.log(`Draco present: ${extensions.includes(DRACO_EXTENSION)}`);
  const triangles = root.listMeshes().flatMap((mesh) => mesh.listPrimitives())
    .reduce((total, primitive) => total + (primitive.getIndices()?.getCount() ?? 0) / 3, 0);
  console.log(`triangles: ${triangles}`);
};

const describeUsdz = (usdz) => {
  console.log('--- .usdz');
  console.log(`size: ${formatBytes(usdz.length)}`);
  const { entries, problems } = inspectUsdzLayout(usdz);
  console.log(`first entry: ${entries[0]?.name}`);
  for (const entry of entries)
    console.log(`  ${entry.name}: method ${entry.compressionMethod === 0 ? 'stored' : entry.compressionMethod}, data offset ${entry.dataOffset} (mod 64 = ${entry.dataOffset % 64}), ${entry.sizeBytes} bytes`);
  console.log(`layout problems: ${problems.length === 0 ? 'none' : problems.join('; ')}`);

  const workDir = mkdtempSync(join(tmpdir(), 'check-usdz-'));
  try {
    const usdzPath = join(workDir, 'model.usdz');
    writeFileSync(usdzPath, usdz);
    const report = JSON.parse(
      execFileSync(USD_PYTHON_BIN, ['-W', 'ignore::DeprecationWarning', '-c', USD_INSPECT_SCRIPT, usdzPath], { encoding: 'utf8' }).trim().split('\n').at(-1),
    );
    console.log(`upAxis: ${report.upAxis}, metersPerUnit: ${report.metersPerUnit}, defaultPrim: ${report.defaultPrim}`);
    console.log(`meshes: ${report.meshes.join(', ')}`);
    console.log(`USD bbox min ${formatVector(report.bboxMin)} max ${formatVector(report.bboxMax)}`);
    console.log(`ARKit checker (usdchecker --arkit rules): errors ${JSON.stringify(report.arkitErrors)}, failed checks ${JSON.stringify(report.arkitFailedChecks)}, warnings ${JSON.stringify(report.arkitWarnings)}`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
};

const checkCorruptInput = async (optimizer, converter) => {
  console.log('--- corrupt input');
  const corrupt = Buffer.from('glTF this is not a model');
  for (const [label, run] of [
    ['optimizer', () => optimizer.optimize(corrupt, DEFAULT_PLATE_DIAMETER_CM)],
    ['converter', () => converter.convert(corrupt)],
  ]) {
    try {
      await run();
      console.log(`${label}: UNEXPECTEDLY ACCEPTED`);
    } catch (error) {
      console.log(`${label}: rejected with ${error.name} (${error.code}, retryable ${error.retryable}): ${error.message}`);
    }
  }
};

const main = async () => {
  const plateDiameterCm = Number(process.argv[2] ?? DEFAULT_PLATE_DIAMETER_CM);
  const inputPath = resolve(process.argv[3] ?? FIXTURE_PATH);
  const input = readFileSync(inputPath);
  console.log(`input: ${inputPath}, ${formatBytes(input.length)}`);

  const workerRunner = new ModelWorkerRunner();
  const optimizer = new GltfModelOptimizer(workerRunner);
  const converter = new PythonUsdzConverter({ usdPythonBin: USD_PYTHON_BIN }, workerRunner);
  await converter.onModuleInit();

  let startedAt = Date.now();
  const glb = await optimizer.optimize(input, plateDiameterCm);
  console.log(`optimize: ${Date.now() - startedAt} ms`);
  startedAt = Date.now();
  const usdz = await converter.convert(glb);
  console.log(`convert: ${Date.now() - startedAt} ms`);

  await describeGlb(await createGltfIo(), glb, plateDiameterCm);
  describeUsdz(usdz);
  await checkCorruptInput(optimizer, converter);

  if (process.env.CHECK_MODEL_OUT_DIR) {
    writeFileSync(join(process.env.CHECK_MODEL_OUT_DIR, 'model.glb'), glb);
    writeFileSync(join(process.env.CHECK_MODEL_OUT_DIR, 'model.usdz'), usdz);
    console.log(`written to ${process.env.CHECK_MODEL_OUT_DIR}`);
  }
};

await main();
