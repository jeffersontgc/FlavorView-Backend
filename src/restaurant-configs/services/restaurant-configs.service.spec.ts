import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { RESTAURANT_MESSAGES } from '../../utils/constants.js';
import { MenuTemplate } from '../../utils/enums/menu-template.js';
import { RestaurantConfig } from '../restaurant-configs.entity.js';
import { RestaurantConfigsService } from './restaurant-configs.service.js';

const RESTAURANT_ID = 10;

describe('RestaurantConfigsService', () => {
  let service: RestaurantConfigsService;
  const stored = [
    Object.assign(new RestaurantConfig(), {
      id: 1,
      restaurantId: RESTAURANT_ID,
      menuTemplate: MenuTemplate.CLASICA,
    }),
  ];
  // Same contract as the repository: findOne answers null when there is no row; save answers the saved entity.
  const configRepo = {
    findOne: vi.fn(
      async ({ where }: { where: { restaurantId: number } }) =>
        stored.find((config) => config.restaurantId === where.restaurantId) ??
        null,
    ),
    save: vi.fn(async (config: RestaurantConfig) => config),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    stored[0].menuTemplate = MenuTemplate.CLASICA;
    const moduleRef = await Test.createTestingModule({
      providers: [
        RestaurantConfigsService,
        { provide: getRepositoryToken(RestaurantConfig), useValue: configRepo },
      ],
    }).compile();
    service = moduleRef.get(RestaurantConfigsService);
  });

  describe('findByRestaurantId', () => {
    it('returns the config of the restaurant', async () => {
      await expect(service.findByRestaurantId(RESTAURANT_ID)).resolves.toBe(
        stored[0],
      );
    });

    it('throws NotFound when the restaurant has no config', async () => {
      await expect(service.findByRestaurantId(999)).rejects.toThrow(
        new NotFoundException(RESTAURANT_MESSAGES.NOT_FOUND),
      );
    });
  });

  describe('updateMenuTemplate', () => {
    it('answers the config with the new template and saves it', async () => {
      const config = await service.updateMenuTemplate(
        RESTAURANT_ID,
        MenuTemplate.FEED,
      );

      expect(config.menuTemplate).toBe('feed');
      expect(configRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          restaurantId: RESTAURANT_ID,
          menuTemplate: 'feed',
        }),
      );
    });

    it('throws NotFound, saving nothing, when the restaurant has no config', async () => {
      await expect(
        service.updateMenuTemplate(999, MenuTemplate.FEED),
      ).rejects.toThrow(NotFoundException);
      expect(configRepo.save).not.toHaveBeenCalled();
    });
  });
});
