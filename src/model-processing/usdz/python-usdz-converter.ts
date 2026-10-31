import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { MODEL_PROCESSING } from '../../utils/constants.js';
import { modelProcessingConfig } from '../model-processing.config.js';
import { ModelProcessingError } from '../model-processing.error.js';
import { UsdzConverter } from '../usdz-converter.js';
import { ModelWorkerRunner } from '../worker/model-worker-runner.js';
import { inspectUsdzLayout } from './usdz-layout.js';

const runFile = promisify(execFile);

// Copied next to the compiled file by nest-cli.json (assets).
const PACKAGER_SCRIPT_PATH = join(import.meta.dirname, 'package_usdz.py');
const REQUIREMENTS_HINT =
  'pip install -r src/model-processing/usdz/requirements.txt (usd-core)';
const LAYER_FILE_NAME = 'model.usda';
const USDZ_FILE_NAME = 'model.usdz';
const TEMP_DIR_PREFIX = 'usdz-';

// Exit codes of package_usdz.py.
const PACKAGER_EXIT = { NOT_COMPLIANT: 1, USD_MISSING: 3 } as const;

interface PackagerFailure {
  code?: number | string | null;
  // Set when execFile killed the process on timeout.
  killed?: boolean;
  stdout?: string;
  stderr?: string;
}

const isPackagerFailure = (error: unknown): error is PackagerFailure =>
  typeof error === 'object' && error !== null && 'code' in error;

// The script prints one JSON line; anything else is kept as raw text.
const readPackagerReport = (stdout: string | undefined): string =>
  stdout?.trim().split('\n').at(-1) ?? '';

const readComplianceWarnings = (stdout: string | undefined): string[] => {
  try {
    const report = JSON.parse(readPackagerReport(stdout)) as {
      warnings?: unknown;
    };
    return Array.isArray(report.warnings) ? report.warnings.map(String) : [];
  } catch {
    return [`unreadable compliance report: ${readPackagerReport(stdout)}`];
  }
};

/**
 * .glb → .usdz for AR Quick Look (option (b) of the plan):
 * 1. A worker thread writes the model as a USD text layer (UsdPreviewSurface materials,
 *    +Y up, meters) and copies the JPEG textures as they are;
 * 2. Pixar's `usd-core` (Python) turns it into a binary crate, packages it
 *    with CreateNewARKitUsdzPackage (root layer first, stored, 64-byte
 *    aligned) and runs the ARKit compliance checker;
 *    (a child process, killed after USD_PACKAGER_TIMEOUT_MS);
 * 3. Node re-checks the zip layout and the 5 MB budget.
 *
 * Runtime dependency: a Python interpreter (USD_PYTHON_BIN, default `py` on
 * Windows, `python3` elsewhere) with usd-core installed. Boot logs an error
 * when it is missing; scans retry the step (up to 5 attempts) meanwhile.
 */
@Injectable()
export class PythonUsdzConverter extends UsdzConverter implements OnModuleInit {
  private readonly logger = new Logger(PythonUsdzConverter.name);

  constructor(
    @Inject(modelProcessingConfig.KEY)
    private readonly config: ConfigType<typeof modelProcessingConfig>,
    private readonly workerRunner: ModelWorkerRunner,
  ) {
    super();
  }

  // Never blocks the boot on failure: only a scan needs the converter.
  async onModuleInit(): Promise<void> {
    try {
      const { stdout } = await runFile(
        this.config.usdPythonBin,
        [PACKAGER_SCRIPT_PATH, '--probe'],
        { timeout: MODEL_PROCESSING.USD_PROBE_TIMEOUT_MS },
      );
      this.logger.log(
        `USDZ converter ready: ${this.config.usdPythonBin} ${readPackagerReport(stdout)}`,
      );
    } catch (error) {
      this.logger.error(
        `USDZ converter unavailable: ${this.describeRuntimeError(error)}. ` +
          `3D scans will not finish until it is installed: ${REQUIREMENTS_HINT}, ` +
          'or set USD_PYTHON_BIN to a Python that has it.',
      );
    }
  }

  async convert(glb: Buffer): Promise<Buffer> {
    // Parsing, Draco decoding and the text layer run in a worker thread.
    const source = await this.workerRunner.buildUsdSource(glb);

    const workDir = await mkdtemp(join(tmpdir(), TEMP_DIR_PREFIX));
    try {
      const layerPath = join(workDir, LAYER_FILE_NAME);
      const usdzPath = join(workDir, USDZ_FILE_NAME);
      await writeFile(layerPath, source.layer);
      for (const texture of source.textures) {
        const texturePath = join(workDir, texture.path);
        await mkdir(dirname(texturePath), { recursive: true });
        await writeFile(texturePath, texture.data);
      }
      await this.runPackager(layerPath, usdzPath);
      const usdz = await readFile(usdzPath);
      this.assertValidPackage(usdz);
      return usdz;
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  }

  private async runPackager(
    layerPath: string,
    usdzPath: string,
  ): Promise<void> {
    try {
      const { stdout } = await runFile(
        this.config.usdPythonBin,
        [PACKAGER_SCRIPT_PATH, layerPath, usdzPath],
        {
          timeout: MODEL_PROCESSING.USD_PACKAGER_TIMEOUT_MS,
          maxBuffer: MODEL_PROCESSING.USD_PACKAGER_MAX_OUTPUT_BYTES,
        },
      );
      const warnings = readComplianceWarnings(stdout);
      if (warnings.length > 0)
        this.logger.warn(`USDZ compliance warnings: ${warnings.join(' | ')}`);
    } catch (error) {
      if (isPackagerFailure(error) && error.killed)
        throw new ModelProcessingError(
          'WORKER_FAILED',
          `packager killed after ${MODEL_PROCESSING.USD_PACKAGER_TIMEOUT_MS} ms`,
          { cause: error },
        );
      const isRuntimeMissing =
        !isPackagerFailure(error) ||
        error.code === 'ENOENT' ||
        error.code === PACKAGER_EXIT.USD_MISSING;
      if (isRuntimeMissing)
        throw new ModelProcessingError(
          'USD_RUNTIME_MISSING',
          this.describeRuntimeError(error),
          { cause: error },
        );
      throw new ModelProcessingError(
        'USDZ_INVALID',
        error.code === PACKAGER_EXIT.NOT_COMPLIANT
          ? `ARKit compliance failed: ${readPackagerReport(error.stdout)}`
          : `packager failed (${error.code}): ${readPackagerReport(error.stdout) || error.stderr}`,
        { cause: error },
      );
    }
  }

  private assertValidPackage(usdz: Buffer): void {
    const { problems } = inspectUsdzLayout(usdz);
    if (problems.length > 0)
      throw new ModelProcessingError('USDZ_INVALID', problems.join('; '));
    if (usdz.length > MODEL_PROCESSING.MAX_OUTPUT_BYTES)
      throw new ModelProcessingError(
        'MODEL_TOO_LARGE',
        `the .usdz has ${usdz.length} bytes`,
      );
  }

  private describeRuntimeError(error: unknown): string {
    if (!isPackagerFailure(error)) return String(error);
    if (error.code === 'ENOENT')
      return `Python not found (${this.config.usdPythonBin})`;
    if (error.code === PACKAGER_EXIT.USD_MISSING)
      return `usd-core is not installed for ${this.config.usdPythonBin}`;
    return `${this.config.usdPythonBin} failed (${error.code}): ${readPackagerReport(error.stdout) || error.stderr}`;
  }
}
