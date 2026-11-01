import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  PayloadTooLargeException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { RestaurantService } from '../restaurants/services/restaurant.service.js';
import { FileStorage } from '../storage/file-storage.js';
import type { AuthUser } from '../types/auth.js';
import {
  IMAGE_UPLOAD,
  IMAGE_UPLOAD_MESSAGES,
  IMAGE_UPLOAD_SIZES,
} from '../utils/constants.js';
import type { ImageUploadKind } from '../utils/enums/image-uploads.js';
import { Role } from '../utils/roles.js';
import {
  detectImageFormat,
  hasDeclaredFormatMismatch,
} from './utils/image-format.js';
import { buildImageUploadKey } from './utils/image-keys.js';
import {
  normalizeImage,
  UnreadableImageError,
} from './utils/normalize-image.js';

// The part of multer's memory-storage file this service reads.
export interface UploadedImageFile {
  buffer: Buffer;
  mimetype?: string;
  originalname?: string;
}

export interface UploadImageRequest {
  kind: ImageUploadKind;
  restaurantUuid?: string;
}

export interface UploadedImage {
  url: string;
  width: number;
  height: number;
  kind: ImageUploadKind;
}

/**
 * Stores a restaurant image at its kind's exact size. It changes no
 * restaurant or dish: the forms save the returned URL in their usual fields.
 */
@Injectable()
export class ImageUploadsService {
  constructor(
    private readonly storage: FileStorage,
    private readonly restaurantService: RestaurantService,
  ) {}

  async upload(
    user: AuthUser,
    request: UploadImageRequest,
    file: UploadedImageFile,
  ): Promise<UploadedImage> {
    const restaurantUuid = await this.resolveRestaurantUuid(
      user,
      request.restaurantUuid,
    );
    assertAcceptedImage(file);
    const size = IMAGE_UPLOAD_SIZES[request.kind];
    const image = await normalizeOrReject(file.buffer, size);
    const key = buildImageUploadKey(restaurantUuid, request.kind, uuidv4());
    await this.storage.put(key, image, IMAGE_UPLOAD.CONTENT_TYPE);
    return {
      url: this.storage.getPublicUrl(key),
      width: size.width,
      height: size.height,
      kind: request.kind,
    };
  }

  // An owner uploads for their own restaurant only; root names an existing one.
  private async resolveRestaurantUuid(
    user: AuthUser,
    requestedUuid: string | undefined,
  ): Promise<string> {
    if (user.role === Role.ROOT) {
      if (!requestedUuid)
        throw new BadRequestException(
          IMAGE_UPLOAD_MESSAGES.RESTAURANT_REQUIRED,
        );
      const restaurant = await this.restaurantService.findByUuid(requestedUuid);
      return restaurant.uuid;
    }
    if (!user.restaurantUuid)
      throw new ForbiddenException(IMAGE_UPLOAD_MESSAGES.NO_RESTAURANT);
    if (requestedUuid && requestedUuid !== user.restaurantUuid) {
      throw new ForbiddenException(IMAGE_UPLOAD_MESSAGES.OTHER_RESTAURANT);
    }
    return user.restaurantUuid;
  }
}

// Size and real format first: nothing is decoded for a file that is not one of ours.
const assertAcceptedImage = (file: UploadedImageFile): void => {
  if (file.buffer.length > IMAGE_UPLOAD.MAX_BYTES)
    throw new PayloadTooLargeException(IMAGE_UPLOAD_MESSAGES.TOO_LARGE);
  const format = detectImageFormat(file.buffer);
  if (!format)
    throw new UnsupportedMediaTypeException(
      IMAGE_UPLOAD_MESSAGES.UNSUPPORTED_FORMAT,
    );
  if (
    hasDeclaredFormatMismatch(format, {
      mimeType: file.mimetype,
      fileName: file.originalname,
    })
  ) {
    throw new UnsupportedMediaTypeException(
      IMAGE_UPLOAD_MESSAGES.FORMAT_MISMATCH,
    );
  }
};

const normalizeOrReject = async (
  buffer: Buffer,
  size: { width: number; height: number },
): Promise<Buffer> => {
  try {
    return await normalizeImage(buffer, size);
  } catch (error) {
    if (error instanceof UnreadableImageError)
      throw new UnprocessableEntityException(IMAGE_UPLOAD_MESSAGES.UNREADABLE);
    throw error;
  }
};
