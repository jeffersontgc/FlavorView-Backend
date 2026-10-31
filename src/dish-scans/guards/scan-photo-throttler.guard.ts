import { Injectable } from '@nestjs/common';
import { GqlThrottlerGuard } from '../../common/guards/gql-throttler.guard.js';
import type { AuthRequest } from '../../types/auth.js';
import {
  SCAN_PHOTO_THROTTLE,
  SCAN_PHOTO_THROTTLER,
} from '../../utils/constants.js';

/**
 * Photo upload limit per signed-in user. A controller-level guard runs after
 * the global authentication, so `req.user` is already set; it only evaluates
 * its own throttler, whatever the app registers globally.
 */
@Injectable()
export class ScanPhotoThrottlerGuard extends GqlThrottlerGuard {
  async onModuleInit(): Promise<void> {
    await super.onModuleInit();
    this.throttlers = [{ name: SCAN_PHOTO_THROTTLER, ...SCAN_PHOTO_THROTTLE }];
  }

  protected getTracker(request: Record<string, unknown>): Promise<string> {
    const user = (request as unknown as AuthRequest).user;
    return Promise.resolve(`user-${user?.id ?? 'anonymous'}`);
  }
}
