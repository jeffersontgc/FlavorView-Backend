import type { bbox, mat4 } from '@gltf-transform/core';
import { MODEL_PROCESSING } from '../../utils/constants.js';
import { ModelProcessingError } from '../model-processing.error.js';

const X_AXIS = 0;
const Y_AXIS = 1;
const Z_AXIS = 2;

/**
 * Matrix that places the model on the table: scaled so its widest horizontal
 * extent (X or Z) is the plate diameter in meters, centered on X/Z and with
 * its lowest point at Y = 0. glTF is +Y up, so Y is the vertical axis.
 */
export const buildPlateFitMatrix = (
  bounds: bbox,
  plateDiameterCm: number,
): mat4 => {
  const { min, max } = bounds;
  const horizontalExtent = Math.max(
    max[X_AXIS] - min[X_AXIS],
    max[Z_AXIS] - min[Z_AXIS],
  );
  if (!Number.isFinite(horizontalExtent) || horizontalExtent <= 0)
    throw new ModelProcessingError(
      'MODEL_INVALID',
      'the model has no horizontal extent',
    );

  const scale =
    plateDiameterCm / MODEL_PROCESSING.CENTIMETERS_PER_METER / horizontalExtent;
  const centerX = (min[X_AXIS] + max[X_AXIS]) / 2;
  const centerZ = (min[Z_AXIS] + max[Z_AXIS]) / 2;
  // Column-major: uniform scale, then the translation in the last column.
  return [
    scale,
    0,
    0,
    0,
    0,
    scale,
    0,
    0,
    0,
    0,
    scale,
    0,
    -centerX * scale,
    -min[Y_AXIS] * scale,
    -centerZ * scale,
    1,
  ];
};

export const listTextureSizesPx = (): number[] => [
  ...new Set(
    MODEL_PROCESSING.BUDGET_STEPS.map((step) => step.maxTextureSizePx),
  ),
];

export const formatMegabytes = (bytes: number): string =>
  `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
