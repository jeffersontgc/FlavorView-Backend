import { NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../types/auth.js';
import { RESTAURANT_MESSAGES } from '../../utils/constants.js';

/**
 * The restaurant an owner session works on. Owner operations take it from
 * here, never from the request, so another restaurant cannot be targeted. An
 * owner session always has one (AuthService refuses owners without it).
 */
export const getOwnRestaurantId = (user: AuthUser): number => {
  if (user.restaurantId === null) throw new NotFoundException(RESTAURANT_MESSAGES.NOT_FOUND);
  return user.restaurantId;
};

export const getOwnRestaurantUuid = (user: AuthUser): string => {
  if (!user.restaurantUuid) throw new NotFoundException(RESTAURANT_MESSAGES.NOT_FOUND);
  return user.restaurantUuid;
};
