import { MigrationInterface, QueryRunner } from 'typeorm'

/** 成就改为解锁即自动发奖，移除不再使用的领取状态列。 */
export class DropAchievementClaim1700000000004 implements MigrationInterface {
  name = 'DropAchievementClaim1700000000004'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 旧版本可能存在“已解锁但未领取”的行；删列前必须人工核对/补发，避免静默丢奖励。
    const rows = (await queryRunner.query(
      'SELECT COUNT(*)::int AS count FROM "user_achievements" WHERE "claimed" = false',
    )) as Array<{ count: number }>
    const pending = Number(rows[0]?.count ?? 0)
    if (pending > 0) {
      throw new Error(
        `user_achievements has ${pending} unlocked-but-unclaimed rows; compensate them before dropping claimed`,
      )
    }
    await queryRunner.query(
      'ALTER TABLE "user_achievements" DROP COLUMN IF EXISTS "claimed"',
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "user_achievements" ADD COLUMN IF NOT EXISTS "claimed" boolean NOT NULL DEFAULT false',
    )
  }
}
