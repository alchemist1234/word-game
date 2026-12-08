import { MigrationInterface, QueryRunner } from 'typeorm'

/** 挑战排名的理论上限不受 smallint 约束，历史 rank 改为 int。 */
export class ExpandHistoryRank1700000000018 implements MigrationInterface {
  name = 'ExpandHistoryRank1700000000018'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "game_history" ALTER COLUMN "rank" TYPE integer`,
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "game_history" ALTER COLUMN "rank" TYPE smallint`,
    )
  }
}
