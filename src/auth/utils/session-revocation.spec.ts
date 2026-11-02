import { AUTH_MESSAGES } from '../../utils/constants.js';
import { Role } from '../../utils/roles.js';
import {
  getAccountBlockReason,
  hashRefreshToken,
  isIssuedBeforePasswordChange,
  isSameTokenHash,
  isSessionUsable,
} from './session-revocation.js';

const NOW = new Date('2026-10-31T12:00:00Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

describe('session-revocation', () => {
  it('hashes refresh tokens and compares the hashes', () => {
    const hash = hashRefreshToken('token-a');
    expect(hash).toHaveLength(64);
    expect(isSameTokenHash(hash, hashRefreshToken('token-a'))).toBe(true);
    expect(isSameTokenHash(hash, hashRefreshToken('token-b'))).toBe(false);
  });

  it('only accepts sessions that are neither revoked nor expired', () => {
    const later = new Date(NOW.getTime() + 1_000);
    expect(isSessionUsable({ revokedAt: null, expiresAt: later }, NOW)).toBe(
      true,
    );
    expect(isSessionUsable({ revokedAt: NOW, expiresAt: later }, NOW)).toBe(
      false,
    );
    expect(isSessionUsable({ revokedAt: null, expiresAt: NOW }, NOW)).toBe(
      false,
    );
  });

  it('rejects tokens issued before the last password change', () => {
    expect(isIssuedBeforePasswordChange(NOW_SECONDS, null)).toBe(false);
    expect(isIssuedBeforePasswordChange(NOW_SECONDS - 1, NOW)).toBe(true);
    // Same second: signing in right after the change keeps working.
    expect(isIssuedBeforePasswordChange(NOW_SECONDS, NOW)).toBe(false);
    expect(isIssuedBeforePasswordChange(undefined, NOW)).toBe(true);
  });

  describe('getAccountBlockReason', () => {
    const activeRestaurant = { deletedAt: null, config: { isActive: true } };
    const owner = {
      isActive: true,
      deletedAt: null,
      restaurantId: 10,
      role: { value: Role.OWNER },
      restaurant: activeRestaurant,
    };

    it('lets active owners with an active restaurant and root users in', () => {
      expect(getAccountBlockReason(owner)).toBeNull();
      expect(
        getAccountBlockReason({
          ...owner,
          role: { value: Role.ROOT },
          restaurantId: null,
          restaurant: null,
        }),
      ).toBeNull();
    });

    it('blocks deactivated, deleted or role-less users', () => {
      expect(getAccountBlockReason({ ...owner, isActive: false })).toBe(
        AUTH_MESSAGES.ACCOUNT_INACTIVE,
      );
      expect(getAccountBlockReason({ ...owner, deletedAt: NOW })).toBe(
        AUTH_MESSAGES.ACCOUNT_INACTIVE,
      );
      expect(getAccountBlockReason({ ...owner, role: null })).toBe(
        AUTH_MESSAGES.ACCOUNT_INACTIVE,
      );
      expect(getAccountBlockReason(null)).toBe(AUTH_MESSAGES.ACCOUNT_INACTIVE);
    });

    it('blocks owners without an active restaurant', () => {
      const restaurantInactive = AUTH_MESSAGES.RESTAURANT_INACTIVE;
      expect(getAccountBlockReason({ ...owner, restaurantId: null })).toBe(
        restaurantInactive,
      );
      expect(getAccountBlockReason({ ...owner, restaurant: null })).toBe(
        restaurantInactive,
      );
      expect(
        getAccountBlockReason({
          ...owner,
          restaurant: { ...activeRestaurant, config: { isActive: false } },
        }),
      ).toBe(restaurantInactive);
      // A restaurant loaded without its config cannot be proven active.
      expect(
        getAccountBlockReason({ ...owner, restaurant: { deletedAt: null } }),
      ).toBe(restaurantInactive);
      expect(
        getAccountBlockReason({
          ...owner,
          restaurant: { ...activeRestaurant, deletedAt: NOW },
        }),
      ).toBe(restaurantInactive);
    });
  });
});
