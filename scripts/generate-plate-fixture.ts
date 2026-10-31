/**
 * Generates test/fixtures/plate.glb, the model the fake photogrammetry
 * provider returns. It mimics a raw photogrammetry result on purpose, so the
 * optimizer (Task 5) has real work to do:
 * - a dish-like lathe mesh 0.4 m wide (not the real plate size);
 * - off-center on X/Z and partly below Y = 0;
 * - one 4096 x 4096 PNG base color texture.
 *
 * Run: `yarn fixtures:plate` (deterministic: same bytes on every run).
 */
import { Document, NodeIO } from '@gltf-transform/core';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const OUTPUT_PATH = resolve(import.meta.dirname, '../test/fixtures/plate.glb');

const TEXTURE_SIZE_PX = 4096;
const RADIAL_SEGMENTS = 64;
// Where the raw model sits: off-center and with its base below Y = 0.
const MODEL_OFFSET = { x: 0.13, y: -0.05, z: -0.07 } as const;
// Lathe profile (radius, height) in meters, from the center of the base,
// out to the rim, and back over the top surface to the center.
const PLATE_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0.15, 0],
  [0.17, 0.012],
  [0.2, 0.03],
  [0.19, 0.033],
  [0.15, 0.014],
  [0, 0.014],
];

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const PNG_BIT_DEPTH = 8;
const PNG_COLOR_TYPE_RGB = 2;
const RGB_CHANNELS = 3;
const PNG_FILTER_NONE = 0;
// Texture pattern: ceramic rings with a checker, so resizing is visible.
const RING_PERIOD_PX = 256;
const CHECKER_PERIOD_PX = 512;

interface PlateGeometry {
  positions: Float32Array<ArrayBuffer>;
  normals: Float32Array<ArrayBuffer>;
  uvs: Float32Array<ArrayBuffer>;
  indices: Uint32Array<ArrayBuffer>;
}

const buildPngChunk = (type: string, data: Buffer): Buffer => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, checksum]);
};

const getTexelColor = (x: number, y: number): [number, number, number] => {
  const ring = Math.floor(y / RING_PERIOD_PX) % 2 === 0;
  const checker =
    (Math.floor(x / CHECKER_PERIOD_PX) + Math.floor(y / CHECKER_PERIOD_PX)) %
      2 ===
    0;
  const shade = Math.round((x / TEXTURE_SIZE_PX) * 40);
  return ring
    ? [235 - shade, 228 - shade, 215 - shade]
    : [checker ? 196 : 150, checker ? 92 : 70, 40 + shade];
};

const buildTexturePng = (): Buffer => {
  const rowLength = 1 + TEXTURE_SIZE_PX * RGB_CHANNELS;
  const raw = Buffer.alloc(rowLength * TEXTURE_SIZE_PX);
  for (let y = 0; y < TEXTURE_SIZE_PX; y++) {
    const rowStart = y * rowLength;
    raw[rowStart] = PNG_FILTER_NONE;
    for (let x = 0; x < TEXTURE_SIZE_PX; x++) {
      const [red, green, blue] = getTexelColor(x, y);
      const offset = rowStart + 1 + x * RGB_CHANNELS;
      raw[offset] = red;
      raw[offset + 1] = green;
      raw[offset + 2] = blue;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(TEXTURE_SIZE_PX, 0);
  header.writeUInt32BE(TEXTURE_SIZE_PX, 4);
  header.writeUInt8(PNG_BIT_DEPTH, 8);
  header.writeUInt8(PNG_COLOR_TYPE_RGB, 9);
  return Buffer.concat([
    PNG_SIGNATURE,
    buildPngChunk('IHDR', header),
    buildPngChunk('IDAT', deflateSync(raw)),
    buildPngChunk('IEND', Buffer.alloc(0)),
  ]);
};

// Normal of a profile point: perpendicular to its segment, in the (r, y) plane.
const getProfileNormal = (pointIndex: number): [number, number] => {
  const previous = PLATE_PROFILE[Math.max(pointIndex - 1, 0)];
  const next =
    PLATE_PROFILE[Math.min(pointIndex + 1, PLATE_PROFILE.length - 1)];
  const deltaRadius = next[0] - previous[0];
  const deltaHeight = next[1] - previous[1];
  const length = Math.hypot(deltaRadius, deltaHeight) || 1;
  return [-deltaHeight / length, deltaRadius / length];
};

const buildPlateGeometry = (): PlateGeometry => {
  const ringSize = RADIAL_SEGMENTS + 1;
  const vertexCount = PLATE_PROFILE.length * ringSize;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);

  PLATE_PROFILE.forEach(([radius, height], pointIndex) => {
    const [normalRadius, normalHeight] = getProfileNormal(pointIndex);
    for (let segment = 0; segment <= RADIAL_SEGMENTS; segment++) {
      const angle = (segment / RADIAL_SEGMENTS) * Math.PI * 2;
      const vertex = pointIndex * ringSize + segment;
      positions.set(
        [
          Math.cos(angle) * radius + MODEL_OFFSET.x,
          height + MODEL_OFFSET.y,
          Math.sin(angle) * radius + MODEL_OFFSET.z,
        ],
        vertex * 3,
      );
      normals.set(
        [
          Math.cos(angle) * normalRadius,
          normalHeight,
          Math.sin(angle) * normalRadius,
        ],
        vertex * 3,
      );
      uvs.set(
        [segment / RADIAL_SEGMENTS, pointIndex / (PLATE_PROFILE.length - 1)],
        vertex * 2,
      );
    }
  });

  const indices: number[] = [];
  for (
    let pointIndex = 0;
    pointIndex < PLATE_PROFILE.length - 1;
    pointIndex++
  ) {
    for (let segment = 0; segment < RADIAL_SEGMENTS; segment++) {
      const current = pointIndex * ringSize + segment;
      const below = current + ringSize;
      indices.push(current, below, current + 1, current + 1, below, below + 1);
    }
  }
  return { positions, normals, uvs, indices: new Uint32Array(indices) };
};

const buildDocument = (): Document => {
  const document = new Document();
  const buffer = document.createBuffer();
  const geometry = buildPlateGeometry();

  const texture = document
    .createTexture('plate-base-color')
    .setImage(new Uint8Array(buildTexturePng()))
    .setMimeType('image/png');
  const material = document
    .createMaterial('plate')
    .setBaseColorTexture(texture)
    .setRoughnessFactor(0.6)
    .setMetallicFactor(0);

  const primitive = document
    .createPrimitive()
    .setMaterial(material)
    .setIndices(
      document
        .createAccessor()
        .setType('SCALAR')
        .setArray(geometry.indices)
        .setBuffer(buffer),
    )
    .setAttribute(
      'POSITION',
      document
        .createAccessor()
        .setType('VEC3')
        .setArray(geometry.positions)
        .setBuffer(buffer),
    )
    .setAttribute(
      'NORMAL',
      document
        .createAccessor()
        .setType('VEC3')
        .setArray(geometry.normals)
        .setBuffer(buffer),
    )
    .setAttribute(
      'TEXCOORD_0',
      document
        .createAccessor()
        .setType('VEC2')
        .setArray(geometry.uvs)
        .setBuffer(buffer),
    );

  const mesh = document.createMesh('plate').addPrimitive(primitive);
  const node = document.createNode('plate').setMesh(mesh);
  document.createScene('scene').addChild(node);
  return document;
};

const generatePlateFixture = async (): Promise<void> => {
  const glb = await new NodeIO().writeBinary(buildDocument());
  await mkdir(dirname(OUTPUT_PATH), { recursive: true });
  await writeFile(OUTPUT_PATH, glb);
  console.log(`Wrote ${OUTPUT_PATH} (${glb.byteLength} bytes)`);
};

await generatePlateFixture();
