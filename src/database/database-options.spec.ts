import type { DatabaseConfig } from '../config/database.config.js';
import { buildPostgresOptions } from './database-options.js';

const config: DatabaseConfig = {
  host: 'db.internal',
  port: 5433,
  username: 'app',
  password: 'secret',
  database: 'web_be',
  isSslEnabled: false,
  poolMax: 7,
};

describe('buildPostgresOptions', () => {
  it('never synchronizes the schema nor runs migrations on boot', () => {
    const options = buildPostgresOptions({ config, isProduction: false });
    expect(options.synchronize).toBe(false);
    expect(options.migrationsRun).toBe(false);
  });

  it('connects with the configured credentials and pool size', () => {
    const options = buildPostgresOptions({ config, isProduction: false });
    expect(options).toMatchObject({
      host: 'db.internal',
      port: 5433,
      username: 'app',
      password: 'secret',
      database: 'web_be',
      extra: { max: 7 },
    });
  });

  it('enables TLS only when configured', () => {
    expect(buildPostgresOptions({ config, isProduction: false }).ssl).toBeUndefined();
    expect(
      buildPostgresOptions({ config: { ...config, isSslEnabled: true }, isProduction: false }).ssl,
    ).toEqual({ rejectUnauthorized: false });
  });

  it('logs every query outside production only', () => {
    expect(buildPostgresOptions({ config, isProduction: false }).logging).toContain('query');
    expect(buildPostgresOptions({ config, isProduction: true }).logging).not.toContain('query');
  });
});
