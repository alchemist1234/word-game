import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * 每个命名空间最多一条 published 配置：作为应用层归档逻辑之外的最后一道完整性保障。
 * 运行时按版本号升序加载，即使历史数据异常也以最大版本为准。
 */
export class ConfigPublishedUnique1700000000011 implements MigrationInterface {
  name = 'ConfigPublishedUnique1700000000011'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_config_versions_ns_published"
        ON "config_versions" ("namespace")
        WHERE "status" = 'published'
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "uq_config_versions_ns_published"')
  }
}
