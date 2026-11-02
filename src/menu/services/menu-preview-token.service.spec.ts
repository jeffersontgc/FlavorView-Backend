import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { v4 as uuidv4 } from 'uuid';
import { jwtConfig } from '../../config/jwt.config.js';
import {
  AUTH_TOKENS,
  MENU_MESSAGES,
  MENU_PREVIEW_TOKEN,
} from '../../utils/constants.js';
import { MenuPreviewTokenService } from './menu-preview-token.service.js';

const PREVIEW_SECRET = 'p'.repeat(40);
const ACCESS_SECRET = 'a'.repeat(40);

// A real JwtService (pure computation, no I/O): the point is what verify() refuses.
describe('MenuPreviewTokenService', () => {
  let service: MenuPreviewTokenService;
  let jwtService: JwtService;
  const restaurantUuid = uuidv4();

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        MenuPreviewTokenService,
        JwtService,
        {
          provide: jwtConfig.KEY,
          useValue: {
            menuPreviewSecret: PREVIEW_SECRET,
            accessSecret: ACCESS_SECRET,
          },
        },
      ],
    }).compile();
    service = moduleRef.get(MenuPreviewTokenService);
    jwtService = moduleRef.get(JwtService);
  });

  it('verifies the token it signed and gives back the restaurant uuid', () => {
    expect(service.verify(service.sign(restaurantUuid))).toBe(restaurantUuid);
  });

  it('puts only the restaurant in the token, for the preview audience and a short life', () => {
    const payload = jwtService.decode<Record<string, unknown>>(
      service.sign(restaurantUuid),
    );

    expect(payload).toMatchObject({
      sub: restaurantUuid,
      aud: MENU_PREVIEW_TOKEN.AUDIENCE,
      iss: AUTH_TOKENS.ISSUER,
    });
    expect(Object.keys(payload).sort()).toEqual([
      'aud',
      'exp',
      'iat',
      'iss',
      'sub',
    ]);
  });

  it('refuses a session token signed with another secret and audience', () => {
    const sessionToken = jwtService.sign(
      { sub: restaurantUuid },
      {
        secret: ACCESS_SECRET,
        issuer: AUTH_TOKENS.ISSUER,
        algorithm: AUTH_TOKENS.ALGORITHM,
      },
    );

    expect(() => service.verify(sessionToken)).toThrow(
      new UnauthorizedException(MENU_MESSAGES.INVALID_PREVIEW_TOKEN),
    );
  });

  it('refuses a token with the right secret but another audience', () => {
    const otherAudience = jwtService.sign(
      { sub: restaurantUuid },
      {
        secret: PREVIEW_SECRET,
        issuer: AUTH_TOKENS.ISSUER,
        audience: 'something-else',
        algorithm: AUTH_TOKENS.ALGORITHM,
      },
    );

    expect(() => service.verify(otherAudience)).toThrow(UnauthorizedException);
  });

  it('refuses an expired token', () => {
    const expired = jwtService.sign(
      { sub: restaurantUuid },
      {
        secret: PREVIEW_SECRET,
        issuer: AUTH_TOKENS.ISSUER,
        audience: MENU_PREVIEW_TOKEN.AUDIENCE,
        algorithm: AUTH_TOKENS.ALGORITHM,
        expiresIn: -10,
      },
    );

    expect(() => service.verify(expired)).toThrow(UnauthorizedException);
  });

  it('refuses garbage', () => {
    expect(() => service.verify('not-a-token')).toThrow(UnauthorizedException);
  });
});
