import { Test, TestingModule } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/common/http/configure-app.js';
import { appConfig } from './../src/config/app.config.js';
import { AUTH_MESSAGES } from './../src/utils/constants.js';

const GRAPHQL_COMPLEXITY_OVER_LIMIT = 1001;

describe('AppController (e2e)', () => {
  let app: NestExpressApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    // Same HTTP configuration as production (main.ts).
    configureApp(app, app.get(appConfig.KEY));
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('/graphql answers a query', () => {
    return request(app.getHttpServer())
      .post('/graphql')
      .send({ query: '{ ping }' })
      .expect(200)
      .expect({ data: { ping: 'pong' } });
  });

  it('/graphql rejects an operation over the complexity budget', async () => {
    const aliases = Array.from(
      { length: GRAPHQL_COMPLEXITY_OVER_LIMIT },
      (_, i) => `a${i}: ping`,
    ).join(' ');
    const response = await request(app.getHttpServer())
      .post('/graphql')
      .send({ query: `{ ${aliases} }` });

    expect(response.body.data).toBeUndefined();
    expect(response.body.errors[0].message).toBe(
      'Query complexity 1001 exceeds the maximum of 1000.',
    );
  });

  it('/graphql blocks requests that would skip the CORS preflight', () => {
    return request(app.getHttpServer())
      .post('/graphql')
      .set('content-type', 'text/plain')
      .send(JSON.stringify({ query: '{ ping }' }))
      .expect(400);
  });

  it('/graphql requires a session for `me`', async () => {
    const response = await request(app.getHttpServer())
      .post('/graphql')
      .send({ query: '{ me { email } }' });

    expect(response.body.errors[0].extensions.code).toBe('UNAUTHENTICATED');
  });

  it('/graphql signIn answers invalid credentials without saying why', async () => {
    const response = await request(app.getHttpServer())
      .post('/graphql')
      .send({
        query: 'mutation { signIn(args: { email: "nobody@example.com", password: "wrong" }) { accessToken } }',
      });

    expect(response.body.errors[0].message).toBe(AUTH_MESSAGES.INVALID_CREDENTIALS);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('/graphql signIn validates the input', async () => {
    const response = await request(app.getHttpServer())
      .post('/graphql')
      .send({
        query: 'mutation { signIn(args: { email: "not-an-email", password: "x" }) { accessToken } }',
      });

    expect(response.body.errors[0].extensions.code).toBe('BAD_REQUEST');
  });

  afterEach(async () => {
    await app.close();
  });
});
