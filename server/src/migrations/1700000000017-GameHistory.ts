import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * 玩家最近对局读模型。
 * - 每用户物理保留 30 条，接口最多展示最近 20 条；
 * - 全局保留 90 天，由 HistoryService 定时清理；
 * - source(s) 仍以 matches / attempts / settlements 为准，本表可重建。
 */
export class GameHistory1700000000017 implements MigrationInterface {
  name = 'GameHistory1700000000017'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "game_history" (
        "id" bigserial NOT NULL,
        "user_id" bigint NOT NULL,
        "kind" character varying(16) NOT NULL,
        "source_id" character varying(64) NOT NULL,
        "score" integer NOT NULL DEFAULT 0,
        "outcome" character varying(24) NOT NULL,
        "rank" smallint,
        "stars" smallint,
        "found_count" integer NOT NULL DEFAULT 0,
        "summary" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "ended_at" timestamptz NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_game_history" PRIMARY KEY ("id"),
        CONSTRAINT "uq_game_history_source"
          UNIQUE ("user_id", "kind", "source_id")
      )
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_game_history_user_ended"
        ON "game_history" ("user_id", "ended_at" DESC, "id" DESC)
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_game_history_ended"
        ON "game_history" ("ended_at")
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "game_history"`)
  }
}
