import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * 角色码宽度对齐 admin_roles.code(32)：
 * P1 内置的 economy_operator/content_operator 已占满 varchar(16)，无扩展余量。
 */
export class AdminRoleWidth1700000000009 implements MigrationInterface {
  name = 'AdminRoleWidth1700000000009'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "admin_users"
        ALTER COLUMN "role" TYPE character varying(32)
    `)
  }

  public async down(): Promise<void> {
    // 放宽列宽是向后兼容变更，回滚不缩窄（避免新角色数据导致失败）。
  }
}
