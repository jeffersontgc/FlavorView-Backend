import type { QueryRunner } from 'typeorm';
import { AddWifiToRestaurants1793425215000 } from './1793425215000-add_wifi_to_restaurants.js';

const buildQueryRunner = () => {
  const query = vi.fn(async (_sql: string) => undefined);
  return { query, queryRunner: { query } as unknown as QueryRunner };
};

const sqlOf = (query: ReturnType<typeof buildQueryRunner>['query']): string =>
  query.mock.calls.map(([statement]) => String(statement)).join('\n');

describe('AddWifiToRestaurants migration', () => {
  it('adds the nullable network and password, the security (default WPA) and the hidden flag (default false)', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new AddWifiToRestaurants1793425215000().up(queryRunner);

    const sql = sqlOf(query);
    expect(sql).toContain(`CREATE TYPE "public"."restaurants_wifi_security_enum" AS ENUM('WPA', 'WEP', 'NONE')`);
    expect(sql).toContain('ALTER TABLE "restaurants" ADD "wifi_ssid" character varying(32)\n');
    expect(sql).toContain('ALTER TABLE "restaurants" ADD "wifi_password" character varying(63)\n');
    expect(sql).toContain(
      `ALTER TABLE "restaurants" ADD "wifi_security" "public"."restaurants_wifi_security_enum" NOT NULL DEFAULT 'WPA'`,
    );
    expect(sql).toContain('ALTER TABLE "restaurants" ADD "wifi_hidden" boolean NOT NULL DEFAULT false');
  });

  it('reverts every column and the enum type', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new AddWifiToRestaurants1793425215000().down(queryRunner);

    const sql = sqlOf(query);
    for (const column of ['wifi_hidden', 'wifi_security', 'wifi_password', 'wifi_ssid']) {
      expect(sql).toContain(`ALTER TABLE "restaurants" DROP COLUMN "${column}"`);
    }
    expect(sql).toMatch(/DROP COLUMN "wifi_security"[\s\S]*DROP TYPE "public"\."restaurants_wifi_security_enum"/);
  });
});
