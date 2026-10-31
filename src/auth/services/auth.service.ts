import {
  ForbiddenException,
  Inject,
  Injectable,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import { v4 as uuidv4 } from 'uuid';
import { jwtConfig } from '../../config/jwt.config.js';
import type {
  AccessTokenPayload,
  AuthUser,
  IssuedSession,
  RefreshTokenPayload,
} from '../../types/auth.js';
import { UsersService } from '../../users/services/users.service.js';
import type { User } from '../../users/users.entity.js';
import type { ClientInfo } from '../../common/http/client-info.js';
import {
  AUTH_MESSAGES,
  AUTH_TOKENS,
  PASSWORD_HASH_ROUNDS,
} from '../../utils/constants.js';
import { addMilliseconds } from '../../utils/date.js';
import type { Role } from '../../utils/roles.js';
import type { SignInInput } from '../dto/sign-in.input.js';
import type { UserSession } from '../user_sessions.entity.js';
import {
  getAccountBlockReason,
  hashRefreshToken,
  isIssuedBeforePasswordChange,
  isSameTokenHash,
  isSessionUsable,
} from '../utils/session-revocation.js';
import { UserSessionsService } from './user-sessions.service.js';

export interface AuthSession extends IssuedSession {
  user: User;
}

const MS_PER_SECOND = 1_000;

const TOKEN_OPTIONS = {
  algorithm: AUTH_TOKENS.ALGORITHM,
  issuer: AUTH_TOKENS.ISSUER,
  audience: AUTH_TOKENS.AUDIENCE,
} as const;

const VERIFY_OPTIONS = {
  algorithms: [AUTH_TOKENS.ALGORITHM],
  issuer: AUTH_TOKENS.ISSUER,
  audience: AUTH_TOKENS.AUDIENCE,
};

const invalidSession = () => new UnauthorizedException(AUTH_MESSAGES.INVALID_SESSION);

@Injectable()
export class AuthService implements OnModuleInit {
  // Compared against when the email has no account, so an unknown address
  // costs the same bcrypt work as a wrong password (no account enumeration).
  private unknownAccountPasswordHash = '';

  constructor(
    private readonly jwtService: JwtService,
    @Inject(jwtConfig.KEY)
    private readonly jwt: ConfigType<typeof jwtConfig>,
    private readonly usersService: UsersService,
    private readonly userSessionsService: UserSessionsService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.unknownAccountPasswordHash = await bcrypt.hash(uuidv4(), PASSWORD_HASH_ROUNDS);
  }

  /**
   * Password sign-in. The account state is only revealed once the password
   * matched, so its messages cannot be used to probe which emails exist.
   */
  async signIn(input: SignInInput, client: ClientInfo): Promise<AuthSession> {
    const user = await this.usersService.findForSignIn(input.email);
    if (!user) {
      await bcrypt.compare(input.password, this.unknownAccountPasswordHash);
      throw new UnauthorizedException(AUTH_MESSAGES.INVALID_CREDENTIALS);
    }
    if (!(await bcrypt.compare(input.password, user.passwordHash))) {
      throw new UnauthorizedException(AUTH_MESSAGES.INVALID_CREDENTIALS);
    }
    const blockReason = getAccountBlockReason(user);
    if (blockReason) throw new ForbiddenException(blockReason);

    const now = new Date();
    const issued = await this.startSession(user, client, now);
    await this.usersService.updateLastLogin(user.id, now);
    user.lastLoginAt = now;
    return { ...issued, user };
  }

  /**
   * Exchanges a refresh token for a new pair and rotates it: the presented
   * token stops working. A token that was already rotated means a copy is
   * in use, so the whole session is revoked.
   */
  async refresh(refreshToken: string | undefined): Promise<AuthSession> {
    const payload = this.verifyRefreshToken(refreshToken);
    const session = await this.userSessionsService.findWithUser(payload.sid);
    const user = session?.user;
    const now = new Date();
    if (!session || !user || user.uuid !== payload.sub || !isSessionUsable(session, now)) {
      throw invalidSession();
    }

    const presentedHash = hashRefreshToken(refreshToken as string);
    if (!isSameTokenHash(presentedHash, session.refreshTokenHash)) {
      if (now.getTime() - session.updatedAt.getTime() > AUTH_TOKENS.REUSE_GRACE_MS) {
        await this.userSessionsService.revoke(session.id, now);
      }
      throw invalidSession();
    }
    if (
      getAccountBlockReason(user) ||
      isIssuedBeforePasswordChange(payload.iat, user.passwordChangedAt)
    ) {
      await this.userSessionsService.revoke(session.id, now);
      throw invalidSession();
    }

    const nextRefreshToken = this.signRefreshToken(user.uuid, session.uuid, session.expiresAt, now);
    const isRotated = await this.userSessionsService.rotateRefreshToken(
      session.id,
      presentedHash,
      hashRefreshToken(nextRefreshToken),
    );
    if (!isRotated) throw invalidSession();

    return {
      ...this.signAccessToken(user, session.uuid, now),
      refreshToken: nextRefreshToken,
      refreshTokenExpiresAt: session.expiresAt,
      user,
    };
  }

  async signOut(user: AuthUser): Promise<void> {
    await this.userSessionsService.revoke(user.sessionId, new Date());
  }

  async me(user: AuthUser): Promise<User> {
    const profile = await this.usersService.findProfile(user.id);
    if (!profile) throw invalidSession();
    return profile;
  }

  /**
   * The identity behind a verified access token (JwtStrategy). Everything is
   * re-read from the database: the session must be live, the account active
   * and the password unchanged since the token was issued. The role comes
   * from the database, never from the token.
   */
  async validateAccessToken(payload: AccessTokenPayload): Promise<AuthUser> {
    if (!payload?.sub || !payload.sid) throw invalidSession();
    const session = await this.userSessionsService.findWithUser(payload.sid);
    const user = session?.user;
    if (
      !session ||
      !user?.role ||
      user.uuid !== payload.sub ||
      !isSessionUsable(session, new Date()) ||
      getAccountBlockReason(user) ||
      isIssuedBeforePasswordChange(payload.iat, user.passwordChangedAt)
    ) {
      throw invalidSession();
    }
    return {
      id: user.id,
      uuid: user.uuid,
      email: user.email,
      role: user.role.value,
      restaurantId: user.restaurantId,
      restaurantUuid: user.restaurant?.uuid ?? null,
      sessionId: session.id,
      sessionUuid: session.uuid,
    };
  }

  private async startSession(user: User, client: ClientInfo, now: Date): Promise<IssuedSession> {
    const sessionUuid = uuidv4();
    const refreshTokenExpiresAt = addMilliseconds(now, this.jwt.refreshTtlMs);
    const refreshToken = this.signRefreshToken(user.uuid, sessionUuid, refreshTokenExpiresAt, now);
    await this.userSessionsService.create({
      uuid: sessionUuid,
      userId: user.id,
      refreshTokenHash: hashRefreshToken(refreshToken),
      expiresAt: refreshTokenExpiresAt,
      ipAddress: client.ipAddress,
      userAgent: client.userAgent,
    });
    return {
      ...this.signAccessToken(user, sessionUuid, now),
      refreshToken,
      refreshTokenExpiresAt,
    };
  }

  private signAccessToken(
    user: Pick<User, 'uuid' | 'email'> & { role?: { value: Role } },
    sessionUuid: string,
    now: Date,
  ): Pick<IssuedSession, 'accessToken' | 'accessTokenExpiresAt'> {
    const payload: AccessTokenPayload = {
      sub: user.uuid,
      sid: sessionUuid,
      email: user.email,
      role: user.role?.value as Role,
    };
    const accessToken = this.jwtService.sign(payload, {
      ...TOKEN_OPTIONS,
      secret: this.jwt.accessSecret,
      expiresIn: Math.floor(this.jwt.accessTtlMs / MS_PER_SECOND),
    });
    return { accessToken, accessTokenExpiresAt: addMilliseconds(now, this.jwt.accessTtlMs) };
  }

  // Never outlives the session: it expires with it.
  private signRefreshToken(
    userUuid: string,
    sessionUuid: string,
    sessionExpiresAt: UserSession['expiresAt'],
    now: Date,
  ): string {
    const payload: RefreshTokenPayload = { sub: userUuid, sid: sessionUuid };
    const secondsLeft = Math.floor((sessionExpiresAt.getTime() - now.getTime()) / MS_PER_SECOND);
    return this.jwtService.sign(payload, {
      ...TOKEN_OPTIONS,
      secret: this.jwt.refreshSecret,
      expiresIn: Math.max(secondsLeft, 1),
      // Two refreshes in the same second must still yield different tokens.
      jwtid: uuidv4(),
    });
  }

  // verify(), never decode(): checks signature, expiry, algorithm, iss and aud.
  private verifyRefreshToken(refreshToken: string | undefined): RefreshTokenPayload {
    if (!refreshToken) throw invalidSession();
    try {
      return this.jwtService.verify<RefreshTokenPayload>(refreshToken, {
        ...VERIFY_OPTIONS,
        secret: this.jwt.refreshSecret,
      });
    } catch {
      throw invalidSession();
    }
  }
}
