import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * 运营管理端 P1 批次三：经济流水 + 邮件/公告（技术设计 §14.5/§14.6）
 * - economy_ledger：所有管理端货币/体力调整与邮件奖励的不可篡改流水
 * - mail_messages / mail_deliveries：游戏内邮件（全服或指定用户）与领取记录
 * - announcements：游戏内公告（平台/时间窗）
 * - 新增权限点：user.mail / announcement.read / announcement.manage
 */
export class EconomyAndMail1700000000014 implements MigrationInterface {
  name = 'EconomyAndMail1700000000014'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "economy_ledger" (
        "id" bigserial PRIMARY KEY,
        "user_id" bigint NOT NULL,
        "currency" character varying(16) NOT NULL,
        "delta" integer NOT NULL,
        "balance_before" integer NOT NULL,
        "balance_after" integer NOT NULL,
        "source" character varying(32) NOT NULL,
        "reason" character varying(255) NOT NULL,
        "reference_type" character varying(32),
        "reference_id" character varying(64),
        "operator_id" bigint,
        "idempotency_key" character varying(128),
        "status" character varying(16) NOT NULL DEFAULT 'applied',
        "approved_by" bigint,
        "approved_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_economy_ledger_currency"
          CHECK ("currency" IN ('coins', 'diamonds', 'stamina')),
        CONSTRAINT "CHK_economy_ledger_status"
          CHECK ("status" IN ('applied', 'pending_approval', 'rejected')),
        CONSTRAINT "CHK_economy_ledger_delta" CHECK ("delta" <> 0)
      )
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_economy_ledger_user_created"
        ON "economy_ledger" ("user_id", "created_at")
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_economy_ledger_status_created"
        ON "economy_ledger" ("status", "created_at")
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_economy_ledger_idempotency"
        ON "economy_ledger" ("idempotency_key")
        WHERE "idempotency_key" IS NOT NULL
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "mail_messages" (
        "id" bigserial PRIMARY KEY,
        "title" character varying(128) NOT NULL,
        "body" text NOT NULL,
        "sender_id" bigint,
        "audience" jsonb NOT NULL DEFAULT '{"type":"all"}'::jsonb,
        "reward" jsonb,
        "status" character varying(16) NOT NULL DEFAULT 'draft',
        "scheduled_at" timestamptz,
        "expires_at" timestamptz,
        "created_by" bigint,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_mail_messages_status"
          CHECK ("status" IN ('draft', 'scheduled', 'sent', 'cancelled'))
      )
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_mail_messages_status_scheduled"
        ON "mail_messages" ("status", "scheduled_at")
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "mail_deliveries" (
        "id" bigserial PRIMARY KEY,
        "mail_id" bigint NOT NULL,
        "user_id" bigint NOT NULL,
        "read_at" timestamptz,
        "claimed_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_mail_deliveries_mail_user" UNIQUE ("mail_id", "user_id")
      )
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_mail_deliveries_user_created"
        ON "mail_deliveries" ("user_id", "created_at")
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "announcements" (
        "id" bigserial PRIMARY KEY,
        "title" character varying(128) NOT NULL,
        "body" text NOT NULL,
        "platforms" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "start_at" timestamptz NOT NULL DEFAULT now(),
        "end_at" timestamptz,
        "status" character varying(16) NOT NULL DEFAULT 'draft',
        "created_by" bigint,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_announcements_status"
          CHECK ("status" IN ('draft', 'published', 'archived'))
      )
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_announcements_status_start"
        ON "announcements" ("status", "start_at")
    `)

    for (const [code, name] of [
      ['user.mail', '发送游戏内邮件'],
      ['announcement.read', '查看公告'],
      ['announcement.manage', '管理公告'],
    ] as Array<[string, string]>) {
      await queryRunner.query(
        `INSERT INTO "admin_permissions" ("code", "name")
         VALUES ($1, $2)
         ON CONFLICT ("code") DO UPDATE SET "name" = EXCLUDED."name"`,
        [code, name],
      )
    }
    await queryRunner.query(`
      INSERT INTO "admin_role_permissions" ("role_id", "permission_code")
      SELECT r."id", p."code"
      FROM "admin_roles" r
      JOIN (VALUES ('user_operator', 'user.mail'),
                   ('content_operator', 'announcement.read'),
                   ('content_operator', 'announcement.manage'),
                   ('support', 'announcement.read'),
                   ('analyst', 'announcement.read')) AS p(role_code, code)
        ON p.role_code = r."code"
      ON CONFLICT DO NOTHING
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "announcements"')
    await queryRunner.query('DROP TABLE IF EXISTS "mail_deliveries"')
    await queryRunner.query('DROP TABLE IF EXISTS "mail_messages"')
    await queryRunner.query('DROP TABLE IF EXISTS "economy_ledger"')
    await queryRunner.query(
      `DELETE FROM "admin_role_permissions"
       WHERE "permission_code" IN ('user.mail', 'announcement.read', 'announcement.manage')`,
    )
    await queryRunner.query(
      `DELETE FROM "admin_permissions"
       WHERE "code" IN ('user.mail', 'announcement.read', 'announcement.manage')`,
    )
  }
}
