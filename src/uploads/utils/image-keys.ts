import { IMAGE_UPLOAD } from '../../utils/constants.js';
import type { ImageUploadKind } from '../../utils/enums/image-uploads.js';

// Public bucket (never under the private `photos` segment); a new uuid per upload keeps the URL immutable.
export const buildImageUploadKey = (
  restaurantUuid: string,
  kind: ImageUploadKind,
  fileUuid: string,
): string =>
  `restaurants/${restaurantUuid}/${kind}/${fileUuid}.${IMAGE_UPLOAD.EXTENSION}`;
