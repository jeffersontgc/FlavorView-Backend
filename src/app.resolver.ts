import { Query, Resolver } from '@nestjs/graphql';
import { Public } from './auth/decorators/public.decorator.js';

@Resolver()
export class AppResolver {
  // Smoke check of the GraphQL endpoint; the schema needs at least one Query.
  @Public()
  @Query(() => String)
  ping(): string {
    return 'pong';
  }
}
