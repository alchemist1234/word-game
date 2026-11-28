import { MigrationInterface, QueryRunner } from 'typeorm'

/** jsonb 默认值在不同 PG 会话下的文本表示不一致，统一由应用层显式写入 audience。 */
export class MailAudienceDefault1700000000015 implements MigrationInterface {
  name = 'MailAudienceDefault1700000000015'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "mail_messages" ALTER COLUMN "audience" DROP DEFAULT`,
    )
  }

  public async down(): Promise<void> {
    // 默认值由应用层保证，无需恢复。
  }
}
