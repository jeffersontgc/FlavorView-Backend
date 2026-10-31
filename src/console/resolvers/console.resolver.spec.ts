import { Reflector } from '@nestjs/core';
import { Role, ROLES_KEY } from '../../utils/roles.js';
import { ConsoleResolver } from './console.resolver.js';

describe('ConsoleResolver', () => {
  const handlers: (keyof ConsoleResolver)[] = ['restaurantSummary', 'dashboardStats'];

  it.each(handlers)('%s is for root only', (handler) => {
    const roles = new Reflector().get<Role[]>(ROLES_KEY, ConsoleResolver.prototype[handler]);
    expect(roles).toEqual([Role.ROOT]);
  });
});
