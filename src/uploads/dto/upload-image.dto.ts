import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { UUID_VERSION } from '../../utils/constants.js';
import { ImageUploadKind } from '../../utils/enums/image-uploads.js';

// Multipart text fields of POST /uploads/images (the file travels apart).
export class UploadImageBody {
  @IsEnum(ImageUploadKind)
  kind: ImageUploadKind;

  // Root (console) names the restaurant; an owner may omit it (their own one is used).
  @IsOptional()
  @IsUUID(UUID_VERSION)
  restaurantUuid?: string;
}
