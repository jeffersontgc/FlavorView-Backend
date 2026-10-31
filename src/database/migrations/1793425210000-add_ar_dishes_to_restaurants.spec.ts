import type { QueryRunner } from 'typeorm';
import { AddArDishesToRestaurants1793425210000 } from './1793425210000-add_ar_dishes_to_restaurants.js';

const buildQueryRunner = () => {
  const query = vi.fn(async (_sql: string) => undefined);
  return { query, queryRunner: { query } as unknown as QueryRunner };
};

const sqlOf = (query: ReturnType<typeof buildQueryRunner>['query']): string =>
  query.mock.calls.map(([statement]) => String(statement)).join('\n');

describe('AddArDishesToRestaurants migration', () => {
  it('adds the AR switch (default false) and the limit (default 0) to restaurants', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new AddArDishesToRestaurants1793425210000().up(queryRunner);

    const sql = sqlOf(query);
    expect(sql).toContain('ALTER TABLE "restaurants" ADD "ar_dishes_active" boolean NOT NULL DEFAULT false');
    expect(sql).toContain('ALTER TABLE "restaurants" ADD "ar_dishes_limit" integer NOT NULL DEFAULT 0');
  });

  it('adds the nullable consumed-slot timestamp to dishes', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new AddArDishesToRestaurants1793425210000().up(queryRunner);

    const sql = sqlOf(query);
    expect(sql).toContain('ALTER TABLE "dishes" ADD "ar_slot_consumed_at" TIMESTAMP WITH TIME ZONE');
    expect(sql).not.toMatch(/ar_slot_consumed_at" TIMESTAMP WITH TIME ZONE NOT NULL/);
  });

  it('reverts every column it added', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new AddArDishesToRestaurants1793425210000().down(queryRunner);

    const sql = sqlOf(query);
    expect(sql).toContain('ALTER TABLE "dishes" DROP COLUMN "ar_slot_consumed_at"');
    expect(sql).toContain('ALTER TABLE "restaurants" DROP COLUMN "ar_dishes_limit"');
    expect(sql).toContain('ALTER TABLE "restaurants" DROP COLUMN "ar_dishes_active"');
  });
});
