import type { DISH_VIEW_PLATFORMS } from '../../utils/constants.js';

export type DishViewPlatform = (typeof DISH_VIEW_PLATFORMS)[number];

export type DishViewMetadata = { platform: DishViewPlatform };

// A diner opened a dish of the public menu. Emitted after the request is validated, recorded in the background.
export class DishViewedEvent {
  constructor(
    readonly restaurantId: number,
    readonly dishId: number,
    readonly sessionId: string,
    readonly metadata: DishViewMetadata | null,
    readonly occurredAt: Date,
  ) {}
}
