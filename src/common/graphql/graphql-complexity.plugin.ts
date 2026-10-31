import type { ApolloServerPlugin } from '@apollo/server';
import { GraphQLError } from 'graphql';
import {
  fieldExtensionsEstimator,
  getComplexity,
  simpleEstimator,
} from 'graphql-query-complexity';
import { GRAPHQL_LIMITS } from '../../utils/constants.js';

const COMPLEXITY_ESTIMATORS = [
  fieldExtensionsEstimator(),
  simpleEstimator({ defaultComplexity: 1 }),
];

const buildCostError = (message: string): GraphQLError =>
  new GraphQLError(message, {
    extensions: { code: GRAPHQL_LIMITS.COST_ERROR_CODE },
  });

/**
 * Enforces the complexity budget per operation.
 *
 * Why a plugin and not `createComplexityRule` in `validationRules`: Apollo
 * validates (and caches) a document without its variables, and the
 * complexity of a list often depends on them (`take: $take`).
 * `didResolveOperation` has the real variables and still runs before any
 * resolver.
 */
export const createComplexityPlugin = (
  maxComplexity: number = GRAPHQL_LIMITS.MAX_COMPLEXITY,
): ApolloServerPlugin => ({
  requestDidStart: async () => ({
    didResolveOperation: async ({ schema, document, request, operationName }) => {
      let complexity: number;
      try {
        complexity = getComplexity({
          schema,
          query: document,
          variables: request.variables ?? {},
          operationName: operationName ?? undefined,
          estimators: COMPLEXITY_ESTIMATORS,
        });
      } catch (error) {
        throw buildCostError(
          error instanceof Error ? error.message : 'Invalid operation',
        );
      }
      if (complexity > maxComplexity) {
        throw buildCostError(
          `Query complexity ${complexity} exceeds the maximum of ${maxComplexity}.`,
        );
      }
    },
  }),
});
