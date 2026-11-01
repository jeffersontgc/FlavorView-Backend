import { MODEL_PROCESSING } from '../utils/constants.js';
import {
  modelProcessingConfig,
  resolveUsdPythonBin,
} from './model-processing.config.js';

describe('resolveUsdPythonBin', () => {
  it('uses the Windows launcher on Windows and python3 elsewhere (Render, macOS)', () => {
    expect(resolveUsdPythonBin(undefined, 'win32')).toBe('py');
    expect(resolveUsdPythonBin(undefined, 'linux')).toBe('python3');
    expect(resolveUsdPythonBin('  ', 'darwin')).toBe('python3');
  });

  it('prefers the configured interpreter', () => {
    expect(resolveUsdPythonBin(' /usr/bin/python3.11 ', 'linux')).toBe(
      '/usr/bin/python3.11',
    );
  });
});

describe('modelProcessingConfig (worker limits)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps the default limits when nothing is set', () => {
    vi.stubEnv('MODEL_WORKER_MAX_CONCURRENT_JOBS', undefined);
    vi.stubEnv('MODEL_WORKER_MAX_HEAP_MB', undefined);

    expect(modelProcessingConfig()).toMatchObject({
      workerMaxConcurrentJobs: MODEL_PROCESSING.WORKER_MAX_CONCURRENT_JOBS,
      workerMaxHeapMb: MODEL_PROCESSING.WORKER_MAX_HEAP_MB,
    });
  });

  it('reads the small-instance limits', () => {
    vi.stubEnv('MODEL_WORKER_MAX_CONCURRENT_JOBS', '1');
    vi.stubEnv('MODEL_WORKER_MAX_HEAP_MB', '256');

    expect(modelProcessingConfig()).toMatchObject({
      workerMaxConcurrentJobs: 1,
      workerMaxHeapMb: 256,
    });
  });
});
