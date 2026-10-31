import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import type { AuthUser } from '../types/auth.js';
import {
  DISH_SCAN_MESSAGES,
  SCAN_PHOTO,
  SCAN_PHOTO_THROTTLE,
  SCAN_PHOTO_THROTTLER,
  UUID_VERSION,
} from '../utils/constants.js';
import { Role } from '../utils/roles.js';
import { DishScansService, type RecordedPhoto } from './dish-scans.service.js';
import { UploadScanPhotoBody } from './dto/upload-scan-photo.dto.js';
import { ScanPhotoThrottlerGuard } from './guards/scan-photo-throttler.guard.js';

// The part of multer's memory-storage file this endpoint reads.
interface UploadedPhoto {
  buffer: Buffer;
}

@Controller('dish-scans')
export class DishScanPhotosController {
  constructor(private readonly dishScansService: DishScansService) {}

  // Memory storage: nothing touches the disk until the scan is verified to be
  // the caller's. Multer answers 413 above MAX_BYTES.
  @Post(':uuid/photos')
  @HttpCode(HttpStatus.CREATED)
  @Roles(Role.OWNER)
  @UseGuards(ScanPhotoThrottlerGuard)
  @Throttle({ [SCAN_PHOTO_THROTTLER]: SCAN_PHOTO_THROTTLE })
  @UseInterceptors(
    FileInterceptor(SCAN_PHOTO.FIELD_NAME, {
      limits: { fileSize: SCAN_PHOTO.MAX_BYTES, files: 1 },
    }),
  )
  uploadPhoto(
    @CurrentUser() user: AuthUser,
    @Param('uuid', new ParseUUIDPipe({ version: UUID_VERSION }))
    scanUuid: string,
    @Body() body: UploadScanPhotoBody,
    @UploadedFile() photo: UploadedPhoto | undefined,
  ): Promise<RecordedPhoto> {
    if (!photo)
      throw new BadRequestException(DISH_SCAN_MESSAGES.PHOTO_REQUIRED);
    return this.dishScansService.recordPhoto(
      user,
      scanUuid,
      body.index,
      body.ring,
      photo.buffer,
    );
  }
}
