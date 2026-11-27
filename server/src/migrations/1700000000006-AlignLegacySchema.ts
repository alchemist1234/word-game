import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * 历史 synchronize 库与 baseline migration 的收口：
 * - user_found_words 旧列 foundCount/firstFoundAt 重命名为实体使用的 snake_case
 * - 删除 baseline 重复创建的 *_initial 索引
 * - outbox 索引/默认值对齐实体
 */
export class AlignLegacySchema1700000000006 implements MigrationInterface {
  name = 'AlignLegacySchema1700000000006'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'user_found_words' AND column_name = 'foundCount'
        ) THEN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_name = 'user_found_words' AND column_name = 'found_count'
          ) THEN
            EXECUTE 'UPDATE "user_found_words" SET "found_count" = "foundCount"';
            EXECUTE 'ALTER TABLE "user_found_words" DROP COLUMN "foundCount"';
          ELSE
            EXECUTE 'ALTER TABLE "user_found_words" RENAME COLUMN "foundCount" TO "found_count"';
          END IF;
        END IF;
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'user_found_words' AND column_name = 'firstFoundAt'
        ) THEN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_name = 'user_found_words' AND column_name = 'first_found_at'
          ) THEN
            EXECUTE 'UPDATE "user_found_words" SET "first_found_at" = "firstFoundAt"';
            EXECUTE 'ALTER TABLE "user_found_words" DROP COLUMN "firstFoundAt"';
          ELSE
            EXECUTE 'ALTER TABLE "user_found_words" RENAME COLUMN "firstFoundAt" TO "first_found_at"';
          END IF;
        END IF;
      END $$;
    `)

    // outbox 先建立实体命名索引，再删除 baseline 旧名，避免无索引窗口。
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"')
    await queryRunner.query(
      'ALTER TABLE "outbox_events" ALTER COLUMN "id" SET DEFAULT uuid_generate_v4()',
    )
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "idx_outbox_pending" ON "outbox_events" ("processedAt", "availableAt")',
    )
    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS "uq_outbox_dedupe_key" ON "outbox_events" ("dedupeKey")',
    )

    const duplicateIndexes = [
      'idx_challenge_attempt_challenge_initial',
      'idx_challenge_attempt_user_initial',
      'uq_challenge_session_initial',
      'idx_daily_attempt_date_user_initial',
      'uq_daily_session_initial',
      'idx_dict_rarity_initial',
      'idx_dict_length_initial',
      'idx_gridpool_avail_initial',
      'idx_snapshot_type_period_initial',
      'uq_snapshot_period_user_initial',
      'idx_match_players_match_sid_initial',
      'idx_outbox_pending_initial',
      'uq_outbox_dedupe_key_initial',
      'idx_user_achievements_user_achievement_initial',
      'idx_userauth_platform_openid_initial',
      'idx_userfoundword_user_word_initial',
      'idx_user_items_user_item_initial',
      'idx_userprogress_user_level_initial',
      'idx_wordapply_user_initial',
      'idx_wordapply_word_initial',
      'idx_wordapply_word_user_initial',
      'idx_wordapply_word_user_p1',
    ]
    for (const index of duplicateIndexes) {
      await queryRunner.query(`DROP INDEX IF EXISTS "${index}"`)
    }
  }

  public async down(): Promise<void> {
    // 索引与列名的历史收口不自动回滚，避免再次产生两份结构。
  }
}
