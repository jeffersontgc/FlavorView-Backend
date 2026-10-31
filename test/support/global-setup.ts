import { readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from 'pg';
import { DataSource, type MigrationInterface } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { ROLES_SEED } from '../../src/database/seeds/roles.js';
import { MIGRATIONS_TABLE_NAME } from '../../src/utils/constants.js';
import { E2E_STORAGE_DIR, getTestDatabaseName, readDotEnv } from './e2e-env.js';
import { truncateTestData } from './e2e-database.js';

const MIGRATIONS_DIR = resolve(
  import.meta.dirname,
  '../../src/database/migrations',
);
const MAINTENANCE_DATABASE = 'postgres';
// A database name the CREATE DATABASE below can take without quoting tricks.
const SAFE_DATABASE_NAME = /^[A-Za-z0-9_]+$/;

type MigrationClass = new () => MigrationInterface;

const readConnection = () => {
  const env = { ...readDotEnv(), ...process.env };
  return {
    host: env.POSTGRES_HOST ?? 'localhost',
    port: Number(env.POSTGRES_PORT ?? 5432),
    user: env.POSTGRES_USER ?? '',
    password: env.POSTGRES_PASSWORD ?? '',
    ssl:
      env.POSTGRES_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  };
};

const ensureDatabase = async (databaseName: string): Promise<void> => {
  if (!SAFE_DATABASE_NAME.test(databaseName))
    throw new Error(`Unsafe test database name: ${databaseName}`);
  const client = new Client({
    ...readConnection(),
    database: MAINTENANCE_DATABASE,
  });
  await client.connect();
  try {
    const { rowCount } = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [databaseName],
    );
    if (!rowCount) await client.query(`CREATE DATABASE "${databaseName}"`);
  } finally {
    await client.end();
  }
};

const loadMigrations = async (): Promise<MigrationClass[]> => {
  const files = (await readdir(MIGRATIONS_DIR))
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
    .sort();
  const modules = await Promise.all(
    files.map(
      (file) =>
        import(pathToFileURL(join(MIGRATIONS_DIR, file)).href) as Promise<
          Record<string, unknown>
        >,
    ),
  );
  return modules.flatMap((module) =>
    Object.values(module).filter((value) => typeof value === 'function'),
  ) as MigrationClass[];
};

const seedRoles = async (dataSource: DataSource): Promise<void> => {
  for (const role of ROLES_SEED) {
    await dataSource.query(
      `INSERT INTO "roles" ("uuid", "value", "name")
       SELECT $1::uuid, $2::varchar, $3::varchar WHERE NOT EXISTS (SELECT 1 FROM "roles" WHERE "value" = $2::varchar)`,
      [uuidv4(), role.value, role.name],
    );
  }
};

/**
 * Runs once before the e2e files: creates the dedicated `<db>_test` database
 * when missing, applies every migration, seeds the roles and starts from
 * empty tables and an empty storage folder.
 */
export default async (): Promise<void> => {
  const databaseName = getTestDatabaseName();
  await ensureDatabase(databaseName);

  const connection = readConnection();
  const dataSource = new DataSource({
    type: 'postgres',
    host: connection.host,
    port: connection.port,
    username: connection.user,
    password: connection.password,
    database: databaseName,
    ssl: connection.ssl,
    migrations: await loadMigrations(),
    migrationsTableName: MIGRATIONS_TABLE_NAME,
    logging: ['error'],
  });
  await dataSource.initialize();
  try {
    await dataSource.runMigrations({ transaction: 'each' });
    await seedRoles(dataSource);
    await truncateTestData(dataSource);
  } finally {
    await dataSource.destroy();
  }
  await rm(E2E_STORAGE_DIR, { recursive: true, force: true });
};
