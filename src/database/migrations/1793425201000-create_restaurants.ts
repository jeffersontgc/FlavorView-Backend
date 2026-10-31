import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRestaurants1793425201000 implements MigrationInterface {
  name = 'CreateRestaurants1793425201000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE "public"."restaurants_status_enum" AS ENUM('active', 'inactive')
    `);
    await queryRunner.query(`
      CREATE TABLE "restaurants" (
        "id" SERIAL NOT NULL,
        "uuid" uuid NOT NULL,
        "name" character varying(150) NOT NULL,
        "slug" character varying(160) NOT NULL,
        "logo_url" character varying(2048),
        "cover_image_url" character varying(2048),
        "address" text,
        "city" character varying(100),
        "country" character varying(100),
        "phone" character varying(30),
        "currency" character varying(3) NOT NULL,
        "supported_currencies" character varying(3) array NOT NULL,
        "exchange_rate" numeric(12, 4) NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        "status" "public"."restaurants_status_enum" NOT NULL DEFAULT 'active',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "UQ_091877522792bf6d75f9d3db325" UNIQUE ("uuid"),
        CONSTRAINT "PK_restaurants" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_restaurants_slug" ON "restaurants" ("slug")
      WHERE "deleted_at" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "restaurants"`);
    await queryRunner.query(`DROP TYPE "public"."restaurants_status_enum"`);
  }
}
