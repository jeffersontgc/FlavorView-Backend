import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../auth/decorators/public.decorator.js';
import { PUBLIC_MENU_INDEX, THROTTLE_LIMITS } from '../../utils/constants.js';
import { MenuResolver } from './menu.resolver.js';

// @nestjs/throttler keeps each throttler's override under these keys (not exported by the package).
const THROTTLER_LIMIT_KEY = `THROTTLER:LIMIT${THROTTLE_LIMITS.GLOBAL.name}`;
const THROTTLER_TTL_KEY = `THROTTLER:TTL${THROTTLE_LIMITS.GLOBAL.name}`;

describe('MenuResolver', () => {
  const reflector = new Reflector();

  it('serves the menu without a session', () => {
    const handler: keyof MenuResolver = 'publicMenu';
    const isPublic = reflector.get<boolean>(IS_PUBLIC_KEY, MenuResolver.prototype[handler]);
    expect(isPublic).toBe(true);
  });

  it('serves the menu index without a session, under its own tighter rate limit', () => {
    const handlerName: keyof MenuResolver = 'publicMenuSlugs';
    const handler = MenuResolver.prototype[handlerName];

    expect(reflector.get<boolean>(IS_PUBLIC_KEY, handler)).toBe(true);
    expect(reflector.get<number>(THROTTLER_LIMIT_KEY, handler)).toBe(PUBLIC_MENU_INDEX.THROTTLE.limit);
    expect(reflector.get<number>(THROTTLER_TTL_KEY, handler)).toBe(PUBLIC_MENU_INDEX.THROTTLE.ttl);
    expect(PUBLIC_MENU_INDEX.THROTTLE.limit).toBeLessThan(THROTTLE_LIMITS.GLOBAL.limit);
  });
});
