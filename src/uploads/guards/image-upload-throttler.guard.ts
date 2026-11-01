import { Injectable } from '@nestjs/common';
import { GqlThrottlerGuard } from '../../common/guards/gql-throttler.guard.js';
import type { AuthRequest } from '../../types/auth.js';
import {
  IMAGE_UPLOAD_THROTTLE,
  IMAGE_UPLOAD_THROTTLER,
  THROTTLE_TRACKER_PREFIX,
} from '../../utils/constants.js';

/**
 * Image upload limit per signed-in user. A controller-level guard runs after
 * the global authentication, so `req.user` is already set; it only evaluates
 * its own throttler, whatever the app registers globally.
 */
@Injectable()
export class ImageUploadThrottlerGuard extends GqlThrottlerGuard {
  async onModuleInit(): Promise<void> {
    await super.onModuleInit();
    this.throttlers = [
      { name: IMAGE_UPLOAD_THROTTLER, ...IMAGE_UPLOAD_THROTTLE },
    ];
  }

  protected getTracker(request: Record<string, unknown>): Promise<string> {
    const user = (request as unknown as AuthRequest).user;
    return Promise.resolve(
      `${THROTTLE_TRACKER_PREFIX.USER}${user?.uuid ?? 'anonymous'}`,
    );
  }
}
