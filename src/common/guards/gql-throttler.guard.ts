import { type ExecutionContext, Injectable } from '@nestjs/common';
import { type GqlContextType, GqlExecutionContext } from '@nestjs/graphql';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { GraphQLContext } from '../graphql/graphql-module-options.js';

/**
 * Global rate limit per client IP (THROTTLE_LIMITS.GLOBAL), registered as the
 * first APP_GUARD so floods are refused before any authentication work. It
 * reads the request from the GraphQL context as well as from plain HTTP.
 */
@Injectable()
export class GqlThrottlerGuard extends ThrottlerGuard {
  protected getRequestResponse(context: ExecutionContext): {
    req: Record<string, any>;
    res: Record<string, any>;
  } {
    if (context.getType<GqlContextType>() === 'graphql') {
      const { req, res } = GqlExecutionContext.create(context).getContext<GraphQLContext>();
      return { req, res };
    }
    return super.getRequestResponse(context);
  }
}
