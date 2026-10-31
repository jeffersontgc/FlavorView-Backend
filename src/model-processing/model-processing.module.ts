import { Module } from '@nestjs/common';
import { GltfModelOptimizer } from './gltf-model-optimizer.js';
import { ModelOptimizer } from './model-optimizer.js';
import { UsdzConverter } from './usdz-converter.js';
import { PythonUsdzConverter } from './usdz/python-usdz-converter.js';
import { ModelWorkerRunner } from './worker/model-worker-runner.js';

@Module({
  providers: [
    ModelWorkerRunner,
    { provide: ModelOptimizer, useClass: GltfModelOptimizer },
    { provide: UsdzConverter, useClass: PythonUsdzConverter },
  ],
  exports: [ModelOptimizer, UsdzConverter],
})
export class ModelProcessingModule {}
