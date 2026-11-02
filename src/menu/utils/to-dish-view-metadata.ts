import type { DishViewMetadata } from '../../analytics_events/events/dish-viewed.event.js';
import { DISH_VIEW_PLATFORMS } from '../../utils/constants.js';

// No (or unknown) platform means no metadata; the input validation already limits it to the known ones.
export const toDishViewMetadata = (
  platform: string | undefined,
): DishViewMetadata | null => {
  const known = DISH_VIEW_PLATFORMS.find((candidate) => candidate === platform);
  return known ? { platform: known } : null;
};
