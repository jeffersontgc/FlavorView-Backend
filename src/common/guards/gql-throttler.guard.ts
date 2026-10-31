import { type ExecutionContext, Injectable } from '@nestjs/common';
import { type GqlContextType, GqlExecutionContext } from '@nestjs/graphql';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { GraphQLContext } from '../graphql/graphql-module-options.js';
import { getClientIp } from '../http/client-info.js';

/**
 * Base of the app's rate limiters: reads the request from the GraphQL
 * context as well as from plain HTTP, and counts per client IP (the one our
 * own servers forward, see client-info.ts) unless a subclass says otherwise.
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

  protected getTracker(req: Record<string, any>): Promise<string> {
    return Promise.resolve(getClientIp(req));
  }
}
