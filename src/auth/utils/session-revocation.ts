import { createHash, timingSafeEqual } from 'node:crypto';
import type { User } from '../../users/users.entity.js';
import { AUTH_MESSAGES } from '../../utils/constants.js';
import { toEpochSeconds } from '../../utils/date.js';
import { Role } from '../../utils/roles.js';
import type { UserSession } from '../user_sessions.entity.js';

// Refresh tokens are stored hashed: a database leak hands out no session.
export const hashRefreshToken = (refreshToken: string): string =>
  createHash('sha256').update(refreshToken).digest('hex');

// Constant-time comparison of two hex hashes.
export const isSameTokenHash = (left: string, right: string): boolean => {
  const leftBuffer = Buffer.from(left, 'hex');
  const rightBuffer = Buffer.from(right, 'hex');
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
};

export const isSessionUsable = (
  session: Pick<UserSession, 'revokedAt' | 'expiresAt'>,
  now: Date,
): boolean =>
  session.revokedAt === null && session.expiresAt.getTime() > now.getTime();

/**
 * True when a token was issued before the password last changed. `iat` has
 * second precision, so a token issued in the same second as the change is
 * kept (signing in right after changing the password must work); a token
 * without `iat` is rejected once the password ever changed.
 */
export const isIssuedBeforePasswordChange = (
  iat: number | undefined,
  passwordChangedAt: Date | null,
): boolean => {
  if (passwordChangedAt === null) return false;
  if (typeof iat !== 'number' || !Number.isFinite(iat)) return true;
  return iat < toEpochSeconds(passwordChangedAt);
};

type AccountState = Pick<User, 'isActive' | 'deletedAt' | 'restaurantId'> & {
  role?: { value: Role } | null;
  restaurant?: {
    deletedAt: Date | null;
    config?: { isActive: boolean } | null;
  } | null;
};

/**
 * Why an account may not sign in or keep its sessions, or null when it may:
 * a deactivated or deleted user, or an owner whose restaurant is gone or
 * disabled (the root console turns restaurants off). The role, restaurant and
 * restaurant config relations must be loaded.
 */
export const getAccountBlockReason = (
  user: AccountState | null | undefined,
): string | null => {
  if (!user || !user.isActive || user.deletedAt !== null || !user.role) {
    return AUTH_MESSAGES.ACCOUNT_INACTIVE;
  }
  if (user.role.value !== Role.OWNER) return null;
  const { restaurant } = user;
  if (
    user.restaurantId === null ||
    !restaurant ||
    !restaurant.config?.isActive ||
    restaurant.deletedAt !== null
  ) {
    return AUTH_MESSAGES.RESTAURANT_INACTIVE;
  }
  return null;
};
