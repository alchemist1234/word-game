import { MigrationInterface, QueryRunner } from 'typeorm'

const ROLE_SEEDS: Array<[code: string, name: string, description: string]> = [
  ['super_admin', '超级管理员', '全部权限，含管理员/角色/安全策略'],
  ['reviewer', '审核员', '收词审核、词库下架、敏感词'],
  ['analyst', '分析员', '全模块只读 + 数据导出'],
  ['user_operator', '用户运营', '用户查询/封禁/改名/强制下线'],
  ['economy_operator', '经济运营', '经济查询/调整，大额需复核'],
  ['content_operator', '内容运营', '配置/活动/兑换码'],
  ['support', '客服', '举报/工单/用户只读'],
]

const PERMISSION_SEEDS: Array<[code: string, name: string]> = [
  ['dashboard.read', '查看看板'],
  ['word_apply.read', '查看收词申请'],
  ['word_apply.review', '审核收词申请'],
  ['dictionary.read', '查看词库'],
  ['dictionary.refresh', '重建词库缓存'],
  ['dictionary.review', '审核词条变更'],
  ['dictionary.disable', '下架/替换词条'],
  ['sensitive_word.read', '查看敏感词'],
  ['sensitive_word.write', '维护敏感词'],
  ['sensitive_word.refresh', '重建敏感词索引'],
  ['user.read', '查看用户'],
  ['user.ban', '封禁/解封用户'],
  ['user.nickname', '修改用户昵称'],
  ['user.force_logout', '强制用户下线'],
  ['economy.read', '查看经济数据'],
  ['economy.adjust', '调整货币/体力'],
  ['economy.approve_large', '复核大额调整'],
  ['config.read', '查看配置'],
  ['config.edit', '编辑配置草稿'],
  ['config.publish', '发布配置'],
  ['config.rollback', '回滚配置'],
  ['activity.read', '查看活动'],
  ['activity.manage', '管理活动'],
  ['redeem.manage', '管理兑换码'],
  ['shop.read', '查看商店'],
  ['shop.manage', '管理商店'],
  ['order.read', '查看订单'],
  ['order.refund', '订单退款'],
  ['report.read', '查看举报'],
  ['report.handle', '处理举报'],
  ['ticket.read', '查看工单'],
  ['ticket.handle', '处理工单'],
  ['analytics.read', '查看分析数据'],
  ['analytics.export', '导出分析数据'],
  ['admin.manage', '管理管理员账号'],
  ['role.manage', '管理角色与权限'],
  ['security.manage', '管理安全策略'],
  ['audit.read', '查看审计日志'],
]

const ROLE_PERMISSIONS: Record<string, string[]> = {
  reviewer: [
    'dashboard.read',
    'word_apply.read',
    'word_apply.review',
    'dictionary.read',
    'dictionary.disable',
    'sensitive_word.read',
    'sensitive_word.write',
    'sensitive_word.refresh',
    'audit.read',
  ],
  analyst: [
    'dashboard.read',
    'word_apply.read',
    'dictionary.read',
    'sensitive_word.read',
    'audit.read',
    'user.read',
    'economy.read',
    'config.read',
    'activity.read',
    'shop.read',
    'order.read',
    'report.read',
    'ticket.read',
    'analytics.read',
    'analytics.export',
  ],
  user_operator: [
    'dashboard.read',
    'user.read',
    'user.ban',
    'user.nickname',
    'user.force_logout',
  ],
  economy_operator: [
    'dashboard.read',
    'user.read',
    'economy.read',
    'economy.adjust',
    'audit.read',
  ],
  content_operator: [
    'dashboard.read',
    'dictionary.read',
    'config.read',
    'config.edit',
    'config.publish',
    'config.rollback',
    'activity.read',
    'activity.manage',
    'redeem.manage',
  ],
  support: [
    'dashboard.read',
    'user.read',
    'report.read',
    'report.handle',
    'ticket.read',
    'ticket.handle',
  ],
}

const ROLE_CODES = ROLE_SEEDS.map(([code]) => `'${code}'`).join(', ')

/**
 * 运营管理端 P1 第一批：细粒度 RBAC + MFA（对齐技术设计 §14.2/§14.3）
 * - RBAC 四表（roles/permissions/role_permissions/user_roles）+ admin_mfa
 * - 按 P0 三角色回填 admin_user_roles，并按 P1 内置角色补齐权限映射
 * - admin_users.role 保留为兼容字段，CHECK 扩充到 P1 内置角色
 */
export class AdminRbacAndMfa1700000000008 implements MigrationInterface {
  name = 'AdminRbacAndMfa1700000000008'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "admin_roles" (
        "id" bigserial PRIMARY KEY,
        "code" character varying(32) NOT NULL,
        "name" character varying(64) NOT NULL,
        "description" character varying(255),
        "builtin" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_admin_roles_code"
        ON "admin_roles" ("code")
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "admin_permissions" (
        "code" character varying(64) PRIMARY KEY,
        "name" character varying(64) NOT NULL,
        "description" character varying(255),
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "admin_role_permissions" (
        "role_id" bigint NOT NULL,
        "permission_code" character varying(64) NOT NULL,
        CONSTRAINT "PK_admin_role_permissions" PRIMARY KEY ("role_id", "permission_code")
      )
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_admin_role_permissions_permission"
        ON "admin_role_permissions" ("permission_code")
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "admin_user_roles" (
        "admin_id" bigint NOT NULL,
        "role_id" bigint NOT NULL,
        CONSTRAINT "PK_admin_user_roles" PRIMARY KEY ("admin_id", "role_id")
      )
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_admin_user_roles_role"
        ON "admin_user_roles" ("role_id")
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "admin_mfa" (
        "admin_id" bigint PRIMARY KEY,
        "secret_encrypted" text NOT NULL,
        "recovery_codes_hashed" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "enabled_at" timestamptz,
        "last_used_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `)

    for (const [code, name] of PERMISSION_SEEDS) {
      await queryRunner.query(
        `INSERT INTO "admin_permissions" ("code", "name")
         VALUES ($1, $2)
         ON CONFLICT ("code") DO UPDATE SET "name" = EXCLUDED."name"`,
        [code, name],
      )
    }

    for (const [code, name, description] of ROLE_SEEDS) {
      await queryRunner.query(
        `INSERT INTO "admin_roles" ("code", "name", "description", "builtin")
         VALUES ($1, $2, $3, true)
         ON CONFLICT ("code") DO UPDATE
           SET "name" = EXCLUDED."name",
               "description" = EXCLUDED."description",
               "builtin" = true`,
        [code, name, description],
      )
    }

    // super_admin 拥有全部权限点
    await queryRunner.query(`
      INSERT INTO "admin_role_permissions" ("role_id", "permission_code")
      SELECT r."id", p."code" FROM "admin_roles" r
      CROSS JOIN "admin_permissions" p
      WHERE r."code" = 'super_admin'
      ON CONFLICT DO NOTHING
    `)

    for (const [roleCode, permissions] of Object.entries(ROLE_PERMISSIONS)) {
      for (const permission of permissions) {
        await queryRunner.query(
          `INSERT INTO "admin_role_permissions" ("role_id", "permission_code")
           SELECT r."id", $2 FROM "admin_roles" r WHERE r."code" = $1
           ON CONFLICT DO NOTHING`,
          [roleCode, permission],
        )
      }
    }

    // 回填：P0 管理员按 legacy role 赋予对应 RBAC 角色
    await queryRunner.query(`
      INSERT INTO "admin_user_roles" ("admin_id", "role_id")
      SELECT u."id", r."id"
      FROM "admin_users" u
      JOIN "admin_roles" r ON r."code" = u."role"
      ON CONFLICT DO NOTHING
    `)

    await queryRunner.query(`
      ALTER TABLE "admin_users" DROP CONSTRAINT IF EXISTS "CHK_admin_users_role"
    `)
    await queryRunner.query(`
      ALTER TABLE "admin_users"
        ADD CONSTRAINT "CHK_admin_users_role"
        CHECK ("role" IN (${ROLE_CODES}))
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "admin_users" DROP CONSTRAINT IF EXISTS "CHK_admin_users_role"
    `)
    await queryRunner.query(`
      ALTER TABLE "admin_users"
        ADD CONSTRAINT "CHK_admin_users_role"
        CHECK ("role" IN ('super_admin', 'reviewer', 'analyst'))
    `)
    await queryRunner.query('DROP TABLE IF EXISTS "admin_mfa"')
    await queryRunner.query('DROP TABLE IF EXISTS "admin_user_roles"')
    await queryRunner.query('DROP TABLE IF EXISTS "admin_role_permissions"')
    await queryRunner.query('DROP TABLE IF EXISTS "admin_permissions"')
    await queryRunner.query('DROP TABLE IF EXISTS "admin_roles"')
  }
}
