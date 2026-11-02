import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AnalyticsEventsRepository } from '../../analytics_events/repositories/analytics-events.repository.js';
import { v4 as uuidv4 } from 'uuid';
import { Category } from '../../categories/categories.entity.js';
import { CategoriesService } from '../../categories/services/categories.service.js';
import { DishOptionItem } from '../../dishes/entity/dish_option_items.entity.js';
import { DishOption } from '../../dishes/entity/dish_options.entity.js';
import { Dish } from '../../dishes/entity/dishes.entity.js';
import { DishesService } from '../../dishes/services/dishes.service.js';
import { RestaurantConfig } from '../../restaurant-configs/restaurant-configs.entity.js';
import { Restaurant } from '../../restaurants/restaurants.entity.js';
import { RestaurantService } from '../../restaurants/services/restaurant.service.js';
import { User } from '../../users/users.entity.js';
import {
  FEATURED_DISH_WINDOW_DAYS,
  MENU_ERROR_CODES,
  MENU_MESSAGES,
  MS_PER_DAY,
  PUBLIC_MENU_INDEX,
} from '../../utils/constants.js';
import { MenuTemplate } from '../../utils/enums/menu-template.js';
import { Currency, RestaurantStatus } from '../../utils/enums/restaurants.js';
import { MenuPreviewTokenService } from './menu-preview-token.service.js';
import { MenuService } from './menu.service.js';

const RESTAURANT_ID = 10;
// The restaurant was edited first, then a category, then the dish: the menu's date is the dish's
const CONFIG_UPDATED_AT = new Date('2026-09-30T10:00:00.000Z');
const RESTAURANT_UPDATED_AT = new Date('2026-10-01T10:00:00.000Z');
const CATEGORY_UPDATED_AT = new Date('2026-10-02T10:00:00.000Z');
const DISH_UPDATED_AT = new Date('2026-10-03T10:00:00.000Z');

const config = Object.assign(new RestaurantConfig(), {
  restaurantId: RESTAURANT_ID,
  brandColor: '#B4441F',
  currency: Currency.NIO,
  supportedCurrencies: [Currency.NIO, Currency.USD],
  exchangeRate: 36.6243,
  isActive: true,
  arDishesActive: true,
  arDishesLimit: 20,
  menuTemplate: MenuTemplate.CLASICA,
  updatedAt: CONFIG_UPDATED_AT,
});

// A restaurant with its config replaced by a copy that has the given changes.
const withConfig = (
  changes: Partial<RestaurantConfig>,
  base: Restaurant = restaurant,
): Restaurant =>
  Object.assign(new Restaurant(), base, {
    config: Object.assign(new RestaurantConfig(), base.config, changes),
  });

const restaurant = Object.assign(new Restaurant(), {
  id: RESTAURANT_ID,
  uuid: uuidv4(),
  name: 'Café Ñandú',
  slug: 'cafe-nandu',
  logoUrl: 'https://cdn.example.com/logo.png',
  coverImageUrl: null,
  address: 'Del parque 2c al sur',
  city: 'Managua',
  country: 'Nicaragua',
  phone: '+505 8888 0000',
  status: RestaurantStatus.ACTIVE,
  config,
  updatedAt: RESTAURANT_UPDATED_AT,
  owner: Object.assign(new User(), {
    email: 'ana@example.com',
    passwordHash: 'secret-hash',
  }),
});

const category = Object.assign(new Category(), {
  id: 1,
  uuid: uuidv4(),
  restaurantId: RESTAURANT_ID,
  name: 'Entradas',
  slug: 'entradas',
  description: 'Para abrir el apetito',
  icon: 'salad',
  sortOrder: 0,
  isActive: true,
  updatedAt: CATEGORY_UPDATED_AT,
});

const emptyCategory = Object.assign(new Category(), {
  id: 2,
  uuid: uuidv4(),
  restaurantId: RESTAURANT_ID,
  name: 'Postres',
  slug: 'postres',
  description: null,
  icon: null,
  sortOrder: 1,
  isActive: true,
  updatedAt: RESTAURANT_UPDATED_AT,
});

const item = Object.assign(new DishOptionItem(), {
  id: 5,
  uuid: uuidv4(),
  dishOptionId: 4,
  name: 'Queso',
  additionalPrice: 40,
  sortOrder: 0,
});
const option = Object.assign(new DishOption(), {
  id: 4,
  uuid: uuidv4(),
  dishId: 3,
  name: 'Extras',
  isRequired: false,
  minSelections: 0,
  maxSelections: 2,
  sortOrder: 0,
  items: [item],
});
const dish = Object.assign(new Dish(), {
  id: 3,
  uuid: uuidv4(),
  categoryId: category.id,
  name: 'Nachos',
  slug: 'nachos',
  description: null,
  price: 180,
  imageUrl: null,
  imageUrls: [],
  modelGlbUrl: 'https://cdn.example.com/nachos.glb',
  modelUsdzUrl: 'https://cdn.example.com/nachos.usdz',
  isAvailable: true,
  sortOrder: 0,
  updatedAt: DISH_UPDATED_AT,
  options: [option],
});

describe('MenuService', () => {
  let service: MenuService;
  const restaurantService = {
    findLiveBySlug: vi.fn(),
    findByUuid: vi.fn(),
    findServingMenuRefs: vi.fn(),
  };
  const categoriesService = {
    findActiveByRestaurant: vi.fn(async () => [category, emptyCategory]),
  };
  const dishesService = {
    findForMenu: vi.fn(async () => [dish]),
    findVisibleByUuid: vi.fn(),
  };
  const analyticsEventsRepository = {
    countDishViewsSince: vi.fn(
      async () => [] as { dishId: number; views: number }[],
    ),
  };
  const menuPreviewTokenService = { verify: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        MenuService,
        { provide: RestaurantService, useValue: restaurantService },
        { provide: CategoriesService, useValue: categoriesService },
        { provide: DishesService, useValue: dishesService },
        {
          provide: AnalyticsEventsRepository,
          useValue: analyticsEventsRepository,
        },
        { provide: MenuPreviewTokenService, useValue: menuPreviewTokenService },
      ],
    }).compile();
    service = moduleRef.get(MenuService);
  });

  it('returns the public menu of a visible restaurant with its active categories and dishes', async () => {
    restaurantService.findLiveBySlug.mockResolvedValueOnce(restaurant);

    const menu = await service.findBySlug('cafe-nandu');

    expect(categoriesService.findActiveByRestaurant).toHaveBeenCalledWith(
      RESTAURANT_ID,
    );
    expect(dishesService.findForMenu).toHaveBeenCalledWith([
      category.id,
      emptyCategory.id,
    ]);
    expect(menu).toEqual({
      name: 'Café Ñandú',
      slug: 'cafe-nandu',
      logoUrl: 'https://cdn.example.com/logo.png',
      coverImageUrl: null,
      address: 'Del parque 2c al sur',
      city: 'Managua',
      country: 'Nicaragua',
      phone: '+505 8888 0000',
      brandColor: '#B4441F',
      currency: Currency.NIO,
      supportedCurrencies: [Currency.NIO, Currency.USD],
      exchangeRate: 36.6243,
      menuTemplate: MenuTemplate.CLASICA,
      featuredDishUuid: null,
      categories: [
        {
          uuid: category.uuid,
          name: 'Entradas',
          slug: 'entradas',
          description: 'Para abrir el apetito',
          icon: 'salad',
          dishes: [
            {
              uuid: dish.uuid,
              name: 'Nachos',
              slug: 'nachos',
              description: null,
              price: 180,
              imageUrl: null,
              imageUrls: [],
              modelGlbUrl: 'https://cdn.example.com/nachos.glb',
              modelUsdzUrl: 'https://cdn.example.com/nachos.usdz',
              options: [
                {
                  uuid: option.uuid,
                  name: 'Extras',
                  isRequired: false,
                  minSelections: 0,
                  maxSelections: 2,
                  items: [
                    { uuid: item.uuid, name: 'Queso', additionalPrice: 40 },
                  ],
                },
              ],
            },
          ],
        },
        {
          uuid: emptyCategory.uuid,
          name: 'Postres',
          slug: 'postres',
          description: null,
          icon: null,
          dishes: [],
        },
      ],
      updatedAt: DISH_UPDATED_AT,
    });
  });

  it('dates the menu by the restaurant when it changed after its categories and dishes', async () => {
    const editedLast = new Date('2026-10-04T10:00:00.000Z');
    restaurantService.findLiveBySlug.mockResolvedValueOnce(
      Object.assign(new Restaurant(), restaurant, { updatedAt: editedLast }),
    );

    const menu = await service.findBySlug('cafe-nandu');

    expect(menu.updatedAt).toEqual(editedLast);
  });

  it('exposes a null brandColor when the restaurant has none', async () => {
    restaurantService.findLiveBySlug.mockResolvedValueOnce(
      withConfig({ brandColor: null }),
    );

    const menu = await service.findBySlug('cafe-nandu');

    expect(menu.brandColor).toBeNull();
  });

  it('lists the dish photos with the main one first, then the rest in the owner order', async () => {
    const photos = [
      'https://cdn.example.com/a.jpg',
      'https://cdn.example.com/b.jpg',
      'https://cdn.example.com/c.jpg',
    ];
    restaurantService.findLiveBySlug.mockResolvedValueOnce(restaurant);
    dishesService.findForMenu.mockResolvedValueOnce([
      Object.assign(new Dish(), dish, {
        imageUrl: photos[1],
        imageUrls: photos,
      }),
    ]);

    const menu = await service.findBySlug('cafe-nandu');

    expect(menu.categories[0].dishes[0]).toMatchObject({
      imageUrl: photos[1],
      imageUrls: [photos[1], photos[0], photos[2]],
    });
  });

  it('serves a dish saved before the gallery (only image_url) with that one photo', async () => {
    const legacyPhoto = 'https://cdn.example.com/legacy.jpg';
    restaurantService.findLiveBySlug.mockResolvedValueOnce(restaurant);
    dishesService.findForMenu.mockResolvedValueOnce([
      Object.assign(new Dish(), dish, { imageUrl: legacyPhoto, imageUrls: [] }),
    ]);

    const menu = await service.findBySlug('cafe-nandu');

    expect(menu.categories[0].dishes[0].imageUrls).toEqual([legacyPhoto]);
  });

  it('never exposes the owner, internal ids or status flags', async () => {
    restaurantService.findLiveBySlug.mockResolvedValueOnce(restaurant);

    const menu = await service.findBySlug('cafe-nandu');

    for (const field of [
      'owner',
      'id',
      'uuid',
      'isActive',
      'status',
      'createdAt',
      'config',
      'wifiSsid',
    ]) {
      expect(menu).not.toHaveProperty(field);
    }
    expect(menu.categories[0]).not.toHaveProperty('restaurantId');
    const [publicDish] = menu.categories[0].dishes;
    for (const field of ['id', 'categoryId', 'sortOrder', 'deletedAt']) {
      expect(publicDish).not.toHaveProperty(field);
    }
    expect(publicDish.options[0]).not.toHaveProperty('dishId');
    expect(publicDish.options[0].items[0]).not.toHaveProperty('dishOptionId');
  });

  it.each([
    ['switched off by root', withConfig({ isActive: false })],
    [
      'with its owner deactivated',
      Object.assign(new Restaurant(), restaurant, {
        status: RestaurantStatus.INACTIVE,
      }),
    ],
  ])(
    'answers MENU_UNAVAILABLE, without restaurant data, for a restaurant %s',
    async (_case, unavailable) => {
      restaurantService.findLiveBySlug.mockResolvedValueOnce(unavailable);

      const error = await service
        .findBySlug('cafe-nandu')
        .catch((thrown: unknown) => thrown);

      expect(error).toBeInstanceOf(NotFoundException);
      expect((error as NotFoundException).getResponse()).toEqual({
        statusCode: 404,
        code: MENU_ERROR_CODES.UNAVAILABLE,
        message: MENU_MESSAGES.UNAVAILABLE,
      });
      expect(categoriesService.findActiveByRestaurant).not.toHaveBeenCalled();
    },
  );

  it('answers NotFound when the slug is unknown or the restaurant was deleted', async () => {
    restaurantService.findLiveBySlug.mockResolvedValueOnce(null);

    await expect(service.findBySlug('cerrado')).rejects.toThrow(
      new NotFoundException(MENU_MESSAGES.NOT_FOUND),
    );
    expect(categoriesService.findActiveByRestaurant).not.toHaveBeenCalled();
  });

  it('does not query the database for something that cannot be a slug', async () => {
    await expect(service.findBySlug("x' OR 1=1 --")).rejects.toThrow(
      NotFoundException,
    );
    expect(restaurantService.findLiveBySlug).not.toHaveBeenCalled();
  });

  it('dates the menu by the config when it changed last', async () => {
    const editedLast = new Date('2026-10-05T10:00:00.000Z');
    restaurantService.findLiveBySlug.mockResolvedValueOnce(
      withConfig({ updatedAt: editedLast }),
    );

    const menu = await service.findBySlug('cafe-nandu');

    expect(menu.updatedAt).toEqual(editedLast);
  });

  it('hides the 3D models while AR is switched off for the restaurant', async () => {
    restaurantService.findLiveBySlug.mockResolvedValueOnce(
      withConfig({ arDishesActive: false }),
    );

    const menu = await service.findBySlug('cafe-nandu');

    expect(menu.categories[0].dishes[0]).toMatchObject({
      modelGlbUrl: null,
      modelUsdzUrl: null,
    });
  });

  describe('template and featured dish', () => {
    const otherDish = Object.assign(new Dish(), dish, {
      id: 9,
      uuid: uuidv4(),
      name: 'Tacos',
    });

    it('computes the featured dish for the impacto template from the views of the last days', async () => {
      restaurantService.findLiveBySlug.mockResolvedValueOnce(
        withConfig({ menuTemplate: MenuTemplate.IMPACTO }),
      );
      dishesService.findForMenu.mockResolvedValueOnce([dish, otherDish]);
      analyticsEventsRepository.countDishViewsSince.mockResolvedValueOnce([
        { dishId: otherDish.id, views: 7 },
      ]);
      const before = Date.now();

      const menu = await service.findBySlug('cafe-nandu');

      expect(menu).toMatchObject({
        menuTemplate: MenuTemplate.IMPACTO,
        featuredDishUuid: otherDish.uuid,
      });
      const [restaurantId, since] = analyticsEventsRepository
        .countDishViewsSince.mock.calls[0] as unknown as [number, Date];
      expect(restaurantId).toBe(RESTAURANT_ID);
      const expectedSince = before - FEATURED_DISH_WINDOW_DAYS * MS_PER_DAY;
      expect(Math.abs(since.getTime() - expectedSince)).toBeLessThan(5_000);
    });

    it('has no featured dish for the other templates, and does not query the views', async () => {
      restaurantService.findLiveBySlug.mockResolvedValueOnce(restaurant);

      const menu = await service.findBySlug('cafe-nandu');

      expect(menu).toMatchObject({
        menuTemplate: MenuTemplate.CLASICA,
        featuredDishUuid: null,
      });
      expect(
        analyticsEventsRepository.countDishViewsSince,
      ).not.toHaveBeenCalled();
    });

    it('has no featured dish for impacto when no dish is visible, and does not query the views', async () => {
      restaurantService.findLiveBySlug.mockResolvedValueOnce(
        withConfig({ menuTemplate: MenuTemplate.IMPACTO }),
      );
      dishesService.findForMenu.mockResolvedValueOnce([]);

      const menu = await service.findBySlug('cafe-nandu');

      expect(menu.featuredDishUuid).toBeNull();
      expect(
        analyticsEventsRepository.countDishViewsSince,
      ).not.toHaveBeenCalled();
    });
  });

  describe('findPreview', () => {
    it('refuses a token of another audience, without reading the restaurant', async () => {
      menuPreviewTokenService.verify.mockImplementationOnce(() => {
        throw new UnauthorizedException(MENU_MESSAGES.INVALID_PREVIEW_TOKEN);
      });

      await expect(
        service.findPreview('session-token', MenuTemplate.FEED),
      ).rejects.toThrow(
        new UnauthorizedException(MENU_MESSAGES.INVALID_PREVIEW_TOKEN),
      );
      expect(restaurantService.findByUuid).not.toHaveBeenCalled();
    });

    it('returns the menu of an inactive restaurant, rendered with the requested template', async () => {
      menuPreviewTokenService.verify.mockReturnValueOnce(restaurant.uuid);
      restaurantService.findByUuid.mockResolvedValueOnce(
        withConfig(
          { isActive: false },
          Object.assign(new Restaurant(), restaurant, {
            status: RestaurantStatus.INACTIVE,
          }),
        ),
      );

      const menu = await service.findPreview(
        'preview-token',
        MenuTemplate.FEED,
      );

      expect(restaurantService.findByUuid).toHaveBeenCalledWith(
        restaurant.uuid,
      );
      expect(menu).toMatchObject({
        slug: 'cafe-nandu',
        menuTemplate: MenuTemplate.FEED,
        featuredDishUuid: null,
      });
    });

    it('features a dish when previewing impacto', async () => {
      menuPreviewTokenService.verify.mockReturnValueOnce(restaurant.uuid);
      restaurantService.findByUuid.mockResolvedValueOnce(restaurant);

      const menu = await service.findPreview(
        'preview-token',
        MenuTemplate.IMPACTO,
      );

      expect(menu.featuredDishUuid).toBe(dish.uuid);
    });
  });

  describe('findVisibleDish', () => {
    it('answers the dish ids when the menu is served and shows the dish', async () => {
      restaurantService.findLiveBySlug.mockResolvedValueOnce(restaurant);
      dishesService.findVisibleByUuid.mockResolvedValueOnce(dish);

      await expect(
        service.findVisibleDish('cafe-nandu', dish.uuid),
      ).resolves.toEqual({
        restaurantId: RESTAURANT_ID,
        dishId: dish.id,
      });
      expect(dishesService.findVisibleByUuid).toHaveBeenCalledWith(
        RESTAURANT_ID,
        dish.uuid,
      );
    });

    it('answers null for a dish of another restaurant or a hidden one', async () => {
      restaurantService.findLiveBySlug.mockResolvedValueOnce(restaurant);
      dishesService.findVisibleByUuid.mockResolvedValueOnce(null);

      await expect(
        service.findVisibleDish('cafe-nandu', uuidv4()),
      ).resolves.toBeNull();
    });

    it.each([
      ['unknown slug', null],
      [
        'restaurant switched off',
        Object.assign(new Restaurant(), restaurant, {
          status: RestaurantStatus.INACTIVE,
        }),
      ],
    ])(
      'answers null without looking for the dish: %s',
      async (_case, found) => {
        restaurantService.findLiveBySlug.mockResolvedValueOnce(found);

        await expect(
          service.findVisibleDish('cafe-nandu', dish.uuid),
        ).resolves.toBeNull();
        expect(dishesService.findVisibleByUuid).not.toHaveBeenCalled();
      },
    );
  });
});

describe('MenuService menu index', () => {
  let service: MenuService;
  const refs = [
    {
      slug: 'cafe-nandu',
      updatedAt: DISH_UPDATED_AT,
      coverImageUrl: 'https://cdn.example.com/cover.jpg',
    },
    {
      slug: 'la-casona',
      updatedAt: RESTAURANT_UPDATED_AT,
      coverImageUrl: null,
    },
  ];
  const restaurantService = {
    findLiveBySlug: vi.fn(),
    findServingMenuRefs: vi.fn(),
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        MenuService,
        { provide: RestaurantService, useValue: restaurantService },
        {
          provide: CategoriesService,
          useValue: { findActiveByRestaurant: vi.fn() },
        },
        { provide: DishesService, useValue: { findForMenu: vi.fn() } },
        {
          provide: AnalyticsEventsRepository,
          useValue: { countDishViewsSince: vi.fn() },
        },
        { provide: MenuPreviewTokenService, useValue: { verify: vi.fn() } },
      ],
    }).compile();
    service = moduleRef.get(MenuService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists the served menus, capped, with their date and cover', async () => {
    restaurantService.findServingMenuRefs.mockResolvedValueOnce(refs);

    await expect(service.listMenuRefs()).resolves.toEqual(refs);
    expect(restaurantService.findServingMenuRefs).toHaveBeenCalledWith(
      PUBLIC_MENU_INDEX.MAX_REFS,
    );
  });

  it('answers every caller from one query until the cache expires', async () => {
    restaurantService.findServingMenuRefs.mockResolvedValue(refs);

    await Promise.all([service.listMenuRefs(), service.listMenuRefs()]);
    vi.advanceTimersByTime(PUBLIC_MENU_INDEX.CACHE_TTL_MS - 1);
    await service.listMenuRefs();
    expect(restaurantService.findServingMenuRefs).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    await service.listMenuRefs();
    expect(restaurantService.findServingMenuRefs).toHaveBeenCalledTimes(2);
  });

  it('does not keep a failed query: the error reaches the caller and the next call asks again', async () => {
    restaurantService.findServingMenuRefs
      .mockRejectedValueOnce(new Error('connection lost'))
      .mockResolvedValueOnce(refs);

    await expect(service.listMenuRefs()).rejects.toThrow('connection lost');
    await expect(service.listMenuRefs()).resolves.toEqual(refs);
  });
});
