/**
 * Port of the .glb -> .usdz conversion (AR Quick Look on iPhone).
 * Abstract class so it doubles as the DI token.
 */
export abstract class UsdzConverter {
  abstract convert(glb: Buffer): Promise<Buffer>;
}
