import { MigrationInterface, QueryRunner } from 'typeorm'

/** 体力兜底 cron 按 staminaUpdatedAt 扫描未满体力用户。 */
export class UserStaminaIndex1700000000005 implements MigrationInterface {
  name = 'UserStaminaIndex1700000000005'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_users_stamina_refill"
       ON "users" ("staminaUpdatedAt")
       WHERE "stamina" < 5`,
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "idx_users_stamina_refill"')
  }
}
