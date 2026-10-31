import { HttpException, HttpStatus } from '@nestjs/common';
import { GraphQLError, GraphQLFormattedError } from 'graphql';
import { GRAPHQL_LIMITS } from '../../utils/constants.js';

/**
 * An error whose message was never meant for a client: ORM/driver errors (SQL,
 * parameters, constraint names), network errors, a TypeError... Intentional
 * errors keep their message: Nest HttpExceptions and GraphQL errors that carry
 * their own `code` (parse, validation, cost limits).
 */
export const isUnexpectedError = (original: unknown): boolean => {
  if (!(original instanceof Error)) return false;
  if (original instanceof HttpException) return false;
  if (original instanceof GraphQLError) return false;
  const code = (original as Error & { extensions?: { code?: unknown } })
    .extensions?.code;
  return typeof code !== 'string' || code === GRAPHQL_LIMITS.INTERNAL_ERROR_CODE;
};

const buildGenericError = (
  base: Pick<GraphQLFormattedError, 'locations' | 'path'> = {},
): GraphQLFormattedError => ({
  message: GRAPHQL_LIMITS.GENERIC_ERROR_MESSAGE,
  ...base,
  extensions: { code: GRAPHQL_LIMITS.INTERNAL_ERROR_CODE },
});

const MIN_SERVER_ERROR_STATUS = 500;

/**
 * Nest's Apollo driver only names 400, 401, 403 and 422 errors: any other
 * HttpException (404, 409...) leaves as INTERNAL_SERVER_ERROR with its real
 * status in `extensions.status`. That status becomes the code (NOT_FOUND,
 * CONFLICT) unless the exception response carries its own `code` string
 * (AR_LIMIT_REACHED...), and a ValidationPipe rejection carries its messages
 * (one per failed rule) instead of a bare "Bad Request Exception".
 */
export const describeHttpException = (
  formattedError: GraphQLFormattedError,
): GraphQLFormattedError => {
  const extensions = formattedError.extensions ?? {};
  const status = extensions.status;
  const isClientError =
    typeof status === 'number' && status < MIN_SERVER_ERROR_STATUS && status in HttpStatus;
  const response = extensions.originalError as { message?: unknown; code?: unknown } | undefined;
  // A domain error carries its own machine-readable code (AR_LIMIT_REACHED...).
  const domainCode = typeof response?.code === 'string' ? response.code : undefined;
  const code =
    domainCode ??
    (isClientError && extensions.code === GRAPHQL_LIMITS.INTERNAL_ERROR_CODE
      ? HttpStatus[status]
      : extensions.code);

  const validationMessages = Array.isArray(response?.message) ? response.message.map(String) : null;

  return {
    message: validationMessages ? validationMessages.join('; ') : formattedError.message,
    ...(formattedError.locations && { locations: formattedError.locations }),
    ...(formattedError.path && { path: formattedError.path }),
    extensions: { ...extensions, code },
  };
};

/**
 * Client-facing shape of one GraphQL error. Outside production it goes out
 * untouched (debug details help locally). In production unexpected errors get
 * a generic message and the stack trace is always dropped.
 */
export const formatGraphQLErrorForClient = (
  formattedError: GraphQLFormattedError,
  error: unknown,
  isProduction: boolean,
): GraphQLFormattedError => {
  if (!isProduction) return formattedError;

  const base = {
    ...(formattedError.locations && { locations: formattedError.locations }),
    ...(formattedError.path && { path: formattedError.path }),
  };
  const originalError =
    error instanceof GraphQLError ? error.originalError : undefined;
  if (isUnexpectedError(originalError)) return buildGenericError(base);

  const { stacktrace: _stacktrace, ...extensions } =
    formattedError.extensions ?? {};
  return { message: formattedError.message, ...base, extensions };
};

// Apollo `formatError`; never throws, the client gets the generic message.
export const createGraphQLErrorFormatter =
  (isProduction: boolean) =>
  (formattedError: GraphQLFormattedError, error: unknown): GraphQLFormattedError => {
    try {
      return formatGraphQLErrorForClient(describeHttpException(formattedError), error, isProduction);
    } catch {
      return buildGenericError();
    }
  };
