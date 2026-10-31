import type { UsdPackageSource } from '../usdz/usd-layer.builder.js';

// One job per worker thread (workerData); the answer comes back by message.
export type ModelWorkerJob =
  | { kind: 'optimize'; glb: Uint8Array; plateDiameterCm: number }
  | { kind: 'usd-source'; glb: Uint8Array };

export type ModelWorkerResult =
  | { ok: true; kind: 'optimize'; glb: Uint8Array }
  | { ok: true; kind: 'usd-source'; source: UsdPackageSource }
  | { ok: false; code: string | null; message: string };
