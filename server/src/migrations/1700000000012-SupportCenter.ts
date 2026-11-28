import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * 运营管理端 P3 批次一：举报与客服工单（技术设计 §16.2）
 * - reports：玩家举报（用户/词/对局/其他）
 * - support_tickets + ticket_messages：客服工单与对话（含管理员内部备注）
 */
export class SupportCenter1700000000012 implements MigrationInterface {
  name = 'SupportCenter1700000000012'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "reports" (
        "id" bigserial PRIMARY KEY,
        "reporter_id" bigint NOT NULL,
        "target_type" character varying(16) NOT NULL,
        "target_id" character varying(64) NOT NULL,
        "reason" character varying(32) NOT NULL,
        "detail" text,
        "evidence" jsonb,
        "status" character varying(16) NOT NULL DEFAULT 'pending',
        "priority" character varying(8) NOT NULL DEFAULT 'normal',
        "assignee_id" bigint,
        "resolution_note" character varying(255),
        "resolved_by" bigint,
        "resolved_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_reports_status"
          CHECK ("status" IN ('pending', 'processing', 'resolved', 'rejected')),
        CONSTRAINT "CHK_reports_target_type"
          CHECK ("target_type" IN ('user', 'word', 'match', 'other')),
        CONSTRAINT "CHK_reports_priority"
          CHECK ("priority" IN ('low', 'normal', 'high'))
      )
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_reports_status_created"
        ON "reports" ("status", "created_at")
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_reports_reporter_created"
        ON "reports" ("reporter_id", "created_at")
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_reports_target"
        ON "reports" ("target_type", "target_id")
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "support_tickets" (
        "id" bigserial PRIMARY KEY,
        "user_id" bigint NOT NULL,
        "subject" character varying(128) NOT NULL,
        "category" character varying(32) NOT NULL,
        "status" character varying(16) NOT NULL DEFAULT 'open',
        "priority" character varying(8) NOT NULL DEFAULT 'normal',
        "assignee_id" bigint,
        "closed_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_support_tickets_status"
          CHECK ("status" IN ('open', 'processing', 'waiting_user', 'closed')),
        CONSTRAINT "CHK_support_tickets_priority"
          CHECK ("priority" IN ('low', 'normal', 'high'))
      )
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_support_tickets_status_updated"
        ON "support_tickets" ("status", "updated_at")
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_support_tickets_user_created"
        ON "support_tickets" ("user_id", "created_at")
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ticket_messages" (
        "id" bigserial PRIMARY KEY,
        "ticket_id" bigint NOT NULL,
        "sender_type" character varying(8) NOT NULL,
        "sender_id" bigint,
        "content" text NOT NULL,
        "attachments" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "internal" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_ticket_messages_sender"
          CHECK ("sender_type" IN ('user', 'admin', 'system'))
      )
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_ticket_messages_ticket_created"
        ON "ticket_messages" ("ticket_id", "created_at")
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "ticket_messages"')
    await queryRunner.query('DROP TABLE IF EXISTS "support_tickets"')
    await queryRunner.query('DROP TABLE IF EXISTS "reports"')
  }
}
