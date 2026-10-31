import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../auth/decorators/public.decorator.js';
import { MenuResolver } from './menu.resolver.js';

describe('MenuResolver', () => {
  it('serves the menu without a session', () => {
    const handler: keyof MenuResolver = 'publicMenu';
    const isPublic = new Reflector().get<boolean>(IS_PUBLIC_KEY, MenuResolver.prototype[handler]);
    expect(isPublic).toBe(true);
  });
});
