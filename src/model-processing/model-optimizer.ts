/**
 * Port of the glTF optimizer: centers the model, rests it on Y = 0, scales it
 * to the real plate diameter and makes it light enough for the web.
 * Abstract class so it doubles as the DI token.
 */
export abstract class ModelOptimizer {
  abstract optimize(glb: Buffer, plateDiameterCm: number): Promise<Buffer>;
}
