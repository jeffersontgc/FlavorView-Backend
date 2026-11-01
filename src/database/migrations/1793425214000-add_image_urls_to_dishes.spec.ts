import type { QueryRunner } from 'typeorm';
import { AddImageUrlsToDishes1793425214000 } from './1793425214000-add_image_urls_to_dishes.js';

const buildQueryRunner = () => {
  const query = vi.fn(async (_sql: string) => undefined);
  return { query, queryRunner: { query } as unknown as QueryRunner };
};

const statementsOf = (query: ReturnType<typeof buildQueryRunner>['query']): string[] =>
  query.mock.calls.map(([statement]) => String(statement));

describe('AddImageUrlsToDishes migration', () => {
  it('adds the gallery as a non-null text array that defaults to empty', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new AddImageUrlsToDishes1793425214000().up(queryRunner);

    expect(statementsOf(query)[0]).toBe(`ALTER TABLE "dishes" ADD "image_urls" text array NOT NULL DEFAULT '{}'`);
  });

  it('backfills the existing photo as the one-photo gallery, only where there is one, after adding the column', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new AddImageUrlsToDishes1793425214000().up(queryRunner);

    expect(statementsOf(query)[1]).toBe(
      `UPDATE "dishes" SET "image_urls" = ARRAY["image_url"] WHERE "image_url" IS NOT NULL`,
    );
  });

  it('drops the gallery and keeps image_url (the main photo)', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new AddImageUrlsToDishes1793425214000().down(queryRunner);

    const statements = statementsOf(query);
    expect(statements).toEqual([`ALTER TABLE "dishes" DROP COLUMN "image_urls"`]);
  });
});
