import {
  Logger,
  Primitive,
  type Document,
  type NodeIO,
  type Scene,
} from '@gltf-transform/core';
import { clearNodeTransform, flatten, prune } from '@gltf-transform/functions';
import { ModelProcessingError } from '../model-processing.error.js';

// Bytes per vertex of the attributes the .usdz keeps: position and normal
// (3 floats each) and one UV set (2 floats).
const USD_BYTES_PER_VERTEX = (3 + 3 + 2) * Float32Array.BYTES_PER_ELEMENT;
const USD_BYTES_PER_INDEX = Uint32Array.BYTES_PER_ELEMENT;

export const isTrianglePrimitive = (primitive: Primitive): boolean =>
  primitive.getMode() === Primitive.Mode.TRIANGLES &&
  primitive.getAttribute('POSITION') !== null;

export const listTrianglePrimitives = (document: Document): Primitive[] =>
  document
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives())
    .filter(isTrianglePrimitive);

export const getMainScene = (document: Document): Scene | null => {
  const root = document.getRoot();
  return root.getDefaultScene() ?? root.listScenes()[0] ?? null;
};

/**
 * Parses a .glb (Draco or not) and checks it holds something to show: a
 * scene with at least one triangle mesh. Anything else is MODEL_INVALID.
 */
export const readGlbDocument = async (
  io: NodeIO,
  glb: Buffer,
): Promise<Document> => {
  let document: Document;
  try {
    document = await io.readBinary(new Uint8Array(glb));
    // gltf-transform logs every transform step at info level otherwise.
    document.setLogger(new Logger(Logger.Verbosity.WARN));
  } catch (error) {
    throw new ModelProcessingError(
      'MODEL_INVALID',
      `not a readable glTF binary (${glb.length} bytes)`,
      { cause: error },
    );
  }
  if (!getMainScene(document) || listTrianglePrimitives(document).length === 0)
    throw new ModelProcessingError(
      'MODEL_INVALID',
      'the model has no scene with a triangle mesh',
    );
  return document;
};

/**
 * Size the .usdz will roughly have: USD stores the geometry uncompressed
 * (no Draco), plus the texture files as they are.
 */
export const estimateUsdzBytes = (document: Document): number => {
  const geometryBytes = listTrianglePrimitives(document).reduce(
    (total, primitive) => {
      const vertexCount = primitive.getAttribute('POSITION')?.getCount() ?? 0;
      const indexCount = primitive.getIndices()?.getCount() ?? vertexCount;
      return (
        total +
        vertexCount * USD_BYTES_PER_VERTEX +
        indexCount * USD_BYTES_PER_INDEX
      );
    },
    0,
  );
  const textureBytes = document
    .getRoot()
    .listTextures()
    .reduce((total, texture) => total + (texture.getImage()?.length ?? 0), 0);
  return geometryBytes + textureBytes;
};

/**
 * Bakes every node transform into the vertices, so the meshes sit at the
 * scene root with an identity transform and bounds are plain vertex math.
 */
export const bakeNodeTransforms = async (document: Document): Promise<void> => {
  await document.transform(flatten());
  for (const node of document.getRoot().listNodes()) {
    if (node.getMesh()) clearNodeTransform(node);
  }
  // Baking can leave copies of shared meshes behind.
  await document.transform(prune());
};
