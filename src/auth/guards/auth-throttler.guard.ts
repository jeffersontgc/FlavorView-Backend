import { Injectable, UseGuards, applyDecorators } from '@nestjs/common';
import { Throttle, type ThrottlerGetTrackerFunction } from '@nestjs/throttler';
import { GqlThrottlerGuard } from '../../common/guards/gql-throttler.guard.js';
import { AUTH_THROTTLERS, THROTTLE_LIMITS } from '../../utils/constants.js';

export interface AuthThrottleRule {
  limit: number;
  ttl: number;
}

/**
 * Rate limiter of the auth mutations, on top of the global one. It only
 * evaluates its own two throttlers (whatever the app registers globally):
 * the identity one (client IP + targeted account) and the IP one.
 */
@Injectable()
export class AuthThrottlerGuard extends GqlThrottlerGuard {
  async onModuleInit(): Promise<void> {
    await super.onModuleInit();
    this.throttlers = [
      { name: AUTH_THROTTLERS.IDENTITY, ...THROTTLE_LIMITS.SIGN_IN_IDENTITY },
      { name: AUTH_THROTTLERS.IP, ...THROTTLE_LIMITS.SIGN_IN_IP },
    ];
  }
}

// Rate-limits one auth resolver method with its own rules and tracker.
export const AuthThrottle = (
  identityRule: AuthThrottleRule,
  ipRule: AuthThrottleRule,
  trackIdentity: ThrottlerGetTrackerFunction,
) =>
  applyDecorators(
    Throttle({
      [AUTH_THROTTLERS.IDENTITY]: { ...identityRule, getTracker: trackIdentity },
      [AUTH_THROTTLERS.IP]: ipRule,
    }),
    UseGuards(AuthThrottlerGuard),
  );
