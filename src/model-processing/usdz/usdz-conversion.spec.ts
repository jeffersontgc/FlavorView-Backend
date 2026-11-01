import type { NodeIO } from '@gltf-transform/core';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  buildKiriLikeGlb,
  buildMeshlessGlb,
} from '../../../test/support/gltf-fixtures.js';
import { MODEL_PROCESSING } from '../../utils/constants.js';
import { createGltfIo } from '../gltf/create-gltf-io.js';
import { GlbBudgetOptimizer } from '../gltf/glb-budget-optimizer.js';
import {
  bakeNodeTransforms,
  estimateUsdzBytes,
  readGlbDocument,
} from '../gltf/gltf-document.helpers.js';
import { modelProcessingConfig } from '../model-processing.config.js';
import type { ModelWorkerRunner } from '../worker/model-worker-runner.js';
import { PythonUsdzConverter } from './python-usdz-converter.js';
import { buildUsdPackageSource } from './usd-layer.builder.js';
import { inspectUsdzLayout } from './usdz-layout.js';

const FIXTURE_PATH = resolve(
  import.meta.dirname,
  '../../../test/fixtures/plate.glb',
);
const PYTHON_BIN = modelProcessingConfig().usdPythonBin;
const HEAVY_TIMEOUT_MS = 180_000;
const MILLIMETER = 0.001;

// The real conversion needs Python with usd-core (a documented runtime
// dependency); without it these tests are skipped, not failed.
const hasUsdRuntime =
  spawnSync(PYTHON_BIN, ['-c', 'import pxr'], { stdio: 'ignore' }).status === 0;

const READ_STAGE_SCRIPT = [
  'import json, sys',
  'from pxr import Usd, UsdGeom',
  'stage = Usd.Stage.Open(sys.argv[1])',
  "box = UsdGeom.BBoxCache(Usd.TimeCode.Default(), ['default']).ComputeWorldBound(stage.GetPseudoRoot()).ComputeAlignedRange()",
  "print(json.dumps({'metersPerUnit': UsdGeom.GetStageMetersPerUnit(stage), 'upAxis': UsdGeom.GetStageUpAxis(stage), 'min': list(box.GetMin()), 'max': list(box.GetMax())}))",
].join('\n');

interface StageReport {
  metersPerUnit: number;
  upAxis: string;
  min: number[];
  max: number[];
}

describe.skipIf(!hasUsdRuntime)(
  'GLB → USDZ with usd-core (real packager)',
  () => {
    let io: NodeIO;
    let workDir: string;
    let converter: PythonUsdzConverter;

    // What the worker thread runs for a `usd-source` job, here in-process.
    const inProcessRunner = {
      buildUsdSource: async (glb: Buffer) => {
        const document = await readGlbDocument(io, glb);
        await bakeNodeTransforms(document);
        return buildUsdPackageSource(document);
      },
    } as unknown as ModelWorkerRunner;

    const readStage = async (usdz: Buffer): Promise<StageReport> => {
      const usdzPath = join(workDir, `stage-${Date.now()}.usdz`);
      await writeFile(usdzPath, usdz);
      return JSON.parse(
        execFileSync(PYTHON_BIN, ['-c', READ_STAGE_SCRIPT, usdzPath], {
          encoding: 'utf8',
        }),
      ) as StageReport;
    };

    beforeAll(async () => {
      io = await createGltfIo();
      workDir = await mkdtemp(join(tmpdir(), 'usdz-conversion-spec-'));
      converter = new PythonUsdzConverter(
        { ...modelProcessingConfig(), usdPythonBin: PYTHON_BIN },
        inProcessRunner,
      );
    });

    afterAll(async () => {
      await rm(workDir, { recursive: true, force: true });
    });

    describe('the optimized fixture', () => {
      let usdz: Buffer;

      beforeAll(async () => {
        const glb = await new GlbBudgetOptimizer().optimize(
          await readFile(FIXTURE_PATH),
          27,
        );
        usdz = await converter.convert(glb);
      }, HEAVY_TIMEOUT_MS);

      it('is a valid package: root .usdc first, every entry stored and 64-byte aligned, with its JPEG texture', () => {
        const layout = inspectUsdzLayout(usdz);

        expect(layout.problems).toEqual([]);
        expect(layout.entries[0].name).toMatch(/\.usdc$/);
        expect(
          layout.entries.every(
            (entry) =>
              entry.compressionMethod === 0 && entry.dataOffset % 64 === 0,
          ),
        ).toBe(true);
        expect(
          layout.entries.some((entry) =>
            /^textures\/.+\.jpg$/.test(entry.name),
          ),
        ).toBe(true);
        expect(usdz.length).toBeLessThanOrEqual(
          MODEL_PROCESSING.MAX_OUTPUT_BYTES,
        );
      });

      it('reads back in meters, +Y up, resting on Y = 0 and 27 cm across', async () => {
        const stage = await readStage(usdz);

        expect(stage.metersPerUnit).toBe(1);
        expect(stage.upAxis).toBe('Y');
        expect(Math.abs(stage.min[1])).toBeLessThanOrEqual(MILLIMETER);
        const extent = Math.max(
          stage.max[0] - stage.min[0],
          stage.max[2] - stage.min[2],
        );
        expect(Math.abs(extent - 0.27)).toBeLessThanOrEqual(2 * MILLIMETER);
      });
    });

    it(
      'never under-estimates the .usdz of a Draco model (the optimizer budget relies on it)',
      async () => {
        const glb = await new GlbBudgetOptimizer().optimize(
          await buildKiriLikeGlb(io),
          23,
        );
        const estimate =
          estimateUsdzBytes(await io.readBinary(new Uint8Array(glb))) *
          MODEL_PROCESSING.USDZ_OVERHEAD_FACTOR;

        const usdz = await converter.convert(glb);

        expect(estimate).toBeGreaterThanOrEqual(usdz.length);
      },
      HEAVY_TIMEOUT_MS,
    );

    it.each([
      ['random bytes', async () => Buffer.from('definitely not a glb')],
      ['a .glb without a mesh', async () => buildMeshlessGlb(io)],
    ])('rejects %s with MODEL_INVALID', async (_case, buildInput) => {
      await expect(converter.convert(await buildInput())).rejects.toMatchObject(
        { code: 'MODEL_INVALID' },
      );
    });
  },
);
