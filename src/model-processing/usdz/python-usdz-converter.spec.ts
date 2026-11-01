import { Logger } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { buildZip } from '../../../test/support/zip-fixtures.js';
import { MODEL_PROCESSING } from '../../utils/constants.js';
import { modelProcessingConfig } from '../model-processing.config.js';
import { ModelProcessingError } from '../model-processing.error.js';
import type { ModelWorkerRunner } from '../worker/model-worker-runner.js';
import { PythonUsdzConverter } from './python-usdz-converter.js';
import type { UsdPackageSource } from './usd-layer.builder.js';

// promisify(execFile) resolves to { stdout, stderr }: the mock stands in for that form.
const runFile = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async () => {
  const { promisify } = await import('node:util');
  return {
    execFile: Object.assign(() => undefined, { [promisify.custom]: runFile }),
  };
});

const TEXTURE = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9]);
const SOURCE: UsdPackageSource = {
  layer: '#usda 1.0\n',
  textures: [{ path: 'textures/texture_0.jpg', data: TEXTURE }],
};
const VALID_USDZ = buildZip([
  { name: 'model.usdc', data: Buffer.from('PXR-USDC') },
  { name: 'textures/texture_0.jpg', data: Buffer.from(TEXTURE) },
]);
const PYTHON_BIN = 'py-test';

// What execFile rejects with when the child fails.
const childFailure = (fields: Record<string, unknown>): Error =>
  Object.assign(new Error('Command failed'), fields);

// The packager writes the .usdz at its 3rd argument.
const writePackage = (usdz: Buffer) =>
  vi.fn(async (_bin: string, [, , usdzPath]: string[]) => {
    await writeFile(usdzPath, usdz);
    return {
      stdout: '{"errors": [], "warnings": [], "failedChecks": []}\n',
      stderr: '',
    };
  });

describe('PythonUsdzConverter (mocked packager)', () => {
  const workerRunner = {
    buildUsdSource: vi.fn(async (_glb: Buffer) => SOURCE),
  };
  let converter: PythonUsdzConverter;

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

  const workDirOfLastCall = (): string =>
    dirname(runFile.mock.calls.at(-1)?.[1][1] as string);

  beforeEach(() => {
    runFile.mockReset();
    converter = new PythonUsdzConverter(
      { ...modelProcessingConfig(), usdPythonBin: PYTHON_BIN },
      workerRunner as unknown as ModelWorkerRunner,
    );
  });

  it('writes the layer and its textures, runs the packager and returns the checked package', async () => {
    runFile.mockImplementation(async (bin: string, args: string[]) => {
      const [script, layerPath, usdzPath] = args;
      expect(bin).toBe(PYTHON_BIN);
      expect(script).toMatch(/package_usdz\.py$/);
      expect(await readFile(layerPath, 'utf8')).toBe(SOURCE.layer);
      expect(
        new Uint8Array(
          await readFile(join(dirname(layerPath), 'textures/texture_0.jpg')),
        ),
      ).toEqual(TEXTURE);
      await writeFile(usdzPath, VALID_USDZ);
      return {
        stdout: '{"errors": [], "warnings": [], "failedChecks": []}\n',
        stderr: '',
      };
    });

    const usdz = await converter.convert(Buffer.from('glb'));

    expect(usdz).toEqual(VALID_USDZ);
    expect(existsSync(workDirOfLastCall())).toBe(false);
  });

  it.each([
    ['Python is missing (ENOENT)', childFailure({ code: 'ENOENT' })],
    [
      'usd-core is missing (exit 3)',
      childFailure({
        code: 3,
        stdout: '{"error": "usd-core is not installed"}',
      }),
    ],
  ])(
    'reports a missing runtime (retryable) when %s, and removes its temp folder',
    async (_case, failure) => {
      runFile.mockRejectedValue(failure);

      const error = await captureError(converter.convert(Buffer.from('glb')));

      expect(error).toMatchObject({
        code: 'USD_RUNTIME_MISSING',
        retryable: true,
      });
      expect(existsSync(workDirOfLastCall())).toBe(false);
    },
  );

  it('fails for good when the package is not ARKit compliant (exit 1)', async () => {
    runFile.mockRejectedValue(
      childFailure({
        code: 1,
        stdout: '{"errors": ["bad material"], "failedChecks": []}',
      }),
    );

    const error = await captureError(converter.convert(Buffer.from('glb')));

    expect(error).toMatchObject({ code: 'USDZ_INVALID', retryable: false });
    expect(error.detail).toContain('bad material');
  });

  it('maps a packager killed on timeout to WORKER_FAILED (retried)', async () => {
    runFile.mockRejectedValue(
      childFailure({ code: null, killed: true, signal: 'SIGTERM' }),
    );

    expect(
      await captureError(converter.convert(Buffer.from('glb'))),
    ).toMatchObject({
      code: 'WORKER_FAILED',
      retryable: true,
    });
  });

  it('refuses a package with a bad layout', async () => {
    runFile.mockImplementation(
      writePackage(
        buildZip([
          { name: 'textures/texture_0.jpg', data: Buffer.from(TEXTURE) },
        ]),
      ),
    );

    expect(
      (await captureError(converter.convert(Buffer.from('glb')))).code,
    ).toBe('USDZ_INVALID');
  });

  it('refuses a package over 5 MB with MODEL_TOO_LARGE', async () => {
    const oversized = buildZip([
      {
        name: 'model.usdc',
        data: Buffer.alloc(MODEL_PROCESSING.MAX_OUTPUT_BYTES + 1),
      },
    ]);
    runFile.mockImplementation(writePackage(oversized));

    expect(
      await captureError(converter.convert(Buffer.from('glb'))),
    ).toMatchObject({
      code: 'MODEL_TOO_LARGE',
      retryable: false,
    });
  });

  it('logs and does not throw at boot when the runtime is missing', async () => {
    const logError = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    runFile.mockRejectedValue(childFailure({ code: 'ENOENT' }));

    await expect(converter.onModuleInit()).resolves.toBeUndefined();

    expect(logError.mock.calls[0][0]).toContain(
      `Python not found (${PYTHON_BIN})`,
    );
    logError.mockRestore();
  });
});
