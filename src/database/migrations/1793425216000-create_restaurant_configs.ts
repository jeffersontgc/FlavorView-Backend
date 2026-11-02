import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRestaurantConfigs1793425216000 implements MigrationInterface {
  name = 'CreateRestaurantConfigs1793425216000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE "public"."restaurant_configs_wifi_security_enum" AS ENUM('WPA', 'WEP', 'NONE')
    `);
    await queryRunner.query(`
      CREATE TYPE "public"."menu_template_enum" AS ENUM(
        'clasica', 'impacto', 'galeria', 'retro', 'fresca', 'mosaico', 'feed', 'cristal', 'mercado', 'lateral'
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "restaurant_configs" (
        "id" SERIAL NOT NULL,
        "uuid" uuid NOT NULL,
        "restaurant_id" integer NOT NULL,
        "currency" character varying(3) NOT NULL,
        "supported_currencies" character varying(3) array NOT NULL,
        "exchange_rate" numeric(12, 4) NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        "ar_dishes_active" boolean NOT NULL DEFAULT false,
        "ar_dishes_limit" integer NOT NULL DEFAULT 0,
        "brand_color" character varying(7),
        "menu_template" "public"."menu_template_enum" NOT NULL DEFAULT 'clasica',
        "wifi_ssid" character varying(32),
        "wifi_password" character varying(63),
        "wifi_security" "public"."restaurant_configs_wifi_security_enum" NOT NULL DEFAULT 'WPA',
        "wifi_hidden" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_6e498d716b0372a96142a12be82" UNIQUE ("uuid"),
        CONSTRAINT "REL_2477f3d829fcd7f7026f17d60a" UNIQUE ("restaurant_id"),
        CONSTRAINT "PK_restaurant_configs" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "restaurant_configs"
      ADD CONSTRAINT "FK_restaurant_configs_restaurant_id" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurant_configs" DROP CONSTRAINT "FK_restaurant_configs_restaurant_id"`,
    );
    await queryRunner.query(`DROP TABLE "restaurant_configs"`);
    await queryRunner.query(`DROP TYPE "public"."menu_template_enum"`);
    await queryRunner.query(
      `DROP TYPE "public"."restaurant_configs_wifi_security_enum"`,
    );
  }
}
