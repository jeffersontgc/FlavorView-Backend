import { Document, type NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';

const KIRI_TEXTURE_SIZE_PX = 2048;
const KIRI_SEGMENTS = 48;
const KIRI_RINGS = 12;
// KIRI's real output (Task 10): authored Z-up, rotated +90° about X by its node,
// about 2.76 times the real size, already grounded and centered.
const KIRI_NODE_ROTATION: [number, number, number, number] = [
  Math.SQRT1_2,
  0,
  0,
  Math.SQRT1_2,
];
const KIRI_SCALE = 2.76;
const CAKE_BASE_RADIUS_M = 0.1125;
const CAKE_TOP_RADIUS_M = 0.08;
const CAKE_HEIGHT_M = 0.098;

interface MeshArrays {
  positions: Float32Array<ArrayBuffer>;
  uvs: Float32Array<ArrayBuffer>;
  indices: Uint32Array<ArrayBuffer>;
}

const createIndexedPrimitive = (
  document: Document,
  mesh: MeshArrays,
  withUvs: boolean,
) => {
  const buffer = document.getRoot().listBuffers()[0] ?? document.createBuffer();
  const primitive = document
    .createPrimitive()
    .setIndices(
      document
        .createAccessor()
        .setType('SCALAR')
        .setArray(mesh.indices)
        .setBuffer(buffer),
    )
    .setAttribute(
      'POSITION',
      document
        .createAccessor()
        .setType('VEC3')
        .setArray(mesh.positions)
        .setBuffer(buffer),
    );
  if (withUvs) {
    primitive.setAttribute(
      'TEXCOORD_0',
      document
        .createAccessor()
        .setType('VEC2')
        .setArray(mesh.uvs)
        .setBuffer(buffer),
    );
  }
  return primitive;
};

const addToScene = (
  document: Document,
  primitive: ReturnType<typeof createIndexedPrimitive>,
) => {
  const node = document
    .createNode('model')
    .setMesh(document.createMesh('model').addPrimitive(primitive));
  document.createScene('scene').addChild(node);
  return node;
};

/**
 * A truncated cone (a cake) whose base is wider than its top, so a test can
 * tell upright from upside down. Height runs along -Z (KIRI authors Z-up and
 * rotates it with the node).
 */
const buildCakeArrays = (): MeshArrays => {
  const ringSize = KIRI_SEGMENTS + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  for (let ring = 0; ring <= KIRI_RINGS; ring++) {
    const height = (ring / KIRI_RINGS) * CAKE_HEIGHT_M;
    const radius =
      CAKE_BASE_RADIUS_M +
      (CAKE_TOP_RADIUS_M - CAKE_BASE_RADIUS_M) * (ring / KIRI_RINGS);
    for (let segment = 0; segment <= KIRI_SEGMENTS; segment++) {
      const angle = (segment / KIRI_SEGMENTS) * Math.PI * 2;
      positions.push(
        Math.cos(angle) * radius * KIRI_SCALE,
        Math.sin(angle) * radius * KIRI_SCALE,
        -height * KIRI_SCALE,
      );
      uvs.push(segment / KIRI_SEGMENTS, ring / KIRI_RINGS);
    }
  }
  const indices: number[] = [];
  for (let ring = 0; ring < KIRI_RINGS; ring++) {
    for (let segment = 0; segment < KIRI_SEGMENTS; segment++) {
      const current = ring * ringSize + segment;
      const above = current + ringSize;
      indices.push(current, current + 1, above, current + 1, above + 1, above);
    }
  }
  return {
    positions: new Float32Array(positions),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
  };
};

// Seeded noise: JPEG barely compresses it, like a real photographed texture.
const buildNoiseJpeg = async (
  sizePx: number,
  seed = 7,
): Promise<Uint8Array> => {
  const pixels = Buffer.alloc(sizePx * sizePx * 3);
  let state = seed;
  for (let i = 0; i < pixels.length; i++) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    pixels[i] = state >> 23;
  }
  return new Uint8Array(
    await sharp(pixels, { raw: { width: sizePx, height: sizePx, channels: 3 } })
      .jpeg({ quality: 90 })
      .toBuffer(),
  );
};

/** A small model shaped like KIRI's real download (see Task 10). */
export const buildKiriLikeGlb = async (io: NodeIO): Promise<Buffer> => {
  const document = new Document();
  document.createBuffer();
  const texture = document
    .createTexture('baseColor')
    .setImage(await buildNoiseJpeg(KIRI_TEXTURE_SIZE_PX))
    .setMimeType('image/jpeg');
  const material = document
    .createMaterial('scan')
    .setBaseColorTexture(texture)
    .setMetallicFactor(0)
    .setRoughnessFactor(1)
    .setDoubleSided(true);
  const primitive = createIndexedPrimitive(
    document,
    buildCakeArrays(),
    true,
  ).setMaterial(material);
  addToScene(document, primitive).setRotation(KIRI_NODE_ROTATION);
  return Buffer.from(await io.writeBinary(document));
};

/** A smooth welded sphere with many vertices and a large noisy texture. */
export const buildHeavyGlb = async (
  io: NodeIO,
  segments: number,
  textureSizePx: number,
): Promise<Buffer> => {
  const ringSize = segments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  for (let ring = 0; ring <= segments; ring++) {
    const polar = (ring / segments) * Math.PI;
    for (let segment = 0; segment <= segments; segment++) {
      const azimuth = (segment / segments) * Math.PI * 2;
      positions.push(
        Math.sin(polar) * Math.cos(azimuth),
        Math.cos(polar),
        Math.sin(polar) * Math.sin(azimuth),
      );
      uvs.push(segment / segments, ring / segments);
    }
  }
  const indices: number[] = [];
  for (let ring = 0; ring < segments; ring++) {
    for (let segment = 0; segment < segments; segment++) {
      const current = ring * ringSize + segment;
      const below = current + ringSize;
      indices.push(current, below, current + 1, current + 1, below, below + 1);
    }
  }
  const document = new Document();
  document.createBuffer();
  const texture = document
    .createTexture('noise')
    .setImage(await buildNoiseJpeg(textureSizePx))
    .setMimeType('image/jpeg');
  const primitive = createIndexedPrimitive(
    document,
    {
      positions: new Float32Array(positions),
      uvs: new Float32Array(uvs),
      indices: new Uint32Array(indices),
    },
    true,
  ).setMaterial(document.createMaterial('noise').setBaseColorTexture(texture));
  addToScene(document, primitive);
  return Buffer.from(await io.writeBinary(document));
};

/** Large random triangles that share no vertex: nothing to weld or simplify. */
export const buildTriangleSoupGlb = async (
  io: NodeIO,
  triangleCount: number,
): Promise<Buffer> => {
  const positions = new Float32Array(triangleCount * 9);
  let state = 11;
  for (let i = 0; i < positions.length; i++) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    positions[i] = state / 0x7fffffff;
  }
  const indices = new Uint32Array(
    Array.from({ length: triangleCount * 3 }, (_, i) => i),
  );
  const document = new Document();
  document.createBuffer();
  addToScene(
    document,
    createIndexedPrimitive(
      document,
      { positions, uvs: new Float32Array(), indices },
      false,
    ),
  );
  return Buffer.from(await io.writeBinary(document));
};

/** A valid glTF binary with a scene but no mesh. */
export const buildMeshlessGlb = async (io: NodeIO): Promise<Buffer> => {
  const document = new Document();
  document.createScene('empty').addChild(document.createNode('nothing'));
  return Buffer.from(await io.writeBinary(document));
};

// The JSON chunk of a .glb (extensionsUsed, materials... as written).
export const readGlbJson = (glb: Buffer): Record<string, any> => {
  const JSON_CHUNK_OFFSET = 12;
  const chunkLength = glb.readUInt32LE(JSON_CHUNK_OFFSET);
  return JSON.parse(
    glb.toString(
      'utf8',
      JSON_CHUNK_OFFSET + 8,
      JSON_CHUNK_OFFSET + 8 + chunkLength,
    ),
  ) as Record<string, any>;
};
