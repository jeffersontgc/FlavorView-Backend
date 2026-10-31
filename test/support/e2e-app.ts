import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { rm } from 'node:fs/promises';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/common/http/configure-app.js';
import { appConfig } from '../../src/config/app.config.js';
import { GRAPHQL_PATH } from '../../src/utils/constants.js';
import { TEST_PASSWORD, truncateTestData } from './e2e-database.js';
import { E2E_STORAGE_DIR } from './e2e-env.js';

export interface GraphQLResult<T = Record<string, any>> {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: Record<string, any> }>;
}

/**
 * The whole API with the production HTTP configuration (main.ts), against
 * the e2e database. `override` replaces providers (e.g. model processing).
 */
export const createE2eApp = async (
  override: (builder: TestingModuleBuilder) => TestingModuleBuilder = (
    builder,
  ) => builder,
): Promise<NestExpressApplication> => {
  const moduleRef = await override(
    Test.createTestingModule({ imports: [AppModule] }),
  ).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: ['error'],
  });
  configureApp(app, app.get(appConfig.KEY));
  await app.init();
  return app;
};

// The in-memory rate-limit counters (sign-in allows 20 per minute per IP).
const resetThrottling = (app: NestExpressApplication): void => {
  const storage = app.get<ThrottlerStorageService>(ThrottlerStorage);
  storage.storage.clear();
  (
    storage as unknown as { hitExpirations: Map<string, unknown> }
  ).hitExpirations.clear();
};

// Leaves the database, the stored files and the rate limits as a new run finds them.
export const resetE2eState = async (
  app: NestExpressApplication,
): Promise<void> => {
  await truncateTestData(app.get(DataSource));
  await rm(E2E_STORAGE_DIR, { recursive: true, force: true });
  resetThrottling(app);
};

export const gql = async <T = Record<string, any>>(
  app: NestExpressApplication,
  token: string | null,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<GraphQLResult<T>> => {
  const call = request(app.getHttpServer()).post(GRAPHQL_PATH);
  if (token) call.set('Authorization', `Bearer ${token}`);
  const response = await call.send({ query, variables });
  return response.body as GraphQLResult<T>;
};

export const signIn = async (
  app: NestExpressApplication,
  email: string,
): Promise<string> => {
  const result = await gql<{ signIn: { accessToken: string } }>(
    app,
    null,
    'mutation SignIn($args: SignInInput!) { signIn(args: $args) { accessToken } }',
    { args: { email, password: TEST_PASSWORD } },
  );
  const token = result.data?.signIn.accessToken;
  if (!token)
    throw new Error(
      `Sign-in failed for ${email}: ${JSON.stringify(result.errors)}`,
    );
  return token;
};

export const errorCodeOf = (result: GraphQLResult): string | undefined =>
  result.errors?.[0]?.extensions?.code as string | undefined;

export const errorMessageOf = (result: GraphQLResult): string | undefined =>
  result.errors?.[0]?.message;
