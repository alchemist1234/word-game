import type { ExecutionContext } from '@nestjs/common'
import type { Reflector } from '@nestjs/core'
import { AdminPermissionsGuard } from './admin-permissions.guard'
import { AdminException } from './admin-exception'
import { permissionsForRole } from './admin-permissions'
import type { AdminPermission } from './admin-principal'

function makeContext(permissions: AdminPermission[]): ExecutionContext {
  return {
    getHandler: () => () => undefined,
    getClass: () => class TestController {},
    switchToHttp: () => ({
      getRequest: () => ({ admin: { permissions } }),
    }),
  } as unknown as ExecutionContext
}

function makeGuard(required: AdminPermission[] | undefined): AdminPermissionsGuard {
  const reflector = {
    getAllAndOverride: jest.fn(() => required),
  } as unknown as Reflector
  return new AdminPermissionsGuard(reflector)
}

describe('AdminPermissionsGuard', () => {
  it('allows requests without a permission requirement', () => {
    const guard = makeGuard(undefined)
    expect(guard.canActivate(makeContext([]))).toBe(true)
  })

  it('grants super_admin every permission', () => {
    const guard = makeGuard(['admin.manage'])
    expect(guard.canActivate(makeContext(permissionsForRole('super_admin')))).toBe(true)
  })

  it('grants reviewer review but not admin.manage', () => {
    const reviewer = permissionsForRole('reviewer')
    expect(makeGuard(['word_apply.review']).canActivate(makeContext(reviewer))).toBe(true)
    expect(() => makeGuard(['admin.manage']).canActivate(makeContext(reviewer))).toThrow(
      AdminException,
    )
  })

  it('limits analyst to read permissions', () => {
    const analyst = permissionsForRole('analyst')
    expect(makeGuard(['dashboard.read']).canActivate(makeContext(analyst))).toBe(true)
    expect(() => makeGuard(['word_apply.review']).canActivate(makeContext(analyst))).toThrow(
      AdminException,
    )
    expect(() => makeGuard(['dictionary.refresh']).canActivate(makeContext(analyst))).toThrow(
      AdminException,
    )
  })

  it('fails closed when no admin is attached to the request', () => {
    const context = {
      getHandler: () => () => undefined,
      getClass: () => class TestController {},
      switchToHttp: () => ({ getRequest: () => ({}) }),
    } as unknown as ExecutionContext
    expect(() => makeGuard(['audit.read']).canActivate(context)).toThrow(AdminException)
  })
})
