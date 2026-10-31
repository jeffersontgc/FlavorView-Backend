import { NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { v4 as uuidv4 } from 'uuid';
import type { AuthUser } from '../../types/auth.js';
import { PAGINATION } from '../../utils/constants.js';
import { Role, ROLES_KEY } from '../../utils/roles.js';
import { PaginationInput } from '../../common/dto/pagination.input.js';
import { CategoriesFilterInput } from '../dto/categories-filter.input.js';
import { CategoriesService } from '../services/categories.service.js';
import { CategoriesResolver } from './categories.resolve.js';

const OWN_RESTAURANT_ID = 10;

const owner: AuthUser = {
  id: 2,
  uuid: uuidv4(),
  email: 'owner@example.com',
  role: Role.OWNER,
  restaurantId: OWN_RESTAURANT_ID,
  restaurantUuid: uuidv4(),
  sessionId: 1,
  sessionUuid: uuidv4(),
};

describe('CategoriesResolver', () => {
  let resolver: CategoriesResolver;
  const categoriesService = {
    findPage: vi.fn(async () => ({ items: [], pageInfo: {} })),
    findOverviewPage: vi.fn(async () => ({ items: [], pageInfo: {} })),
    create: vi.fn(async () => ({ status: 'ok', uuid: uuidv4() })),
    update: vi.fn(async () => ({ status: 'ok' })),
    remove: vi.fn(async () => ({ status: 'ok' })),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [CategoriesResolver, { provide: CategoriesService, useValue: categoriesService }],
    }).compile();
    resolver = moduleRef.get(CategoriesResolver);
  });

  it('is only for owners', () => {
    const reflector = new Reflector();
    const rolesOf = (handler: keyof CategoriesResolver) =>
      reflector.get<Role[]>(ROLES_KEY, CategoriesResolver.prototype[handler]);

    expect(rolesOf('categories')).toEqual([Role.ROOT]);
    expect(rolesOf('myCategories')).toEqual([Role.OWNER]);
    expect(rolesOf('createCategory')).toEqual([Role.OWNER]);
    expect(rolesOf('updateCategory')).toEqual([Role.OWNER]);
    expect(rolesOf('removeCategory')).toEqual([Role.OWNER]);
  });

  it('works on the restaurant of the session', async () => {
    const categoryUuid = uuidv4();
    const args = { name: 'Entradas' };

    await resolver.createCategory(owner, args);
    await resolver.updateCategory(owner, categoryUuid, args);
    await resolver.removeCategory(owner, categoryUuid);

    expect(categoriesService.create).toHaveBeenCalledWith(OWN_RESTAURANT_ID, args);
    expect(categoriesService.update).toHaveBeenCalledWith(OWN_RESTAURANT_ID, categoryUuid, args);
    expect(categoriesService.remove).toHaveBeenCalledWith(OWN_RESTAURANT_ID, categoryUuid);
  });

  it('lists with the default page when no pagination is sent', async () => {
    await resolver.myCategories(owner);

    expect(categoriesService.findPage).toHaveBeenCalledWith(OWN_RESTAURANT_ID, {
      page: PAGINATION.DEFAULT_PAGE,
      take: PAGINATION.DEFAULT_TAKE,
    });
  });

  it('lists overviews with the default filter and page when args are omitted', async () => {
    await resolver.categories();

    expect(categoriesService.findOverviewPage).toHaveBeenCalledWith(new CategoriesFilterInput(), new PaginationInput());
  });

  it('passes the given filter and pagination to the overview listing', async () => {
    const filter = Object.assign(new CategoriesFilterInput(), { restaurantUuid: uuidv4() });
    const pagination = Object.assign(new PaginationInput(), { page: 2, take: 5 });

    await resolver.categories(filter, pagination);

    expect(categoriesService.findOverviewPage).toHaveBeenCalledWith(filter, pagination);
  });

  it('answers NotFound to a session without restaurant', () => {
    expect(() => resolver.createCategory({ ...owner, restaurantId: null }, { name: 'X' })).toThrow(
      NotFoundException,
    );
    expect(categoriesService.create).not.toHaveBeenCalled();
  });
});
