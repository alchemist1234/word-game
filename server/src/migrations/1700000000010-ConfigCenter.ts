import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * 运营管理端 P2 批次一：配置中心（技术设计 §15.2）
 * 版本化配置表；运行时以 status='published' 的最新版本为准，未发布会回退到文件默认值。
 */
export class ConfigCenter1700000000010 implements MigrationInterface {
  name = 'ConfigCenter1700000000010'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "config_versions" (
        "id" bigserial PRIMARY KEY,
        "namespace" character varying(32) NOT NULL,
        "version" integer NOT NULL,
        "status" character varying(16) NOT NULL DEFAULT 'draft',
        "payload" jsonb NOT NULL,
        "checksum" character varying(64) NOT NULL,
        "created_by" bigint,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "published_by" bigint,
        "published_at" timestamptz,
        "effective_at" timestamptz,
        "rollback_from" integer,
        "note" character varying(255),
        CONSTRAINT "CHK_config_versions_status"
          CHECK ("status" IN ('draft', 'published', 'archived'))
      )
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_config_versions_ns_version"
        ON "config_versions" ("namespace", "version")
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_config_versions_status"
        ON "config_versions" ("namespace", "status")
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "config_versions"')
  }
}
