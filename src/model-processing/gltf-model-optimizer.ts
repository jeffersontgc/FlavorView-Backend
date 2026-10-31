import { Injectable } from '@nestjs/common';
import { ModelOptimizer } from './model-optimizer.js';
import { ModelWorkerRunner } from './worker/model-worker-runner.js';

/**
 * Port implementation: the budget optimizer (GlbBudgetOptimizer) runs in a
 * worker thread, off the API event loop.
 */
@Injectable()
export class GltfModelOptimizer extends ModelOptimizer {
  constructor(private readonly workerRunner: ModelWorkerRunner) {
    super();
  }

  optimize(glb: Buffer, plateDiameterCm: number): Promise<Buffer> {
    return this.workerRunner.optimize(glb, plateDiameterCm);
  }
}
