import { Document, type Material } from '@gltf-transform/core';
import { ModelProcessingError } from '../model-processing.error.js';
import { buildUsdPackageSource } from './usd-layer.builder.js';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]);

// One textured triangle on the table; `configure` sets up its material.
const buildDocument = (
  configure: (document: Document, material: Material) => void = () => undefined,
): Document => {
  const document = new Document();
  const buffer = document.createBuffer();
  const material = document.createMaterial('dish');
  configure(document, material);
  const primitive = document
    .createPrimitive()
    .setMaterial(material)
    .setAttribute(
      'POSITION',
      document
        .createAccessor()
        .setType('VEC3')
        .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 0.5, 1]))
        .setBuffer(buffer),
    )
    .setAttribute(
      'NORMAL',
      document
        .createAccessor()
        .setType('VEC3')
        .setArray(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]))
        .setBuffer(buffer),
    )
    .setAttribute(
      'TEXCOORD_0',
      document
        .createAccessor()
        .setType('VEC2')
        .setArray(new Float32Array([0.25, 0.1, 1, 0, 0, 1]))
        .setBuffer(buffer),
    );
  const node = document
    .createNode('dish')
    .setMesh(document.createMesh('dish').addPrimitive(primitive));
  document.createScene('scene').addChild(node);
  return document;
};

const texture = (document: Document, image = JPEG, mimeType = 'image/jpeg') =>
  document.createTexture().setImage(image).setMimeType(mimeType);

describe('buildUsdPackageSource', () => {
  it('declares the stage in meters, +Y up, with Root as default prim', () => {
    const { layer } = buildUsdPackageSource(buildDocument());

    expect(layer.startsWith('#usda 1.0\n')).toBe(true);
    expect(layer).toContain('defaultPrim = "Root"');
    expect(layer).toContain('metersPerUnit = 1');
    expect(layer).toContain('upAxis = "Y"');
  });

  it('writes the mesh with its points, normals and flipped V coordinates', () => {
    const { layer } = buildUsdPackageSource(buildDocument());

    expect(layer).toContain('int[] faceVertexIndices = [0, 1, 2]');
    expect(layer).toContain(
      'point3f[] points = [(0, 0, 0), (1, 0, 0), (0, 0.5, 1)]',
    );
    expect(layer).toContain('float3[] extent = [(0, 0, 0), (1, 0.5, 1)]');
    expect(layer).toContain(
      'texCoord2f[] primvars:st = [(0.25, 0.9), (1, 1), (0, 0)]',
    );
    expect(layer).toContain(
      'normal3f[] normals = [(0, 1, 0), (0, 1, 0), (0, 1, 0)]',
    );
  });

  it('uses a constant diffuse color for a material without texture', () => {
    const { layer, textures } = buildUsdPackageSource(
      buildDocument((_document, material) =>
        material.setBaseColorFactor([0.5, 0.25, 1, 1]),
      ),
    );

    expect(layer).toContain('color3f inputs:diffuseColor = (0.5, 0.25, 1)');
    expect(textures).toEqual([]);
  });

  it('packs the base color texture under textures/ and connects it', () => {
    const { layer, textures } = buildUsdPackageSource(
      buildDocument((document, material) =>
        material.setBaseColorTexture(texture(document)),
      ),
    );

    expect(textures).toEqual([{ path: 'textures/texture_0.jpg', data: JPEG }]);
    expect(layer).toContain('asset inputs:file = @./textures/texture_0.jpg@');
    expect(layer).toContain(
      'color3f inputs:diffuseColor.connect = </Root/Materials/Material_0/BaseColorTexture.outputs:rgb>',
    );
    expect(layer).toContain('token inputs:sourceColorSpace = "sRGB"');
  });

  it('reads roughness from G and metallic from B of the metallic-roughness texture', () => {
    const { layer } = buildUsdPackageSource(
      buildDocument((document, material) =>
        material
          .setMetallicRoughnessTexture(texture(document, PNG, 'image/png'))
          .setRoughnessFactor(0.8)
          .setMetallicFactor(0.2),
      ),
    );

    expect(layer).toContain(
      'float inputs:roughness.connect = </Root/Materials/Material_0/MetallicRoughnessTexture.outputs:g>',
    );
    expect(layer).toContain(
      'float inputs:metallic.connect = </Root/Materials/Material_0/MetallicRoughnessTexture.outputs:b>',
    );
    expect(layer).toContain('float4 inputs:scale = (1, 0.8, 0.2, 1)');
    expect(layer).toContain('asset inputs:file = @./textures/texture_0.png@');
  });

  it('remaps the normal map to [-1, 1]', () => {
    const { layer } = buildUsdPackageSource(
      buildDocument((document, material) =>
        material.setNormalTexture(texture(document)),
      ),
    );

    expect(layer).toContain(
      'normal3f inputs:normal.connect = </Root/Materials/Material_0/NormalTexture.outputs:rgb>',
    );
    expect(layer).toContain('float4 inputs:scale = (2, 2, 2, 1)');
    expect(layer).toContain('float4 inputs:bias = (-1, -1, -1, 0)');
  });

  it('carries the opacity of a BLEND material and none of an opaque one', () => {
    const blended = buildUsdPackageSource(
      buildDocument((_document, material) =>
        material.setAlphaMode('BLEND').setBaseColorFactor([1, 1, 1, 0.4]),
      ),
    );
    const opaque = buildUsdPackageSource(buildDocument());

    expect(blended.layer).toContain('float inputs:opacity = 0.4');
    expect(opaque.layer).not.toContain('inputs:opacity');
  });

  it('refuses a texture format AR Quick Look cannot read', () => {
    const build = () =>
      buildUsdPackageSource(
        buildDocument((document, material) =>
          material.setBaseColorTexture(texture(document, PNG, 'image/webp')),
        ),
      );

    expect(build).toThrow(ModelProcessingError);
    expect(build).toThrow('USDZ_INVALID');
  });

  it('refuses a document without a scene', () => {
    expect(() => buildUsdPackageSource(new Document())).toThrow(
      'MODEL_INVALID',
    );
  });
});
