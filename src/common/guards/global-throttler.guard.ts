import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { Request } from 'express';
import { jwtConfig } from '../../config/jwt.config.js';
import type { AccessTokenPayload } from '../../types/auth.js';
import { AUTH_COOKIES, AUTH_TOKENS, THROTTLE_TRACKER_PREFIX } from '../../utils/constants.js';
import { getClientIp } from '../http/client-info.js';
import { GqlThrottlerGuard } from './gql-throttler.guard.js';

const BEARER_PREFIX = 'Bearer ';

// Same sources as JwtStrategy: the panel cookie first, then the Authorization header.
const readAccessToken = (req: Partial<Request>): string | undefined => {
  const fromCookie: unknown = req.cookies?.[AUTH_COOKIES.ACCESS_TOKEN];
  if (typeof fromCookie === 'string' && fromCookie) return fromCookie;
  const header = req.headers?.authorization;
  return header?.startsWith(BEARER_PREFIX) ? header.slice(BEARER_PREFIX.length) : undefined;
};

/**
 * Global rate limit (THROTTLE_LIMITS.GLOBAL), registered as the first
 * APP_GUARD so floods are refused before any authentication work. A request
 * with a valid access token is counted per user, so the owners behind one
 * admin server (all of them share its IP) do not share one bucket; the
 * signature check is local (no database). Anything else is counted per IP.
 */
@Injectable()
export class GlobalThrottlerGuard extends GqlThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly jwtService: JwtService,
    @Inject(jwtConfig.KEY) private readonly jwt: ConfigType<typeof jwtConfig>,
  ) {
    super(options, storageService, reflector);
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    const userUuid = await this.readVerifiedUserUuid(req as Partial<Request>);
    return userUuid
      ? `${THROTTLE_TRACKER_PREFIX.USER}${userUuid}`
      : `${THROTTLE_TRACKER_PREFIX.IP}${getClientIp(req)}`;
  }

  // The token's subject when its signature, expiry, issuer and audience hold; otherwise undefined.
  private async readVerifiedUserUuid(req: Partial<Request>): Promise<string | undefined> {
    const token = readAccessToken(req);
    if (!token) return undefined;
    try {
      const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token, {
        secret: this.jwt.accessSecret,
        algorithms: [AUTH_TOKENS.ALGORITHM],
        issuer: AUTH_TOKENS.ISSUER,
        audience: AUTH_TOKENS.AUDIENCE,
      });
      return typeof payload.sub === 'string' && payload.sub ? payload.sub : undefined;
    } catch {
      // Expired, forged or malformed: counted per IP like any anonymous request
      return undefined;
    }
  }
}
