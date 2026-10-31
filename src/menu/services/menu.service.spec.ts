import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { v4 as uuidv4 } from 'uuid';
import { Category } from '../../categories/categories.entity.js';
import { CategoriesService } from '../../categories/services/categories.service.js';
import { Restaurant } from '../../restaurants/restaurants.entity.js';
import { RestaurantService } from '../../restaurants/services/restaurant.service.js';
import { User } from '../../users/users.entity.js';
import { MENU_MESSAGES } from '../../utils/constants.js';
import { Currency, RestaurantStatus } from '../../utils/enums/restaurants.js';
import { MenuService } from './menu.service.js';

const RESTAURANT_ID = 10;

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
  currency: Currency.NIO,
  supportedCurrencies: [Currency.NIO, Currency.USD],
  exchangeRate: 36.6243,
  isActive: true,
  status: RestaurantStatus.ACTIVE,
  owner: Object.assign(new User(), { email: 'ana@example.com', passwordHash: 'secret-hash' }),
});

const category = Object.assign(new Category(), {
  id: 1,
  uuid: uuidv4(),
  restaurantId: RESTAURANT_ID,
  name: 'Entradas',
  slug: 'entradas',
  description: 'Para abrir el apetito',
  sortOrder: 0,
  isActive: true,
});

describe('MenuService', () => {
  let service: MenuService;
  const restaurantService = { findVisibleBySlug: vi.fn() };
  const categoriesService = { findActiveByRestaurant: vi.fn(async () => [category]) };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        MenuService,
        { provide: RestaurantService, useValue: restaurantService },
        { provide: CategoriesService, useValue: categoriesService },
      ],
    }).compile();
    service = moduleRef.get(MenuService);
  });

  it('returns the public menu of a visible restaurant with its active categories', async () => {
    restaurantService.findVisibleBySlug.mockResolvedValueOnce(restaurant);

    const menu = await service.findBySlug('cafe-nandu');

    expect(categoriesService.findActiveByRestaurant).toHaveBeenCalledWith(RESTAURANT_ID);
    expect(menu).toEqual({
      name: 'Café Ñandú',
      slug: 'cafe-nandu',
      logoUrl: 'https://cdn.example.com/logo.png',
      coverImageUrl: null,
      address: 'Del parque 2c al sur',
      city: 'Managua',
      country: 'Nicaragua',
      phone: '+505 8888 0000',
      currency: Currency.NIO,
      supportedCurrencies: [Currency.NIO, Currency.USD],
      exchangeRate: 36.6243,
      categories: [
        { uuid: category.uuid, name: 'Entradas', slug: 'entradas', description: 'Para abrir el apetito' },
      ],
    });
  });

  it('never exposes the owner, internal ids or status flags', async () => {
    restaurantService.findVisibleBySlug.mockResolvedValueOnce(restaurant);

    const menu = await service.findBySlug('cafe-nandu');

    for (const field of ['owner', 'id', 'uuid', 'isActive', 'status', 'createdAt']) {
      expect(menu).not.toHaveProperty(field);
    }
    expect(menu.categories[0]).not.toHaveProperty('restaurantId');
  });

  it('answers NotFound when the restaurant is not visible', async () => {
    restaurantService.findVisibleBySlug.mockResolvedValueOnce(null);

    await expect(service.findBySlug('cerrado')).rejects.toThrow(new NotFoundException(MENU_MESSAGES.NOT_FOUND));
    expect(categoriesService.findActiveByRestaurant).not.toHaveBeenCalled();
  });

  it('does not query the database for something that cannot be a slug', async () => {
    await expect(service.findBySlug("x' OR 1=1 --")).rejects.toThrow(NotFoundException);
    expect(restaurantService.findVisibleBySlug).not.toHaveBeenCalled();
  });
});
