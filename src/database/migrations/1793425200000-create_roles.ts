import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRoles1793425200000 implements MigrationInterface {
  name = 'CreateRoles1793425200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "roles" (
        "id" SERIAL NOT NULL,
        "uuid" uuid NOT NULL,
        "value" character varying(50) NOT NULL,
        "name" character varying(150) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_cdc7776894e484eaed828ca0616" UNIQUE ("uuid"),
        CONSTRAINT "PK_roles" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_roles_value" ON "roles" ("value")
    `);
    // The rows are created by the roles seeder (yarn seed:run).
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "roles"`);
  }
}
