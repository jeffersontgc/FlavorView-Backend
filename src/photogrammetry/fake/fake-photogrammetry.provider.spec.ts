import {
  DISH_SCAN_FAILURE_REASONS,
  FAKE_PHOTOGRAMMETRY,
} from '../../utils/constants.js';
import { DEFAULT_FAKE_MODEL_PATH } from '../photogrammetry.config.js';
import { PhotogrammetryError } from '../photogrammetry.error.js';
import {
  FakePhotogrammetryProvider,
  type FakeProviderOptions,
} from './fake-photogrammetry.provider.js';

const START = new Date('2026-10-31T12:00:00Z');

const buildProvider = (options: Partial<FakeProviderOptions> = {}) =>
  new FakePhotogrammetryProvider({
    shouldFailJobs: false,
    downloadFailures: 0,
    modelPath: DEFAULT_FAKE_MODEL_PATH,
    ...options,
  });

describe('FakePhotogrammetryProvider', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START, toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports a linear progress, then done after the processing time', async () => {
    const provider = buildProvider();
    const { jobId } = await provider.createJob([Buffer.from('x')]);

    vi.setSystemTime(START.getTime() + FAKE_PHOTOGRAMMETRY.PROCESSING_MS / 2);
    expect(await provider.getJob(jobId)).toEqual({
      state: 'processing',
      progress: 50,
    });

    vi.setSystemTime(START.getTime() + FAKE_PHOTOGRAMMETRY.PROCESSING_MS);
    expect(await provider.getJob(jobId)).toEqual({
      state: 'done',
      progress: 100,
    });
  });

  it('answers the same status from another process (the time travels in the job id)', async () => {
    const { jobId } = await buildProvider().createJob([]);
    vi.setSystemTime(START.getTime() + FAKE_PHOTOGRAMMETRY.PROCESSING_MS);

    expect((await buildProvider().getJob(jobId)).state).toBe('done');
  });

  it('treats a non-fake job id (a KIRI serialize) as not found', async () => {
    expect(
      await buildProvider().getJob('db257833bbf2493cba7c931630f7fc18'),
    ).toEqual({
      state: 'failed',
      failureReason: DISH_SCAN_FAILURE_REASONS.JOB_NOT_FOUND,
    });
  });

  it('fails every job when forced to', async () => {
    const provider = buildProvider({ shouldFailJobs: true });
    const { jobId } = await provider.createJob([]);

    expect(await provider.getJob(jobId)).toEqual({
      state: 'failed',
      failureReason: DISH_SCAN_FAILURE_REASONS.PROVIDER_FAILED,
    });
  });

  it('fails the first N downloads of each job with a retryable error, then returns the fixture model', async () => {
    const provider = buildProvider({ downloadFailures: 2 });
    const { jobId } = await provider.createJob([]);

    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(provider.downloadModel(jobId)).rejects.toBeInstanceOf(
        PhotogrammetryError,
      );
    }
    const glb = await provider.downloadModel(jobId);

    expect(glb.subarray(0, 4).toString('latin1')).toBe('glTF');
    // Counted per job: another job starts its own failures.
    await expect(provider.downloadModel('other-job')).rejects.toMatchObject({
      retryable: true,
    });
  });
});
