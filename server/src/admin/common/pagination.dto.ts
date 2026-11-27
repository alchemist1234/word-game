import { Type } from 'class-transformer'
import { IsInt, IsOptional, Max, Min } from 'class-validator'

export const ADMIN_DEFAULT_PAGE_SIZE = 20
export const ADMIN_MAX_PAGE_SIZE = 100
/** 深分页上限：避免超大 offset 触发 SQL bigint 溢出/全表扫描 */
export const ADMIN_MAX_PAGE = 100000

/** 管理端分页入参（pageSize 上限 100） */
export class AdminPageQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ADMIN_MAX_PAGE)
  page: number = 1

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ADMIN_MAX_PAGE_SIZE)
  pageSize: number = ADMIN_DEFAULT_PAGE_SIZE
}

export interface AdminPageResult<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
}

export function toPageResult<T>(
  list: T[],
  total: number,
  page: number,
  pageSize: number,
): AdminPageResult<T> {
  return { list, total, page, pageSize }
}

/** LIKE 模糊查询转义：使用 ! 作为 ESCAPE，避免用户输入被当成通配符 */
export function escapeLike(value: string): string {
  return value.replace(/[!%_]/g, (matched) => `!${matched}`)
}

export function normalizeQueryText(value: string | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}
