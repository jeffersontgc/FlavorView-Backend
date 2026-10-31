import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

/**
 * glTF reader/writer that understands every extension gltf-transform knows,
 * including Draco (decoder to read compressed input, encoder to write the
 * optimized model). The Draco modules are WebAssembly and take a moment to
 * compile, so callers create the IO once and reuse it.
 */
export const createGltfIo = async (): Promise<NodeIO> => {
  const [decoder, encoder] = await Promise.all([
    draco3d.createDecoderModule(),
    draco3d.createEncoderModule(),
  ]);
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.decoder': decoder,
    'draco3d.encoder': encoder,
  });
};
