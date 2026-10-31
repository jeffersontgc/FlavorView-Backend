import type { Request } from 'express';
import type { Role } from '../utils/roles.js';

// Claims of an access token (what the signer adds: iat, exp, iss, aud).
export interface AccessTokenPayload {
  sub: string; // users.uuid
  sid: string; // user_sessions.uuid
  email: string;
  role: Role;
  iat?: number;
  exp?: number;
}

export interface RefreshTokenPayload {
  sub: string;
  sid: string;
  iat?: number;
  exp?: number;
}

/**
 * `req.user` of an authenticated request, built by JwtStrategy from the
 * database (never from the token claims alone).
 */
export interface AuthUser {
  id: number;
  uuid: string;
  email: string;
  role: Role;
  restaurantId: number | null;
  // The owner's restaurant; null for root.
  restaurantUuid: string | null;
  sessionId: number;
  sessionUuid: string;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

// What a sign-in or refresh hands to the resolver (which sets the cookies).
export interface IssuedSession {
  accessToken: string;
  accessTokenExpiresAt: Date;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}
