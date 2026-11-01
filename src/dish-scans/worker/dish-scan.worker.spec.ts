import { Test } from '@nestjs/testing';
import { PhotogrammetryProvider } from '../../photogrammetry/photogrammetry-provider.js';
import { photogrammetryConfig } from '../../photogrammetry/photogrammetry.config.js';
import type { DishScan } from '../dish-scans.entity.js';
import { DishScanPipeline } from './dish-scan-pipeline.service.js';
import { DishScanQueueRepository } from './dish-scan-queue.repository.js';
import { DishScanWorker } from './dish-scan.worker.js';

const CLAIMED = [{ id: 1 }, { id: 2 }] as DishScan[];
// SCAN_WORKER_CLAIM_BATCH_SIZE as set on a small instance.
const CLAIM_BATCH_SIZE = 1;

describe('DishScanWorker.tick', () => {
  const queue = {
    claimDueScans: vi.fn(async (_limit: number, _provider: string) => CLAIMED),
  };
  const pipeline = { run: vi.fn(async (_scan: DishScan) => undefined) };

  const compile = async (isWorkerEnabled: boolean): Promise<DishScanWorker> => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        DishScanWorker,
        { provide: DishScanQueueRepository, useValue: queue },
        { provide: DishScanPipeline, useValue: pipeline },
        { provide: PhotogrammetryProvider, useValue: { name: 'fake' } },
        {
          provide: photogrammetryConfig.KEY,
          useValue: {
            isWorkerEnabled,
            workerClaimBatchSize: CLAIM_BATCH_SIZE,
          },
        },
      ],
    }).compile();
    return moduleRef.get(DishScanWorker);
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('claims the configured batch for its own provider and runs every claimed scan', async () => {
    const worker = await compile(true);

    await worker.tick();

    expect(queue.claimDueScans).toHaveBeenCalledWith(CLAIM_BATCH_SIZE, 'fake');
    expect(pipeline.run.mock.calls.map(([scan]) => scan.id)).toEqual([1, 2]);
  });

  it('does nothing on a replica with the worker disabled', async () => {
    const worker = await compile(false);

    await worker.tick();

    expect(queue.claimDueScans).not.toHaveBeenCalled();
  });

  it('skips a tick while the previous one is still running', async () => {
    const worker = await compile(true);
    let finishRun: () => void = () => undefined;
    pipeline.run.mockImplementationOnce(
      () =>
        new Promise<undefined>(
          (resolve) => (finishRun = () => resolve(undefined)),
        ),
    );

    const slowTick = worker.tick();
    await vi.waitFor(() => expect(pipeline.run).toHaveBeenCalled());
    await worker.tick();
    finishRun();
    await slowTick;

    expect(queue.claimDueScans).toHaveBeenCalledTimes(1);
  });

  it('never throws, and the next tick runs after a failed one', async () => {
    const worker = await compile(true);
    queue.claimDueScans.mockRejectedValueOnce(new Error('database down'));

    await expect(worker.tick()).resolves.toBeUndefined();
    await worker.tick();

    expect(queue.claimDueScans).toHaveBeenCalledTimes(2);
  });
});
