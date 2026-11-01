import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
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
  IMAGE_UPLOAD,
  IMAGE_UPLOAD_MESSAGES,
  IMAGE_UPLOAD_THROTTLE,
  IMAGE_UPLOAD_THROTTLER,
} from '../utils/constants.js';
import { Role } from '../utils/roles.js';
import { UploadImageBody } from './dto/upload-image.dto.js';
import { ImageUploadThrottlerGuard } from './guards/image-upload-throttler.guard.js';
import {
  ImageUploadsService,
  type UploadedImage,
  type UploadedImageFile,
} from './image-uploads.service.js';

@Controller('uploads')
export class ImageUploadsController {
  constructor(private readonly imageUploadsService: ImageUploadsService) {}

  // Memory storage: nothing is stored until the image is decoded and resized. Multer answers 413 above MAX_BYTES.
  @Post('images')
  @HttpCode(HttpStatus.CREATED)
  @Roles(Role.OWNER, Role.ROOT)
  @UseGuards(ImageUploadThrottlerGuard)
  @Throttle({ [IMAGE_UPLOAD_THROTTLER]: IMAGE_UPLOAD_THROTTLE })
  @UseInterceptors(
    FileInterceptor(IMAGE_UPLOAD.FIELD_NAME, {
      limits: { fileSize: IMAGE_UPLOAD.MAX_BYTES, files: 1 },
    }),
  )
  uploadImage(
    @CurrentUser() user: AuthUser,
    @Body() body: UploadImageBody,
    @UploadedFile() file: UploadedImageFile | undefined,
  ): Promise<UploadedImage> {
    if (!file)
      throw new BadRequestException(IMAGE_UPLOAD_MESSAGES.FILE_REQUIRED);
    return this.imageUploadsService.upload(user, body, file);
  }
}
