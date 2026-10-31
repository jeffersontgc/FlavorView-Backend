import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { UserSession } from '../src/auth/user_sessions.entity.js';
import {
  GRAPHQL_PATH,
  INTERNAL_CALL_HEADERS,
  THROTTLE_LIMITS,
} from '../src/utils/constants.js';
import { createE2eApp, resetE2eState, signIn } from './support/e2e-app.js';
import {
  TEST_PASSWORD,
  createRestaurantWithOwner,
} from './support/e2e-database.js';
import { E2E_INTERNAL_SECRET } from './support/e2e-env.js';

const PING = { query: '{ ping }' };
const SIGN_IN =
  'mutation SignIn($args: SignInInput!) { signIn(args: $args) { accessToken } }';
const END_USER_IP = '203.0.113.7';
const OTHER_END_USER_IP = '198.51.100.20';
const TOO_MANY_REQUESTS = 429;
const THROTTLED_MESSAGE = 'Too Many Requests';

// One GraphQL request with optional headers; answers the HTTP status.
const postPing = async (
  app: NestExpressApplication,
  headers: Record<string, string> = {},
): Promise<number> => {
  const call = request(app.getHttpServer()).post(GRAPHQL_PATH);
  Object.entries(headers).forEach(([name, value]) => call.set(name, value));
  const response = await call.send(PING);
  // GraphQL answers 200 with the throttler's error in the body
  const isThrottled = (response.body.errors ?? []).some((error: { message?: string }) =>
    error.message?.includes(THROTTLED_MESSAGE),
  );
  return isThrottled ? TOO_MANY_REQUESTS : response.status;
};

const exhaustGlobalLimit = async (
  app: NestExpressApplication,
  headers: Record<string, string>,
): Promise<void> => {
  for (let sent = 0; sent < THROTTLE_LIMITS.GLOBAL.limit; sent++) {
    await postPing(app, headers);
  }
};

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const forwardedBy = (secret: string, ip: string) => ({
  [INTERNAL_CALL_HEADERS.SECRET]: secret,
  [INTERNAL_CALL_HEADERS.FORWARDED_FOR]: ip,
});

describe('Rate limits behind the BFF (e2e)', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    app = await createE2eApp();
    dataSource = app.get(DataSource);
  });

  afterEach(async () => {
    await resetE2eState(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('counts a signed-in user on its own: the same IP stays open to other users and to anonymous calls', async () => {
    const first = await createRestaurantWithOwner(dataSource);
    const second = await createRestaurantWithOwner(dataSource);
    const firstToken = await signIn(app, first.email);
    const secondToken = await signIn(app, second.email);

    await exhaustGlobalLimit(app, bearer(firstToken));

    expect(await postPing(app, bearer(firstToken))).toBe(TOO_MANY_REQUESTS);
    expect(await postPing(app, bearer(secondToken))).toBe(200);
    expect(await postPing(app)).toBe(200);
  });

  it('counts an invalid token per IP, never as the user it claims to be', async () => {
    await exhaustGlobalLimit(app, bearer('not-a-real-token'));

    expect(await postPing(app)).toBe(TOO_MANY_REQUESTS);
  });

  it('counts anonymous calls per end-user IP when our server forwards it with the secret', async () => {
    await exhaustGlobalLimit(app, forwardedBy(E2E_INTERNAL_SECRET, END_USER_IP));

    expect(
      await postPing(app, forwardedBy(E2E_INTERNAL_SECRET, END_USER_IP)),
    ).toBe(TOO_MANY_REQUESTS);
    expect(
      await postPing(app, forwardedBy(E2E_INTERNAL_SECRET, OTHER_END_USER_IP)),
    ).toBe(200);
  });

  it('ignores X-Forwarded-For without the right secret (one bucket per socket IP)', async () => {
    await exhaustGlobalLimit(app, forwardedBy('wrong-secret', END_USER_IP));

    expect(
      await postPing(app, forwardedBy('wrong-secret', OTHER_END_USER_IP)),
    ).toBe(TOO_MANY_REQUESTS);
    expect(await postPing(app, { [INTERNAL_CALL_HEADERS.FORWARDED_FOR]: OTHER_END_USER_IP })).toBe(
      TOO_MANY_REQUESTS,
    );
  });

  it.each([
    ['with the secret', E2E_INTERNAL_SECRET, END_USER_IP],
    ['with a wrong secret', 'wrong-secret', null],
  ])(
    'records the forwarded end-user IP on the session only %s',
    async (_case, secret, expectedIp) => {
      const owner = await createRestaurantWithOwner(dataSource);

      await request(app.getHttpServer())
        .post(GRAPHQL_PATH)
        .set(INTERNAL_CALL_HEADERS.SECRET, secret)
        .set(INTERNAL_CALL_HEADERS.FORWARDED_FOR, END_USER_IP)
        .send({
          query: SIGN_IN,
          variables: { args: { email: owner.email, password: TEST_PASSWORD } },
        })
        .expect(200);

      const session = await dataSource
        .getRepository(UserSession)
        .findOneByOrFail({ userId: owner.user.id });
      if (expectedIp) expect(session.ipAddress).toBe(expectedIp);
      else expect(session.ipAddress).not.toBe(END_USER_IP);
    },
  );
});
