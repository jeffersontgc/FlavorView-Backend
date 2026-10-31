import type {
  Accessor,
  Document,
  Material,
  Primitive,
  Texture,
  TextureInfo,
} from '@gltf-transform/core';
import {
  getMainScene,
  isTrianglePrimitive,
} from '../gltf/gltf-document.helpers.js';
import { ModelProcessingError } from '../model-processing.error.js';

/** A USD root layer (text) plus the texture files it references. */
export interface UsdPackageSource {
  layer: string;
  textures: Array<{ path: string; data: Uint8Array }>;
}

type UsdTextureOutput = 'rgb' | 'r' | 'g' | 'b';

interface UsdTextureShader {
  name: string;
  file: string;
  colorSpace: 'sRGB' | 'raw';
  outputs: UsdTextureOutput[];
  scale?: number[];
  bias?: number[];
}

const ROOT_PRIM_PATH = '/Root';
const MATERIALS_PATH = `${ROOT_PRIM_PATH}/Materials`;
const TEXTURES_FOLDER = 'textures';
const UV_PRIMVAR = 'st';
const FLOAT_SIGNIFICANT_DIGITS = 7;
const INDENT = '    ';

// AR Quick Look reads PNG and JPEG only (the optimizer writes JPEG).
const TEXTURE_EXTENSION_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

// glTF sampler wrap codes → UsdUVTexture wrap tokens.
const WRAP_BY_GLTF_CODE: Record<number, string> = {
  33071: 'clamp',
  33648: 'mirror',
  10497: 'repeat',
};

// UsdUVTexture remaps a tangent-space normal map from [0, 1] to [-1, 1].
const NORMAL_MAP_SCALE = [2, 2, 2, 1];
const NORMAL_MAP_BIAS = [-1, -1, -1, 0];

const formatFloat = (value: number): string =>
  String(Number(value.toPrecision(FLOAT_SIGNIFICANT_DIGITS)));

const formatTuple = (values: ArrayLike<number>): string =>
  `(${Array.from(values, formatFloat).join(', ')})`;

const indentLines = (lines: string[], depth: number): string[] =>
  lines.map((line) => (line ? INDENT.repeat(depth) + line : line));

const readTuples = (
  accessor: Accessor,
  mapTuple?: (tuple: number[]) => number[],
): string => {
  const tuples: string[] = [];
  const element: number[] = [];
  for (let i = 0; i < accessor.getCount(); i++) {
    accessor.getElement(i, element);
    tuples[i] = formatTuple(mapTuple ? mapTuple(element) : element);
  }
  return tuples.join(', ');
};

// glTF puts V = 0 at the top of the image; USD at the bottom.
const flipTextureV = ([u, v]: number[]): number[] => [u, 1 - v];

const readTriangleIndices = (
  primitive: Primitive,
  vertexCount: number,
): number[] => {
  const indices = primitive.getIndices();
  if (!indices) return Array.from({ length: vertexCount }, (_, i) => i);
  return Array.from({ length: indices.getCount() }, (_, i) =>
    indices.getScalar(i),
  );
};

const buildTextureFileName = (document: Document, texture: Texture): string => {
  const extension = TEXTURE_EXTENSION_BY_MIME[texture.getMimeType()];
  if (!extension)
    throw new ModelProcessingError(
      'USDZ_INVALID',
      `texture format ${texture.getMimeType()} is not supported by AR Quick Look`,
    );
  const index = document.getRoot().listTextures().indexOf(texture);
  return `${TEXTURES_FOLDER}/texture_${index}.${extension}`;
};

const buildTextureShaderLines = (
  shader: UsdTextureShader,
  materialPath: string,
  textureInfo: TextureInfo | null,
): string[] => [
  `def Shader "${shader.name}"`,
  '{',
  ...indentLines(
    [
      'uniform token info:id = "UsdUVTexture"',
      `asset inputs:file = @./${shader.file}@`,
      `float2 inputs:st.connect = <${materialPath}/TexCoordReader.outputs:result>`,
      `token inputs:sourceColorSpace = "${shader.colorSpace}"`,
      `token inputs:wrapS = "${WRAP_BY_GLTF_CODE[textureInfo?.getWrapS() ?? 10497] ?? 'repeat'}"`,
      `token inputs:wrapT = "${WRAP_BY_GLTF_CODE[textureInfo?.getWrapT() ?? 10497] ?? 'repeat'}"`,
      ...(shader.scale
        ? [`float4 inputs:scale = ${formatTuple(shader.scale)}`]
        : []),
      ...(shader.bias
        ? [`float4 inputs:bias = ${formatTuple(shader.bias)}`]
        : []),
      ...shader.outputs.map((output) =>
        output === 'rgb' ? 'float3 outputs:rgb' : `float outputs:${output}`,
      ),
    ],
    1,
  ),
  '}',
];

/**
 * UsdPreviewSurface equivalent of a glTF metallic-roughness material: base
 * color, metallic/roughness (G/B channels), normal and occlusion (R channel).
 */
const buildMaterialLines = (
  document: Document,
  material: Material,
  materialName: string,
  textures: Map<Texture, string>,
): string[] => {
  const materialPath = `${MATERIALS_PATH}/${materialName}`;
  const surfaceInputs: string[] = [];
  const textureShaders: string[] = [];

  const addTexture = (
    texture: Texture | null,
    textureInfo: TextureInfo | null,
    shader: Omit<UsdTextureShader, 'file'>,
  ): boolean => {
    if (!texture) return false;
    const file =
      textures.get(texture) ?? buildTextureFileName(document, texture);
    textures.set(texture, file);
    textureShaders.push(
      ...buildTextureShaderLines(
        { ...shader, file },
        materialPath,
        textureInfo,
      ),
    );
    return true;
  };
  const connect = (
    input: string,
    shaderName: string,
    output: UsdTextureOutput,
  ): string =>
    `${input}.connect = <${materialPath}/${shaderName}.outputs:${output}>`;

  const baseColor = material.getBaseColorFactor();
  if (
    addTexture(
      material.getBaseColorTexture(),
      material.getBaseColorTextureInfo(),
      {
        name: 'BaseColorTexture',
        colorSpace: 'sRGB',
        outputs: ['rgb'],
        scale: baseColor,
      },
    )
  )
    surfaceInputs.push(
      connect('color3f inputs:diffuseColor', 'BaseColorTexture', 'rgb'),
    );
  else
    surfaceInputs.push(
      `color3f inputs:diffuseColor = ${formatTuple(baseColor.slice(0, 3))}`,
    );

  if (
    addTexture(
      material.getMetallicRoughnessTexture(),
      material.getMetallicRoughnessTextureInfo(),
      {
        name: 'MetallicRoughnessTexture',
        colorSpace: 'raw',
        outputs: ['g', 'b'],
        scale: [
          1,
          material.getRoughnessFactor(),
          material.getMetallicFactor(),
          1,
        ],
      },
    )
  )
    surfaceInputs.push(
      connect('float inputs:roughness', 'MetallicRoughnessTexture', 'g'),
      connect('float inputs:metallic', 'MetallicRoughnessTexture', 'b'),
    );
  else
    surfaceInputs.push(
      `float inputs:roughness = ${formatFloat(material.getRoughnessFactor())}`,
      `float inputs:metallic = ${formatFloat(material.getMetallicFactor())}`,
    );

  if (
    addTexture(material.getNormalTexture(), material.getNormalTextureInfo(), {
      name: 'NormalTexture',
      colorSpace: 'raw',
      outputs: ['rgb'],
      scale: NORMAL_MAP_SCALE,
      bias: NORMAL_MAP_BIAS,
    })
  )
    surfaceInputs.push(
      connect('normal3f inputs:normal', 'NormalTexture', 'rgb'),
    );

  if (
    addTexture(
      material.getOcclusionTexture(),
      material.getOcclusionTextureInfo(),
      {
        name: 'OcclusionTexture',
        colorSpace: 'raw',
        outputs: ['r'],
      },
    )
  )
    surfaceInputs.push(
      connect('float inputs:occlusion', 'OcclusionTexture', 'r'),
    );

  if (material.getAlphaMode() === 'BLEND')
    surfaceInputs.push(`float inputs:opacity = ${formatFloat(baseColor[3])}`);

  return [
    `def Material "${materialName}"`,
    '{',
    ...indentLines(
      [
        `token outputs:surface.connect = <${materialPath}/PreviewSurface.outputs:surface>`,
        '',
        'def Shader "PreviewSurface"',
        '{',
        ...indentLines(
          [
            'uniform token info:id = "UsdPreviewSurface"',
            ...surfaceInputs,
            'int inputs:useSpecularWorkflow = 0',
            'token outputs:surface',
          ],
          1,
        ),
        '}',
        '',
        'def Shader "TexCoordReader"',
        '{',
        ...indentLines(
          [
            'uniform token info:id = "UsdPrimvarReader_float2"',
            `string inputs:varname = "${UV_PRIMVAR}"`,
            'float2 outputs:result',
          ],
          1,
        ),
        '}',
        ...textureShaders,
      ],
      1,
    ),
    '}',
  ];
};

const buildMeshLines = (
  primitive: Primitive,
  meshName: string,
  materialName: string | null,
): string[] => {
  const positions = primitive.getAttribute('POSITION') as Accessor;
  const normals = primitive.getAttribute('NORMAL');
  const uvs = primitive.getAttribute('TEXCOORD_0');
  const indices = readTriangleIndices(primitive, positions.getCount());
  const faceCount = indices.length / 3;
  const isDoubleSided = primitive.getMaterial()?.getDoubleSided() ?? false;

  return [
    `def Mesh "${meshName}" (`,
    `${INDENT}prepend apiSchemas = ["MaterialBindingAPI"]`,
    ')',
    '{',
    ...indentLines(
      [
        `float3[] extent = [${formatTuple(positions.getMin([]))}, ${formatTuple(positions.getMax([]))}]`,
        `int[] faceVertexCounts = [${Array.from({ length: faceCount }, () => '3').join(', ')}]`,
        `int[] faceVertexIndices = [${indices.join(', ')}]`,
        ...(materialName
          ? [`rel material:binding = <${MATERIALS_PATH}/${materialName}>`]
          : []),
        ...(normals
          ? [
              `normal3f[] normals = [${readTuples(normals)}] (`,
              `${INDENT}interpolation = "vertex"`,
              ')',
            ]
          : []),
        `point3f[] points = [${readTuples(positions)}]`,
        ...(uvs
          ? [
              `texCoord2f[] primvars:${UV_PRIMVAR} = [${readTuples(uvs, flipTextureV)}] (`,
              `${INDENT}interpolation = "vertex"`,
              ')',
            ]
          : []),
        `uniform bool doubleSided = ${isDoubleSided ? 1 : 0}`,
        'uniform token subdivisionScheme = "none"',
      ],
      1,
    ),
    '}',
  ];
};

/**
 * Writes the model as a USD text layer for AR Quick Look: one Mesh per glTF
 * triangle primitive with UsdPreviewSurface materials, +Y up and meters
 * (`upAxis = "Y"`, `metersPerUnit = 1`, glTF's own conventions). Expects node
 * transforms already baked into the vertices (`bakeNodeTransforms`).
 */
export const buildUsdPackageSource = (document: Document): UsdPackageSource => {
  const scene = getMainScene(document);
  if (!scene)
    throw new ModelProcessingError('MODEL_INVALID', 'the model has no scene');

  const textures = new Map<Texture, string>();
  const materialNames = new Map<Material, string>();
  const materialLines: string[] = [];
  const meshLines: string[] = [];

  const primitives: Primitive[] = [];
  scene.traverse((node) => {
    primitives.push(
      ...(node.getMesh()?.listPrimitives().filter(isTrianglePrimitive) ?? []),
    );
  });

  primitives.forEach((primitive, primitiveIndex) => {
    const material = primitive.getMaterial();
    let materialName: string | null = null;
    if (material) {
      materialName =
        materialNames.get(material) ?? `Material_${materialNames.size}`;
      if (!materialNames.has(material)) {
        materialNames.set(material, materialName);
        materialLines.push(
          ...buildMaterialLines(document, material, materialName, textures),
        );
      }
    }
    meshLines.push(
      ...buildMeshLines(primitive, `Mesh_${primitiveIndex}`, materialName),
    );
  });

  const layer = [
    '#usda 1.0',
    '(',
    `${INDENT}defaultPrim = "Root"`,
    `${INDENT}metersPerUnit = 1`,
    `${INDENT}upAxis = "Y"`,
    ')',
    '',
    'def Xform "Root" (',
    `${INDENT}kind = "component"`,
    ')',
    '{',
    ...indentLines(
      [
        'def Scope "Materials"',
        '{',
        ...indentLines(materialLines, 1),
        '}',
        ...meshLines,
      ],
      1,
    ),
    '}',
    '',
  ].join('\n');

  return {
    layer,
    textures: [...textures].map(([texture, path]) => ({
      path,
      data: texture.getImage() ?? new Uint8Array(),
    })),
  };
};
