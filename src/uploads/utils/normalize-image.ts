import sharp, { type OutputInfo } from 'sharp';
import { IMAGE_UPLOAD } from '../../utils/constants.js';

export type ImageSize = { width: number; height: number };

// Thrown when the bytes are not a decodable image (corrupt, truncated, too many pixels).
export class UnreadableImageError extends Error {}

/**
 * The stored image: turned upright by its EXIF orientation, center-cropped
 * (`cover`) to exactly `size` (a no-op when the admin already cropped it),
 * re-encoded as WebP. sharp writes no metadata unless asked: EXIF, GPS and
 * ICC are dropped.
 */
export const normalizeImage = async (
  input: Buffer,
  size: ImageSize,
): Promise<Buffer> => {
  let output: { data: Buffer; info: OutputInfo };
  try {
    output = await sharp(input, {
      limitInputPixels: IMAGE_UPLOAD.MAX_INPUT_PIXELS,
      failOn: 'error',
    })
      .autoOrient()
      .resize(size.width, size.height, { fit: 'cover', position: 'centre' })
      .webp({ quality: IMAGE_UPLOAD.WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true });
  } catch (error) {
    throw new UnreadableImageError('Image could not be decoded', {
      cause: error,
    });
  }
  // The exact size is the contract of every stored image: anything else is a bug, never stored.
  if (output.info.width !== size.width || output.info.height !== size.height) {
    throw new Error(
      `Normalized image is ${output.info.width}x${output.info.height}, expected ${size.width}x${size.height}`,
    );
  }
  return output.data;
};
