import { type ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { AuthUser } from '../../types/auth.js';
import { AUTH_MESSAGES } from '../../utils/constants.js';
import { Role } from '../../utils/roles.js';
import { AuthenticatedOnly } from '../decorators/authenticated-only.decorator.js';
import { Public } from '../decorators/public.decorator.js';
import { Roles } from '../decorators/roles.decorator.js';
import { RolesGuard } from './roles.guard.js';

class SampleResolver {
  @Public()
  publicHandler() {}

  @Roles(Role.ROOT)
  rootHandler() {}

  @Roles()
  nobodyHandler() {}

  @AuthenticatedOnly()
  anyUserHandler() {}

  undeclaredHandler() {}
}

const buildUser = (role: Role): AuthUser => ({
  id: 1,
  uuid: 'user-uuid',
  email: 'user@example.com',
  role,
  restaurantId: role === Role.OWNER ? 10 : null,
  restaurantUuid: role === Role.OWNER ? 'restaurant-uuid' : null,
  sessionId: 1,
  sessionUuid: 'session-uuid',
});

// An HTTP execution context of SampleResolver[handler] for `user`.
const buildContext = (handler: keyof SampleResolver, user?: AuthUser): ExecutionContext =>
  ({
    getType: () => 'http',
    getHandler: () => SampleResolver.prototype[handler],
    getClass: () => SampleResolver,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as unknown as ExecutionContext;

describe('RolesGuard', () => {
  let guard: RolesGuard;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ providers: [RolesGuard, Reflector] }).compile();
    guard = moduleRef.get(RolesGuard);
  });

  it('lets @Public() handlers through without a user', () => {
    expect(guard.canActivate(buildContext('publicHandler'))).toBe(true);
  });

  it('closes handlers that declare nothing', () => {
    expect(() => guard.canActivate(buildContext('undeclaredHandler', buildUser(Role.ROOT)))).toThrow(
      new ForbiddenException(AUTH_MESSAGES.UNDECLARED_HANDLER),
    );
  });

  it('requires a session on @AuthenticatedOnly() handlers', () => {
    expect(() => guard.canActivate(buildContext('anyUserHandler'))).toThrow(UnauthorizedException);
    expect(guard.canActivate(buildContext('anyUserHandler', buildUser(Role.OWNER)))).toBe(true);
  });

  it('checks the role on @Roles() handlers', () => {
    expect(guard.canActivate(buildContext('rootHandler', buildUser(Role.ROOT)))).toBe(true);
    expect(() => guard.canActivate(buildContext('rootHandler', buildUser(Role.OWNER)))).toThrow(
      new ForbiddenException(AUTH_MESSAGES.ROLE_NOT_ALLOWED),
    );
  });

  it('treats an empty @Roles() as closed', () => {
    expect(() => guard.canActivate(buildContext('nobodyHandler', buildUser(Role.ROOT)))).toThrow(
      ForbiddenException,
    );
  });
});
