import { type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GqlExecutionContext } from '@nestjs/graphql';
import { AuthGuard } from '@nestjs/passport';
import { isObservable, lastValueFrom, type Observable } from 'rxjs';
import type { AuthRequest } from '../../types/auth.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';

type GuardResult = boolean | Promise<boolean> | Observable<boolean>;

const toPromise = (result: GuardResult): Promise<boolean> =>
  isObservable(result) ? lastValueFrom(result) : Promise.resolve(result);

/**
 * Authentication in progress per HTTP request: Apollo runs every root field
 * of an operation against the same `req` concurrently, so they would all
 * validate the same token (one session query each) at once.
 */
const authenticationsInFlight = new WeakMap<object, Promise<boolean>>();

/**
 * Global (APP_GUARD) JWT authentication: every operation needs a valid session
 * unless it is marked @Public().
 */
@Injectable()
export class GqlAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext): GuardResult {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    if (context.getType<string>() === 'graphql') {
      return this.authenticateGraphQLRequest(context);
    }
    return super.canActivate(context);
  }

  getRequest(context: ExecutionContext): AuthRequest {
    if (context.getType<string>() === 'graphql') {
      return GqlExecutionContext.create(context).getContext().req;
    }
    return context.switchToHttp().getRequest();
  }

  // One token validation per HTTP request; a failure is never reused.
  private async authenticateGraphQLRequest(context: ExecutionContext): Promise<boolean> {
    const request = this.getRequest(context);
    if (request.user) return true;

    const inFlight = authenticationsInFlight.get(request);
    if (inFlight) {
      try {
        if (await inFlight) return true;
      } catch {
        // Falls through: this field authenticates on its own.
      }
      return toPromise(super.canActivate(context));
    }

    const attempt = toPromise(super.canActivate(context));
    authenticationsInFlight.set(request, attempt);
    try {
      return await attempt;
    } finally {
      authenticationsInFlight.delete(request);
    }
  }
}
