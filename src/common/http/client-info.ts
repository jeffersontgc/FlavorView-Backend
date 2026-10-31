import { isIP } from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import { COLUMN_LENGTH, INTERNAL_CALL_HEADERS } from '../../utils/constants.js';
import { secretsMatch } from '../../utils/secrets.js';

const UNKNOWN_CLIENT_IP = 'unknown';

export interface ClientInfo {
  ipAddress: string | null;
  userAgent: string | null;
}

// End users' addresses forwarded by our own servers (admin and console BFFs), per request.
const forwardedClientIps = new WeakMap<object, string>();

const readHeader = (req: Request, name: string): string =>
  [req.headers[name]].flat()[0] ?? '';

// The first address of X-Forwarded-For, when it is a valid IP.
const readForwardedIp = (req: Request): string | undefined => {
  const first = readHeader(req, INTERNAL_CALL_HEADERS.FORWARDED_FOR).split(',')[0]?.trim() ?? '';
  return isIP(first) ? first : undefined;
};

/**
 * Express middleware: a call from our own servers (they send the shared
 * secret in X-FV-Internal) carries the end user's IP in X-Forwarded-For, and
 * that IP is the client from then on. Without the secret (or when none is
 * configured) the header is ignored, so nobody else can pick an address.
 */
export const createClientIpResolver =
  (internalSecret: string | undefined) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const isInternalCall =
      internalSecret !== undefined && secretsMatch(readHeader(req, INTERNAL_CALL_HEADERS.SECRET), internalSecret);
    const forwardedIp = isInternalCall ? readForwardedIp(req) : undefined;
    if (forwardedIp) forwardedClientIps.set(req, forwardedIp);
    next();
  };

/**
 * Client address: the one our own servers forwarded, else the one Express
 * resolved through `trust proxy` (see TRUST_PROXY_HOPS), else the socket.
 */
export const getClientIp = (req: Partial<Pick<Request, 'ip' | 'socket'>> | undefined): string =>
  (req && forwardedClientIps.get(req)) ?? req?.ip ?? req?.socket?.remoteAddress ?? UNKNOWN_CLIENT_IP;

// Stored with the session for auditing; truncated to the column sizes.
export const getClientInfo = (req: Request): ClientInfo => {
  const ip = getClientIp(req);
  const userAgent = req.headers['user-agent'];
  return {
    ipAddress: ip === UNKNOWN_CLIENT_IP ? null : ip.slice(0, COLUMN_LENGTH.IP_ADDRESS),
    userAgent: userAgent ? userAgent.slice(0, COLUMN_LENGTH.USER_AGENT) : null,
  };
};
