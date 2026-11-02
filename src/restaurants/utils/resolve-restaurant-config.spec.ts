import { RestaurantConfig } from '../../restaurant-configs/restaurant-configs.entity.js';
import type { RestaurantConfigsService } from '../../restaurant-configs/services/restaurant-configs.service.js';
import { Restaurant } from '../restaurants.entity.js';
import { resolveRestaurantConfig } from './resolve-restaurant-config.js';

describe('resolveRestaurantConfig', () => {
  const loadedConfig = Object.assign(new RestaurantConfig(), {
    id: 1,
    restaurantId: 7,
  });
  const findByRestaurantId = vi.fn(
    async (_restaurantId: number) => loadedConfig,
  );
  const configsService = {
    findByRestaurantId,
  } as unknown as RestaurantConfigsService;

  beforeEach(() => vi.clearAllMocks());

  it('uses the config already loaded with the restaurant, without a query', async () => {
    const restaurant = Object.assign(new Restaurant(), {
      id: 7,
      config: loadedConfig,
    });

    await expect(
      resolveRestaurantConfig(restaurant, configsService),
    ).resolves.toBe(loadedConfig);
    expect(findByRestaurantId).not.toHaveBeenCalled();
  });

  it('loads the config of the restaurant when the relation was not loaded', async () => {
    const restaurant = Object.assign(new Restaurant(), { id: 7 });

    await expect(
      resolveRestaurantConfig(restaurant, configsService),
    ).resolves.toBe(loadedConfig);
    expect(findByRestaurantId).toHaveBeenCalledWith(7);
  });
});
