import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * P1 关卡重排后，旧星级对应的是旧目标/旧棋盘，不能直接沿用。
 *
 * 处理方式：
 * - stars / bestScore 清零，让玩家按新课程重新打；
 * - completed 保持 true，避免旧关卡的首通金币被重复领取；
 * - chapterCurrent 归 1，管理端展示与新的星数进度一致。
 *
 * 这是不可逆的数据迁移；down 不恢复旧星级。
 */
export class ResetLevelProgress1700000000016 implements MigrationInterface {
  name = 'ResetLevelProgress1700000000016'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "user_progress"
      SET "stars" = 0,
          "bestScore" = 0,
          "completed" = true,
          "updatedAt" = now()
    `)
    await queryRunner.query(`
      UPDATE "users"
      SET "chapterCurrent" = 1
      WHERE "chapterCurrent" <> 1
    `)
  }

  public async down(): Promise<void> {
    // 旧星级无法还原；保留零星级，避免回滚后出现“旧进度重新生效”。
  }
}
