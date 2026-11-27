import type { Repository } from 'typeorm'
import { AdminRoleService } from './admin-role.service'
import type { AdminRoleEntity } from './admin-role.entity'
import type { AdminPermissionEntity } from './admin-permission.entity'
import type { AdminRolePermissionEntity } from './admin-role-permission.entity'
import type { AdminUserRoleEntity } from './admin-user-role.entity'
import { ADMIN_PERMISSIONS } from '../common/admin-principal'

function makeService(): {
  service: AdminRoleService
  repositories: {
    roles: { find: jest.Mock }
    permissions: { find: jest.Mock }
    rolePermissions: { find: jest.Mock }
    userRoles: { find: jest.Mock }
  }
} {
  const roles = {
    find: jest.fn(async () => [
      { id: '1', code: 'reviewer', name: '审核员', description: null, builtin: true },
      { id: '2', code: 'analyst', name: '分析员', description: null, builtin: true },
    ]),
  }
  const permissions = {
    find: jest.fn(async () => [
      { code: 'word_apply.review' },
      { code: 'word_apply.read' },
      { code: 'dashboard.read' },
      { code: 'unknown.not.in.catalog' },
    ]),
  }
  const rolePermissions = {
    find: jest.fn(async () => [
      { roleId: '1', permissionCode: 'word_apply.review' },
      { roleId: '1', permissionCode: 'word_apply.read' },
      { roleId: '2', permissionCode: 'dashboard.read' },
    ]),
  }
  const userRoles = {
    find: jest.fn(async () => [
      { adminId: '7', roleId: '1' },
      { adminId: '7', roleId: '2' },
    ]),
  }
  const service = new AdminRoleService(
    roles as unknown as Repository<AdminRoleEntity>,
    permissions as unknown as Repository<AdminPermissionEntity>,
    rolePermissions as unknown as Repository<AdminRolePermissionEntity>,
    userRoles as unknown as Repository<AdminUserRoleEntity>,
  )
  return { service, repositories: { roles, permissions, rolePermissions, userRoles } }
}

describe('AdminRoleService', () => {
  it('resolves the union of multiple RBAC roles', async () => {
    const { service } = makeService()
    await expect(service.refresh()).resolves.toBe(true)
    expect(service.roleCodesForAdmin(7)).toEqual(['reviewer', 'analyst'])
    expect(service.permissionsForAdmin(7, 'reviewer').sort()).toEqual([
      'dashboard.read',
      'word_apply.read',
      'word_apply.review',
    ])
  })

  it('falls back to the legacy role when the admin has no RBAC binding', async () => {
    const { service } = makeService()
    await service.refresh()
    expect(service.roleCodesForAdmin(99)).toEqual([])
    expect(service.permissionsForAdmin(99, 'analyst')).toContain('analytics.read')
    expect(service.permissionsForAdmin(99, 'analyst')).not.toContain('word_apply.review')
  })

  it('grants super_admin the whole catalog (future permissions included)', async () => {
    const { service, repositories } = makeService()
    repositories.roles.find.mockResolvedValueOnce([
      { id: '3', code: 'super_admin', name: '超管', description: null, builtin: true },
    ])
    repositories.rolePermissions.find.mockResolvedValueOnce([])
    repositories.userRoles.find.mockResolvedValueOnce([{ adminId: '9', roleId: '3' }])
    await service.refresh()
    expect(service.permissionsForAdmin(9, 'reviewer').sort()).toEqual(
      [...ADMIN_PERMISSIONS].sort(),
    )
  })

  it('fails closed when every bound role code is unknown', async () => {
    const { service, repositories } = makeService()
    repositories.roles.find.mockResolvedValueOnce([
      { id: '5', code: 'custom_role', name: '自定义', description: null, builtin: false },
    ])
    repositories.rolePermissions.find.mockResolvedValueOnce([
      { roleId: '5', permissionCode: 'dashboard.read' },
    ])
    repositories.userRoles.find.mockResolvedValueOnce([{ adminId: '8', roleId: '5' }])
    await service.refresh()
    expect(service.roleCodesForAdmin(8)).toEqual([])
    expect(service.permissionsForAdmin(8, 'super_admin')).toEqual([])
  })

  it('filters permissions outside the catalog', async () => {
    const { service, repositories } = makeService()
    repositories.rolePermissions.find.mockResolvedValueOnce([
      { roleId: '1', permissionCode: 'word_apply.review' },
      { roleId: '1', permissionCode: 'unknown.not.in.catalog' },
    ])
    await service.refresh()
    expect(service.findRole('reviewer')?.permissions).toEqual(['word_apply.review'])
  })

  it('lists builtin roles and supports lookup by code', async () => {
    const { service } = makeService()
    await service.refresh()
    expect(service.listRoles().map((role) => role.code)).toEqual(['reviewer', 'analyst'])
    expect(service.findRole('analyst')?.name).toBe('分析员')
    expect(service.findRole('missing')).toBeNull()
  })

  it('keeps the previous snapshot and reports failure on a reload error', async () => {
    const { service, repositories } = makeService()
    await service.refresh()
    repositories.roles.find.mockRejectedValueOnce(new Error('db down'))
    await expect(service.refresh()).resolves.toBe(false)
    expect(service.roleCodesForAdmin(7)).toEqual(['reviewer', 'analyst'])
  })
})
