import type { Request } from 'express';
import { COLUMN_LENGTH } from '../../utils/constants.js';

const UNKNOWN_CLIENT_IP = 'unknown';

export interface ClientInfo {
  ipAddress: string | null;
  userAgent: string | null;
}

/**
 * Client address as Express resolved it through `trust proxy` (see
 * TRUST_PROXY_HOPS): behind a proxy without it, every request carries the
 * proxy's address.
 */
export const getClientIp = (req: Partial<Pick<Request, 'ip' | 'socket'>> | undefined): string =>
  req?.ip ?? req?.socket?.remoteAddress ?? UNKNOWN_CLIENT_IP;

// Stored with the session for auditing; truncated to the column sizes.
export const getClientInfo = (req: Request): ClientInfo => {
  const ip = getClientIp(req);
  const userAgent = req.headers['user-agent'];
  return {
    ipAddress: ip === UNKNOWN_CLIENT_IP ? null : ip.slice(0, COLUMN_LENGTH.IP_ADDRESS),
    userAgent: userAgent ? userAgent.slice(0, COLUMN_LENGTH.USER_AGENT) : null,
  };
};
