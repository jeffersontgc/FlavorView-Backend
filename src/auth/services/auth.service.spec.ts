import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import { v4 as uuidv4 } from 'uuid';
import { jwtConfig } from '../../config/jwt.config.js';
import type { AccessTokenPayload, AuthUser } from '../../types/auth.js';
import { UsersService } from '../../users/services/users.service.js';
import { User } from '../../users/users.entity.js';
import { AUTH_MESSAGES, AUTH_TOKENS } from '../../utils/constants.js';
import { Role } from '../../utils/roles.js';
import { UserSession } from '../user_sessions.entity.js';
import { hashRefreshToken } from '../utils/session-revocation.js';
import { AuthService } from './auth.service.js';
import {
  type NewUserSession,
  UserSessionsService,
} from './user-sessions.service.js';

const PASSWORD = 'Correct-horse-9!';
// Low bcrypt cost: the hash format is the same, the tests stay fast.
const TEST_HASH_ROUNDS = 4;
const ACCESS_SECRET = 'access-secret-for-tests-0123456789abcdef';
const REFRESH_SECRET = 'refresh-secret-for-tests-0123456789abcdef';
const ONE_HOUR_MS = 3_600_000;
const CLIENT = { ipAddress: '203.0.113.7', userAgent: 'vitest' };

const testJwtConfig = {
  accessSecret: ACCESS_SECRET,
  refreshSecret: REFRESH_SECRET,
  accessTtlMs: 900_000,
  refreshTtlMs: 7 * 24 * ONE_HOUR_MS,
};

const buildUser = async (overrides: Partial<User> = {}): Promise<User> =>
  Object.assign(new User(), {
    id: 1,
    uuid: uuidv4(),
    email: 'owner@example.com',
    firstName: 'Ada',
    lastName: 'Lovelace',
    passwordHash: await bcrypt.hash(PASSWORD, TEST_HASH_ROUNDS),
    passwordChangedAt: null,
    isActive: true,
    deletedAt: null,
    lastLoginAt: null,
    restaurantId: 10,
    role: { id: 2, value: Role.OWNER },
    restaurant: { id: 10, deletedAt: null, config: { isActive: true } },
    ...overrides,
  });

// In-memory stand-ins with the same contract as the real services.
const buildSessionsStore = () => {
  const sessions: UserSession[] = [];
  let users: User[] = [];
  const service = {
    create: vi.fn(async (data: NewUserSession) => {
      const session = Object.assign(new UserSession(), data, {
        id: sessions.length + 1,
        revokedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      sessions.push(session);
      return session;
    }),
    findWithUser: vi.fn(async (uuid: string) => {
      const session = sessions.find((item) => item.uuid === uuid);
      if (!session) return null;
      return Object.assign(new UserSession(), session, {
        user: users.find((user) => user.id === session.userId),
      });
    }),
    rotateRefreshToken: vi.fn(
      async (id: number, presentedHash: string, nextHash: string) => {
        const session = sessions.find((item) => item.id === id);
        if (
          !session ||
          session.revokedAt ||
          session.refreshTokenHash !== presentedHash
        )
          return false;
        Object.assign(session, {
          refreshTokenHash: nextHash,
          updatedAt: new Date(),
        });
        return true;
      },
    ),
    revoke: vi.fn(async (id: number, revokedAt: Date) => {
      const session = sessions.find((item) => item.id === id);
      if (session && !session.revokedAt) session.revokedAt = revokedAt;
    }),
  };
  return { service, sessions, setUsers: (next: User[]) => (users = next) };
};

describe('AuthService', () => {
  let authService: AuthService;
  let jwtService: JwtService;
  let store: ReturnType<typeof buildSessionsStore>;
  let usersService: {
    findForSignIn: ReturnType<typeof vi.fn>;
    findProfile: ReturnType<typeof vi.fn>;
    updateLastLogin: ReturnType<typeof vi.fn>;
  };

  const givenUsers = (...users: User[]) => {
    store.setUsers(users);
    usersService.findForSignIn.mockImplementation(
      async (email: string) =>
        users.find((user) => user.email === email) ?? null,
    );
  };

  beforeEach(async () => {
    store = buildSessionsStore();
    usersService = {
      findForSignIn: vi.fn(async () => null),
      findProfile: vi.fn(),
      updateLastLogin: vi.fn(async () => undefined),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        JwtService,
        { provide: jwtConfig.KEY, useValue: testJwtConfig },
        { provide: UsersService, useValue: usersService },
        { provide: UserSessionsService, useValue: store.service },
      ],
    }).compile();
    await moduleRef.init();
    authService = moduleRef.get(AuthService);
    jwtService = moduleRef.get(JwtService);
  });

  describe('signIn', () => {
    it('opens a session and returns tokens signed for it', async () => {
      const user = await buildUser();
      givenUsers(user);

      const result = await authService.signIn(
        { email: user.email, password: PASSWORD },
        CLIENT,
      );

      expect(store.sessions).toHaveLength(1);
      const [session] = store.sessions;
      expect(session).toMatchObject({
        userId: user.id,
        ipAddress: CLIENT.ipAddress,
        revokedAt: null,
      });
      expect(session.refreshTokenHash).toBe(
        hashRefreshToken(result.refreshToken),
      );
      const access = jwtService.verify<AccessTokenPayload>(result.accessToken, {
        secret: ACCESS_SECRET,
        algorithms: [AUTH_TOKENS.ALGORITHM],
        issuer: AUTH_TOKENS.ISSUER,
        audience: AUTH_TOKENS.AUDIENCE,
      });
      expect(access).toMatchObject({
        sub: user.uuid,
        sid: session.uuid,
        role: Role.OWNER,
      });
      expect(result.user.lastLoginAt).toBeInstanceOf(Date);
    });

    it('answers the same for an unknown email and a wrong password', async () => {
      givenUsers(await buildUser());

      await expect(
        authService.signIn(
          { email: 'nobody@example.com', password: PASSWORD },
          CLIENT,
        ),
      ).rejects.toThrow(
        new UnauthorizedException(AUTH_MESSAGES.INVALID_CREDENTIALS),
      );
      await expect(
        authService.signIn(
          { email: 'owner@example.com', password: 'wrong' },
          CLIENT,
        ),
      ).rejects.toThrow(
        new UnauthorizedException(AUTH_MESSAGES.INVALID_CREDENTIALS),
      );
      expect(store.sessions).toHaveLength(0);
    });

    it('refuses a deactivated user once the password matched', async () => {
      const user = await buildUser({ isActive: false });
      givenUsers(user);

      await expect(
        authService.signIn({ email: user.email, password: PASSWORD }, CLIENT),
      ).rejects.toThrow(new ForbiddenException(AUTH_MESSAGES.ACCOUNT_INACTIVE));
    });

    it('refuses an owner whose restaurant was disabled', async () => {
      const user = await buildUser({
        restaurant: {
          id: 10,
          deletedAt: null,
          config: { isActive: false },
        } as User['restaurant'],
      });
      givenUsers(user);

      await expect(
        authService.signIn({ email: user.email, password: PASSWORD }, CLIENT),
      ).rejects.toThrow(
        new ForbiddenException(AUTH_MESSAGES.RESTAURANT_INACTIVE),
      );
    });

    it('lets a root user in without a restaurant', async () => {
      const user = await buildUser({
        role: { id: 1, value: Role.ROOT } as User['role'],
        restaurantId: null,
        restaurant: null,
      });
      givenUsers(user);

      await expect(
        authService.signIn({ email: user.email, password: PASSWORD }, CLIENT),
      ).resolves.toMatchObject({ user: { uuid: user.uuid } });
    });
  });

  describe('refresh', () => {
    const signInOwner = async () => {
      const user = await buildUser();
      givenUsers(user);
      // The returned `user` is the stored one: tests mutate it to change the account.
      return authService.signIn(
        { email: user.email, password: PASSWORD },
        CLIENT,
      );
    };

    it('rotates the refresh token: the new one works, the old one no longer does', async () => {
      const { refreshToken } = await signInOwner();

      const refreshed = await authService.refresh(refreshToken);

      expect(refreshed.refreshToken).not.toBe(refreshToken);
      expect(store.sessions[0].refreshTokenHash).toBe(
        hashRefreshToken(refreshed.refreshToken),
      );
      await expect(authService.refresh(refreshToken)).rejects.toThrow(
        UnauthorizedException,
      );
      await expect(
        authService.refresh(refreshed.refreshToken),
      ).resolves.toBeDefined();
    });

    it('revokes the session when an old refresh token is replayed after the grace window', async () => {
      const { refreshToken } = await signInOwner();
      await authService.refresh(refreshToken);
      store.sessions[0].updatedAt = new Date(
        Date.now() - AUTH_TOKENS.REUSE_GRACE_MS - 1,
      );

      await expect(authService.refresh(refreshToken)).rejects.toThrow(
        UnauthorizedException,
      );

      expect(store.sessions[0].revokedAt).toBeInstanceOf(Date);
    });

    it('refuses a token of a revoked or expired session', async () => {
      const { refreshToken } = await signInOwner();
      store.sessions[0].expiresAt = new Date(Date.now() - 1);

      await expect(authService.refresh(refreshToken)).rejects.toThrow(
        new UnauthorizedException(AUTH_MESSAGES.INVALID_SESSION),
      );
    });

    it('refuses an access token presented as a refresh token', async () => {
      const { accessToken } = await signInOwner();

      await expect(authService.refresh(accessToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('ends the session when the password changed after the token was issued', async () => {
      const { refreshToken, user } = await signInOwner();
      user.passwordChangedAt = new Date(Date.now() + ONE_HOUR_MS);

      await expect(authService.refresh(refreshToken)).rejects.toThrow(
        UnauthorizedException,
      );

      expect(store.sessions[0].revokedAt).toBeInstanceOf(Date);
    });

    it('refuses a missing cookie', async () => {
      await expect(authService.refresh(undefined)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('validateAccessToken and signOut', () => {
    const decode = (token: string) =>
      jwtService.decode<AccessTokenPayload>(token);

    it('builds the identity from the database, not from the token claims', async () => {
      const user = await buildUser();
      givenUsers(user);
      const { accessToken } = await authService.signIn(
        { email: user.email, password: PASSWORD },
        CLIENT,
      );
      user.role = { id: 1, value: Role.ROOT } as User['role'];
      user.restaurantId = null;

      const identity = await authService.validateAccessToken(
        decode(accessToken),
      );

      expect(identity).toMatchObject({
        uuid: user.uuid,
        role: Role.ROOT,
        sessionId: 1,
      });
    });

    it('stops accepting the access token once the session is signed out', async () => {
      const user = await buildUser();
      givenUsers(user);
      const { accessToken } = await authService.signIn(
        { email: user.email, password: PASSWORD },
        CLIENT,
      );
      const identity: AuthUser = await authService.validateAccessToken(
        decode(accessToken),
      );

      await authService.signOut(identity);

      await expect(
        authService.validateAccessToken(decode(accessToken)),
      ).rejects.toThrow(
        new UnauthorizedException(AUTH_MESSAGES.INVALID_SESSION),
      );
    });

    it('refuses a token whose subject is not the session owner', async () => {
      const user = await buildUser();
      givenUsers(user);
      const { accessToken } = await authService.signIn(
        { email: user.email, password: PASSWORD },
        CLIENT,
      );

      await expect(
        authService.validateAccessToken({
          ...decode(accessToken),
          sub: uuidv4(),
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});
