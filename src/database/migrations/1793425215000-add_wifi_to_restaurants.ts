import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWifiToRestaurants1793425215000 implements MigrationInterface {
  name = 'AddWifiToRestaurants1793425215000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."restaurants_wifi_security_enum" AS ENUM('WPA', 'WEP', 'NONE')`,
    );
    await queryRunner.query(`ALTER TABLE "restaurants" ADD "wifi_ssid" character varying(32)`);
    await queryRunner.query(`ALTER TABLE "restaurants" ADD "wifi_password" character varying(63)`);
    await queryRunner.query(
      `ALTER TABLE "restaurants" ADD "wifi_security" "public"."restaurants_wifi_security_enum" NOT NULL DEFAULT 'WPA'`,
    );
    await queryRunner.query(`ALTER TABLE "restaurants" ADD "wifi_hidden" boolean NOT NULL DEFAULT false`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "restaurants" DROP COLUMN "wifi_hidden"`);
    await queryRunner.query(`ALTER TABLE "restaurants" DROP COLUMN "wifi_security"`);
    await queryRunner.query(`ALTER TABLE "restaurants" DROP COLUMN "wifi_password"`);
    await queryRunner.query(`ALTER TABLE "restaurants" DROP COLUMN "wifi_ssid"`);
    await queryRunner.query(`DROP TYPE "public"."restaurants_wifi_security_enum"`);
  }
}
