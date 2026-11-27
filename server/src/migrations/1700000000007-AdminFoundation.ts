import { MigrationInterface, QueryRunner } from 'typeorm'

/** 敏感词初始种子（与 server/data/sensitive-words.json 保持一致；JSON 仅作备份） */
const SENSITIVE_WORD_SEEDS: Array<[word: string, category: string]> = [
  ['加微信', 'ad'],
  ['加qq', 'ad'],
  ['兼职刷单', 'ad'],
  ['色情', 'abuse'],
  ['赌博', 'violence'],
  ['博彩', 'violence'],
  ['诈骗', 'ad'],
  ['代开发票', 'ad'],
  ['裸聊', 'abuse'],
  ['办证', 'ad'],
  ['出售个人信息', 'ad'],
]

/**
 * 运营管理端 P0 基础表（对齐 doc/运营管理端-技术设计.md §4.5）
 * 1. 新建 admin_users / admin_audit_logs / sensitive_words
 * 2. word_applies 增加审核字段与证据快照
 * 3. 索引
 * 4. 敏感词种子（ON CONFLICT DO NOTHING）
 * 不创建默认管理员：由 `npm run admin:create` 一次性创建。
 */
export class AdminFoundation1700000000007 implements MigrationInterface {
  name = 'AdminFoundation1700000000007'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "admin_users" (
        "id" bigserial PRIMARY KEY,
        "username" character varying(32) NOT NULL,
        "password_hash" character varying(255) NOT NULL,
        "role" character varying(16) NOT NULL,
        "status" character varying(16) NOT NULL DEFAULT 'active',
        "display_name" character varying(64) NOT NULL,
        "token_version" integer NOT NULL DEFAULT 0,
        "last_login_at" timestamptz,
        "password_changed_at" timestamptz NOT NULL DEFAULT now(),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_admin_users_role"
          CHECK ("role" IN ('super_admin', 'reviewer', 'analyst')),
        CONSTRAINT "CHK_admin_users_status"
          CHECK ("status" IN ('active', 'disabled'))
      )
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_admin_users_username"
        ON "admin_users" ("username")
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_admin_users_status"
        ON "admin_users" ("status")
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "admin_audit_logs" (
        "id" bigserial PRIMARY KEY,
        "admin_id" bigint,
        "actor_name" character varying(32) NOT NULL,
        "action" character varying(64) NOT NULL,
        "target_type" character varying(32),
        "target_id" character varying(64),
        "before" jsonb,
        "after" jsonb,
        "note" character varying(255),
        "ip" character varying(64),
        "user_agent" character varying(255),
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_admin_audit_created"
        ON "admin_audit_logs" ("created_at")
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_admin_audit_admin_created"
        ON "admin_audit_logs" ("admin_id", "created_at")
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_admin_audit_target"
        ON "admin_audit_logs" ("target_type", "target_id")
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "sensitive_words" (
        "id" bigserial PRIMARY KEY,
        "word" character varying(32) NOT NULL,
        "category" character varying(32) NOT NULL DEFAULT 'other',
        "enabled" boolean NOT NULL DEFAULT true,
        "note" character varying(255),
        "created_by" bigint,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_sensitive_words_word"
        ON "sensitive_words" ("word")
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_sensitive_words_enabled"
        ON "sensitive_words" ("enabled")
    `)

    await queryRunner.query(`
      ALTER TABLE "word_applies"
        ADD COLUMN IF NOT EXISTS "reviewed_by" bigint,
        ADD COLUMN IF NOT EXISTS "reviewed_at" timestamptz,
        ADD COLUMN IF NOT EXISTS "review_note" character varying(255),
        ADD COLUMN IF NOT EXISTS "grid_snapshot" jsonb
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_wordapply_status_created"
        ON "word_applies" ("status", "created_at")
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_wordapply_word_created"
        ON "word_applies" ("word", "created_at")
    `)

    for (const [word, category] of SENSITIVE_WORD_SEEDS) {
      await queryRunner.query(
        `INSERT INTO "sensitive_words" ("word", "category")
         VALUES ($1, $2)
         ON CONFLICT ("word") DO NOTHING`,
        [word, category],
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 审计表删除属于不可逆操作，生产回滚需单独审批；此处仅回收 P0 结构。
    await queryRunner.query('DROP INDEX IF EXISTS "idx_wordapply_word_created"')
    await queryRunner.query('DROP INDEX IF EXISTS "idx_wordapply_status_created"')
    await queryRunner.query(`
      ALTER TABLE "word_applies"
        DROP COLUMN IF EXISTS "grid_snapshot",
        DROP COLUMN IF EXISTS "review_note",
        DROP COLUMN IF EXISTS "reviewed_at",
        DROP COLUMN IF EXISTS "reviewed_by"
    `)
    await queryRunner.query('DROP TABLE IF EXISTS "sensitive_words"')
    await queryRunner.query('DROP TABLE IF EXISTS "admin_audit_logs"')
    await queryRunner.query('DROP TABLE IF EXISTS "admin_users"')
  }
}
