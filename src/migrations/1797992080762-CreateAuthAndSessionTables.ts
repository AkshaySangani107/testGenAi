import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAuthAndSessionTables1797992080762 implements MigrationInterface {
  name = 'CreateAuthAndSessionTables1797992080762';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "users" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "github_id" varchar(64) UNIQUE,
        "google_id" varchar(128) UNIQUE,
        "email" varchar(255),
        "login" varchar(255) NOT NULL,
        "provider" varchar(20) NOT NULL DEFAULT 'github',
        "github_created_at" timestamp,
        "role" varchar(20) NOT NULL DEFAULT 'user',
        "status" varchar(20) NOT NULL DEFAULT 'active',
        "daily_request_limit" integer NOT NULL DEFAULT 100,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "device_authorizations" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "device_code_hash" varchar(64) UNIQUE NOT NULL,
        "user_code" varchar(16) UNIQUE NOT NULL,
        "client_type" varchar(20) NOT NULL,
        "device_label" varchar(120) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'pending',
        "user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
        "expires_at" timestamp NOT NULL,
        "interval_seconds" integer NOT NULL DEFAULT 5,
        "last_polled_at" timestamp,
        "created_ip" varchar(64),
        "created_at" timestamp NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "sessions" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "family_id" uuid NOT NULL,
        "refresh_hash" varchar(64) NOT NULL,
        "previous_refresh_hash" varchar(64),
        "rotated_at" timestamp,
        "client_type" varchar(20) NOT NULL,
        "device_label" varchar(120) NOT NULL,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "last_used_at" timestamp NOT NULL DEFAULT now(),
        "expires_at" timestamp NOT NULL,
        "absolute_expires_at" timestamp NOT NULL,
        "revoked_at" timestamp,
        "replaced_by" uuid
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_sessions_user_id" ON "sessions" ("user_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_sessions_refresh_hash" ON "sessions" ("refresh_hash")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_sessions_family_id" ON "sessions" ("family_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "auth_events" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
        "type" varchar(64) NOT NULL,
        "ip" varchar(64),
        "metadata" text,
        "at" timestamp NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_auth_events_user_id" ON "auth_events" ("user_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "personal_access_tokens" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "name" varchar(100) NOT NULL,
        "token_prefix" varchar(16) NOT NULL,
        "token_hash" varchar(64) UNIQUE NOT NULL,
        "last_used_at" timestamp,
        "expires_at" timestamp,
        "revoked_at" timestamp,
        "created_at" timestamp NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      ALTER TABLE "ai_metrics" ADD COLUMN IF NOT EXISTS "user_id" uuid
    `);
    await queryRunner.query(`
      ALTER TABLE "dataset_pairs" ADD COLUMN IF NOT EXISTS "user_id" uuid
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "dataset_pairs" DROP COLUMN IF EXISTS "user_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_metrics" DROP COLUMN IF EXISTS "user_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "personal_access_tokens"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "auth_events"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "sessions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "device_authorizations"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "users"`);
  }
}
