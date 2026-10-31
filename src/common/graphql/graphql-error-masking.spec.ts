import { ConflictException, NotFoundException } from '@nestjs/common';
import { GraphQLError, GraphQLFormattedError } from 'graphql';
import { createGraphQLErrorFormatter } from './graphql-error-masking.js';

const buildFormatted = (error: GraphQLError): GraphQLFormattedError => ({
  ...error.toJSON(),
  extensions: { code: 'SOME_CODE', stacktrace: ['at somewhere'] },
});

// What Nest's Apollo driver hands to formatError for an HttpException.
const buildNestHttpError = (
  message: string,
  status: number,
  code: string,
  response: Record<string, unknown>,
): GraphQLFormattedError => ({
  message,
  path: ['createRestaurant'],
  extensions: { code, status, originalError: response, stacktrace: ['at somewhere'] },
});

describe('createGraphQLErrorFormatter', () => {
  it('returns the error unchanged outside production', () => {
    const error = new GraphQLError('relation "users" does not exist', {
      originalError: new Error('relation "users" does not exist'),
    });
    const formatted = buildFormatted(error);
    expect(createGraphQLErrorFormatter(false)(formatted, error)).toEqual(formatted);
  });

  it('masks unexpected errors in production', () => {
    const error = new GraphQLError('duplicate key value violates "users_pkey"', {
      path: ['createUser'],
      originalError: new Error('duplicate key value violates "users_pkey"'),
    });
    expect(createGraphQLErrorFormatter(true)(buildFormatted(error), error)).toEqual({
      message: 'Internal server error',
      path: ['createUser'],
      extensions: { code: 'INTERNAL_SERVER_ERROR' },
    });
  });

  it('keeps the message of an HttpException in production without the stack', () => {
    const error = new GraphQLError('User not found', {
      originalError: new NotFoundException('User not found'),
    });
    expect(createGraphQLErrorFormatter(true)(buildFormatted(error), error)).toEqual({
      message: 'User not found',
      extensions: { code: 'SOME_CODE' },
    });
  });

  it('names the code of HttpExceptions Nest leaves as INTERNAL_SERVER_ERROR', () => {
    const exception = new ConflictException('Email already in use');
    const error = new GraphQLError(exception.message, { originalError: exception });
    const formatted = buildNestHttpError(
      'Email already in use',
      409,
      'INTERNAL_SERVER_ERROR',
      exception.getResponse() as Record<string, unknown>,
    );

    const result = createGraphQLErrorFormatter(true)(formatted, error);

    expect(result.message).toBe('Email already in use');
    expect(result.extensions?.code).toBe('CONFLICT');
  });

  it('keeps the machine-readable code of a domain error (AR_LIMIT_REACHED...), in production too', () => {
    const response = { statusCode: 409, code: 'AR_LIMIT_REACHED', message: 'The restaurant reached its limit of 3D dishes' };
    const exception = new ConflictException(response);
    const error = new GraphQLError(exception.message, { originalError: exception });
    const formatted = buildNestHttpError(response.message, 409, 'INTERNAL_SERVER_ERROR', response);

    const result = createGraphQLErrorFormatter(true)(formatted, error);

    expect(result.message).toBe(response.message);
    expect(result.extensions?.code).toBe('AR_LIMIT_REACHED');
    expect(result.extensions?.stacktrace).toBeUndefined();
  });

  it('turns ValidationPipe rejections into their messages', () => {
    const formatted = buildNestHttpError('Bad Request Exception', 400, 'BAD_REQUEST', {
      statusCode: 400,
      message: ['email must be an email', 'password is not strong enough'],
      error: 'Bad Request',
    });

    const result = createGraphQLErrorFormatter(false)(formatted, undefined);

    expect(result.message).toBe('email must be an email; password is not strong enough');
    expect(result.extensions?.code).toBe('BAD_REQUEST');
  });
});
