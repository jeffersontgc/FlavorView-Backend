import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import type { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { jwtConfig } from '../../config/jwt.config.js';
import type { AccessTokenPayload, AuthUser } from '../../types/auth.js';
import { AUTH_COOKIES, AUTH_TOKENS } from '../../utils/constants.js';
import { AuthService } from '../services/auth.service.js';

const extractFromCookie = (request: Request): string | null =>
  request?.cookies?.[AUTH_COOKIES.ACCESS_TOKEN] ?? null;

/**
 * Access token from the httpOnly cookie (web apps) or the Authorization
 * header (other clients). passport-jwt checks signature, expiry, algorithm,
 * issuer and audience before validate() runs.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    @Inject(jwtConfig.KEY) jwt: ConfigType<typeof jwtConfig>,
    private readonly authService: AuthService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        extractFromCookie,
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ]),
      ignoreExpiration: false,
      secretOrKey: jwt.accessSecret,
      algorithms: [AUTH_TOKENS.ALGORITHM],
      issuer: AUTH_TOKENS.ISSUER,
      audience: AUTH_TOKENS.AUDIENCE,
    });
  }

  validate(payload: AccessTokenPayload): Promise<AuthUser> {
    return this.authService.validateAccessToken(payload);
  }
}
