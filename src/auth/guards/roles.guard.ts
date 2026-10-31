import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GqlExecutionContext } from '@nestjs/graphql';
import type { AuthRequest } from '../../types/auth.js';
import { AUTH_MESSAGES } from '../../utils/constants.js';
import { type Role, ROLES_KEY } from '../../utils/roles.js';
import { AUTHENTICATED_ONLY_KEY } from '../decorators/authenticated-only.decorator.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';

/**
 * Authorization, closed by default (APP_GUARD, after GqlAuthGuard). Every
 * entry point declares who may call it:
 *
 *   @Public()             no session needed
 *   @Roles(...)           the user's role must be one of these (handler only)
 *   @AuthenticatedOnly()  any signed-in user (handler or class)
 *   nothing               403: an operation nobody reviewed is not reachable
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const request: AuthRequest =
      context.getType<string>() === 'graphql'
        ? GqlExecutionContext.create(context).getContext().req
        : context.switchToHttp().getRequest();
    const user = request?.user;
    const roles = this.reflector.get<Role[] | undefined>(ROLES_KEY, context.getHandler());

    if (roles === undefined) {
      if (!this.reflector.getAllAndOverride<boolean>(AUTHENTICATED_ONLY_KEY, targets)) {
        throw new ForbiddenException(AUTH_MESSAGES.UNDECLARED_HANDLER);
      }
      if (!user) throw new UnauthorizedException(AUTH_MESSAGES.INVALID_SESSION);
      return true;
    }

    if (!user) throw new UnauthorizedException(AUTH_MESSAGES.INVALID_SESSION);
    // `@Roles()` with no role names nobody: closed, not open.
    if (!roles.includes(user.role)) {
      throw new ForbiddenException(AUTH_MESSAGES.ROLE_NOT_ALLOWED);
    }
    return true;
  }
}
