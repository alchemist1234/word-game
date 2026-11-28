import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * 运营管理端 P1 批次二：用户运营（技术设计 §14.5）
 * - users.tokenVersion：强制下线 / 封禁时递增，旧 JWT 立即失效
 * - user_restrictions：封禁 / 登录限制（禁言预留）
 * - admin_user_notes：管理员对玩家的备注
 * - 新增权限点 user.note
 */
export class UserOperations1700000000013 implements MigrationInterface {
  name = 'UserOperations1700000000013'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        ADD COLUMN IF NOT EXISTS "tokenVersion" integer NOT NULL DEFAULT 0
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "user_restrictions" (
        "id" bigserial PRIMARY KEY,
        "user_id" bigint NOT NULL,
        "type" character varying(16) NOT NULL,
        "reason" character varying(255) NOT NULL,
        "status" character varying(16) NOT NULL DEFAULT 'active',
        "starts_at" timestamptz NOT NULL DEFAULT now(),
        "ends_at" timestamptz,
        "created_by" bigint,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "revoked_by" bigint,
        "revoked_at" timestamptz,
        CONSTRAINT "CHK_user_restrictions_type"
          CHECK ("type" IN ('ban', 'login_block', 'mute')),
        CONSTRAINT "CHK_user_restrictions_status"
          CHECK ("status" IN ('active', 'revoked'))
      )
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_user_restrictions_user_status"
        ON "user_restrictions" ("user_id", "status")
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_user_restrictions_status_ends"
        ON "user_restrictions" ("status", "ends_at")
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "admin_user_notes" (
        "id" bigserial PRIMARY KEY,
        "user_id" bigint NOT NULL,
        "admin_id" bigint NOT NULL,
        "content" character varying(1000) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_admin_user_notes_user_created"
        ON "admin_user_notes" ("user_id", "created_at")
    `)

    await queryRunner.query(`
      INSERT INTO "admin_permissions" ("code", "name")
      VALUES ('user.note', '添加用户备注')
      ON CONFLICT ("code") DO UPDATE SET "name" = EXCLUDED."name"
    `)
    await queryRunner.query(`
      INSERT INTO "admin_role_permissions" ("role_id", "permission_code")
      SELECT r."id", 'user.note' FROM "admin_roles" r
      WHERE r."code" IN ('super_admin', 'user_operator')
      ON CONFLICT DO NOTHING
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "admin_user_notes"')
    await queryRunner.query('DROP TABLE IF EXISTS "user_restrictions"')
    await queryRunner.query(
      `DELETE FROM "admin_role_permissions" WHERE "permission_code" = 'user.note'`,
    )
    await queryRunner.query(`DELETE FROM "admin_permissions" WHERE "code" = 'user.note'`)
    await queryRunner.query('ALTER TABLE "users" DROP COLUMN IF EXISTS "tokenVersion"')
  }
}
