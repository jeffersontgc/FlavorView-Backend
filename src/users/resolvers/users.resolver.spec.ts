import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PaginationInput } from '../../common/dto/pagination.input.js';
import { Role, ROLES_KEY } from '../../utils/roles.js';
import { OwnersFilterInput } from '../dto/owners-filter.input.js';
import { UsersService } from '../services/users.service.js';
import { UsersResolver } from './users.resolver.js';

describe('UsersResolver', () => {
  let resolver: UsersResolver;
  const usersService = {
    findOwnersPage: vi.fn(async () => ({ items: [], pageInfo: {} })),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [UsersResolver, { provide: UsersService, useValue: usersService }],
    }).compile();
    resolver = moduleRef.get(UsersResolver);
  });

  it('only root may list owners', () => {
    const rolesOf = (handler: keyof UsersResolver) =>
      new Reflector().get<Role[]>(ROLES_KEY, UsersResolver.prototype[handler]);

    expect(rolesOf('owners')).toEqual([Role.ROOT]);
  });

  it('lists owners with the default filter and page when args are omitted', async () => {
    await resolver.owners();

    expect(usersService.findOwnersPage).toHaveBeenCalledWith(new OwnersFilterInput(), new PaginationInput());
  });

  it('passes the given filter and pagination to the listing', async () => {
    const filter = Object.assign(new OwnersFilterInput(), { search: 'ana', isActive: false });
    const pagination = Object.assign(new PaginationInput(), { page: 2, take: 5 });

    await resolver.owners(filter, pagination);

    expect(usersService.findOwnersPage).toHaveBeenCalledWith(filter, pagination);
  });
});
