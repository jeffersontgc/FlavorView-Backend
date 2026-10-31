import { Type } from 'class-transformer';
import { IsEnum, IsInt, Max, Min } from 'class-validator';
import { SCAN_PHOTO } from '../../utils/constants.js';
import { ScanRing } from '../../utils/enums/dish-scans.js';

// Multipart fields arrive as strings; `index` is converted before validation.
export class UploadScanPhotoBody {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(SCAN_PHOTO.MAX_INDEX)
  index: number;

  @IsEnum(ScanRing)
  ring: ScanRing;
}
