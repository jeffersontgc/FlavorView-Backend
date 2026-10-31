import type { CookieOptions, Response } from 'express';
import type { IssuedSession } from '../../types/auth.js';
import { AUTH_COOKIES } from '../../utils/constants.js';

export interface AuthCookieSettings {
  domain?: string;
  isProduction: boolean;
}

/**
 * Every auth cookie: httpOnly (scripts cannot read it), SameSite=Lax (not
 * sent on cross-site POSTs) and Secure in production (never over plain HTTP).
 */
const buildAuthCookieOptions = ({ domain, isProduction }: AuthCookieSettings): CookieOptions => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: isProduction,
  path: '/',
  domain,
});

export const setAuthCookies = (
  res: Response,
  session: IssuedSession,
  settings: AuthCookieSettings,
): void => {
  const options = buildAuthCookieOptions(settings);
  res.cookie(AUTH_COOKIES.ACCESS_TOKEN, session.accessToken, {
    ...options,
    expires: session.accessTokenExpiresAt,
  });
  res.cookie(AUTH_COOKIES.REFRESH_TOKEN, session.refreshToken, {
    ...options,
    expires: session.refreshTokenExpiresAt,
  });
};

// Browsers only replace a cookie with the same name, domain and path.
export const clearAuthCookies = (res: Response, settings: AuthCookieSettings): void => {
  const options = buildAuthCookieOptions(settings);
  for (const name of Object.values(AUTH_COOKIES)) res.clearCookie(name, options);
};
