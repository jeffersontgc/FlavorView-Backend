import type { ApolloDriverConfig } from '@nestjs/apollo';
import type { Request, Response } from 'express';
import { join } from 'node:path';
import { GRAPHQL_PATH } from '../../utils/constants.js';
import { createComplexityPlugin } from './graphql-complexity.plugin.js';
import { createDepthLimitRule } from './graphql-depth-limit.rule.js';
import { createGraphQLErrorFormatter } from './graphql-error-masking.js';

export interface GraphQLModuleOptionsInput {
  isProduction: boolean;
  isPlaygroundEnabled: boolean;
}

export interface GraphQLContext {
  req: Request;
  res: Response;
}

/**
 * Apollo options of the GraphQL endpoint (GraphQLModule.forRootAsync).
 *
 * HTTP only: there are no subscriptions. A graphql-ws server would execute
 * queries and mutations too without the validation rules, the cost plugin or
 * the error masking below; adding subscriptions means wiring those first.
 */
export const buildGraphQLModuleOptions = ({
  isProduction,
  isPlaygroundEnabled,
}: GraphQLModuleOptionsInput): ApolloDriverConfig => ({
  path: GRAPHQL_PATH,
  // Code-first: the SDL is generated from the decorators. Outside production
  // it is written to src/schema.graphql (committed, read by the frontend
  // codegen); production keeps it in memory.
  autoSchemaFile: isProduction ? true : join(process.cwd(), 'src/schema.graphql'),
  sortSchema: true,
  graphiql: isPlaygroundEnabled,
  introspection: isPlaygroundEnabled,
  includeStacktraceInErrorResponses: !isProduction,
  // No "Did you mean ...?" suggestions: they leak field names without
  // introspection.
  hideSchemaDetailsFromClientErrors: isProduction,
  context: ({ req, res }: GraphQLContext): GraphQLContext => ({ req, res }),
  // Requests that would not trigger a browser preflight (text/plain, form
  // data, GET) must carry `apollo-require-preflight`.
  csrfPrevention: true,
  cache: 'bounded',
  persistedQueries: false,
  validationRules: [createDepthLimitRule()],
  formatError: createGraphQLErrorFormatter(isProduction),
  plugins: [createComplexityPlugin()],
});
