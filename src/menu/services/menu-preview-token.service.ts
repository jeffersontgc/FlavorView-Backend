import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { jwtConfig } from '../../config/jwt.config.js';
import {
  AUTH_TOKENS,
  MENU_MESSAGES,
  MENU_PREVIEW_TOKEN,
} from '../../utils/constants.js';

const TOKEN_OPTIONS = {
  algorithm: AUTH_TOKENS.ALGORITHM,
  issuer: AUTH_TOKENS.ISSUER,
  audience: MENU_PREVIEW_TOKEN.AUDIENCE,
} as const;

const VERIFY_OPTIONS = {
  algorithms: [AUTH_TOKENS.ALGORITHM],
  issuer: AUTH_TOKENS.ISSUER,
  audience: MENU_PREVIEW_TOKEN.AUDIENCE,
};

interface MenuPreviewPayload {
  sub: string;
}

/**
 * Short-lived link that lets the web app render a template for a restaurant
 * that is not being served yet. Own secret and audience: it never passes as a session.
 */
@Injectable()
export class MenuPreviewTokenService {
  constructor(
    private readonly jwtService: JwtService,
    @Inject(jwtConfig.KEY)
    private readonly jwt: ConfigType<typeof jwtConfig>,
  ) {}

  sign(restaurantUuid: string): string {
    const payload: MenuPreviewPayload = { sub: restaurantUuid };
    return this.jwtService.sign(payload, {
      ...TOKEN_OPTIONS,
      secret: this.jwt.menuPreviewSecret,
      expiresIn: MENU_PREVIEW_TOKEN.TTL,
    });
  }

  // verify(), never decode(): checks signature, expiry, algorithm, iss and aud. Returns the restaurant uuid.
  verify(token: string): string {
    try {
      return this.jwtService.verify<MenuPreviewPayload>(token, {
        ...VERIFY_OPTIONS,
        secret: this.jwt.menuPreviewSecret,
      }).sub;
    } catch {
      throw new UnauthorizedException(MENU_MESSAGES.INVALID_PREVIEW_TOKEN);
    }
  }
}
