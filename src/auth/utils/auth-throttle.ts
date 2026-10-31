import { createHash } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import { type GqlContextType, GqlExecutionContext } from '@nestjs/graphql';
import type { ThrottlerGetTrackerFunction } from '@nestjs/throttler';
import { getClientIp } from '../../common/http/client-info.js';
import { AUTH_COOKIES } from '../../utils/constants.js';

// Lower-cased, trimmed: `Owner@Mail.com` and `owner@mail.com` share a counter.
const normalizeEmail = (email: unknown): string =>
  typeof email === 'string' ? email.trim().toLowerCase() : '';

// Tokens are hashed so no credential ends up as a throttler key.
const digest = (value: unknown): string =>
  createHash('sha256')
    .update(typeof value === 'string' ? value : '')
    .digest('hex');

// The resolver's `@Args('args')` input, or nothing outside GraphQL.
const getAuthArgs = (context: ExecutionContext): Record<string, unknown> => {
  if (context.getType<GqlContextType>() !== 'graphql') return {};
  return GqlExecutionContext.create(context).getArgs<{ args?: Record<string, unknown> }>().args ?? {};
};

// One source guessing one account.
export const trackByIpAndEmail: ThrottlerGetTrackerFunction = (req, context) =>
  `${getClientIp(req)}|${normalizeEmail(getAuthArgs(context).email)}`;

// One source replaying one refresh token.
export const trackByIpAndRefreshCookie: ThrottlerGetTrackerFunction = (req) =>
  `${getClientIp(req)}|${digest(req?.cookies?.[AUTH_COOKIES.REFRESH_TOKEN])}`;
