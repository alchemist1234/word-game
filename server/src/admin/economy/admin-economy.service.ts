import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, EntityManager } from 'typeorm'
import { EconomyLedgerEntity } from '../../economy/economy-ledger.entity'
import { EconomyLedgerService } from '../../economy/economy-ledger.service'
import { MAX_STAMINA } from '../../economy/economy.service'
import { AdminAuditService } from '../audit/admin-audit.service'
import { adminErrors } from '../common/admin-exception'
import {
  toPageResult,
  type AdminPageResult,
} from '../common/pagination.dto'
import type { AdminPrincipal } from '../common/admin-principal'
import type { AdminRequestAuditMeta } from '../common/request-meta'
import { config } from '../../common/config'
import type {
  AdjustEconomyDto,
  EconomyLedgerQueryDto,
} from './dto/admin-economy.dto'

export interface LedgerView {
  id: number
  userId: number
  nickname: string | null
  currency: string
  delta: number
  balanceBefore: number
  balanceAfter: number
  source: string
  reason: string
  referenceType: string | null
  referenceId: string | null
  operatorId: number | null
  operatorName: string | null
  idempotencyKey: string | null
  status: string
  approvedBy: number | null
  approvedByName: string | null
  approvedAt: Date | null
  createdAt: Date
}

interface LedgerRow {
  id: string
  userId: string
  nickname: string | null
  currency: string
  delta: number
  balanceBefore: number
  balanceAfter: number
  source: string
  reason: string
  referenceType: string | null
  referenceId: string | null
  operatorId: string | null
  operatorName: string | null
  idempotencyKey: string | null
  status: string
  approvedBy: string | null
  approvedByName: string | null
  approvedAt: Date | null
  createdAt: Date
}

interface CountRow {
  total: string | number
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  return Number.isFinite(parsed) ? parsed : null
}

function toView(row: LedgerRow): LedgerView {
  return {
    id: Number(row.id),
    userId: Number(row.userId),
    nickname: row.nickname,
    currency: row.currency,
    delta: row.delta,
    balanceBefore: row.balanceBefore,
    balanceAfter: row.balanceAfter,
    source: row.source,
    reason: row.reason,
    referenceType: row.referenceType,
    referenceId: row.referenceId,
    operatorId: toNumber(row.operatorId),
    operatorName: row.operatorName,
    idempotencyKey: row.idempotencyKey,
    status: row.status,
    approvedBy: toNumber(row.approvedBy),
    approvedByName: row.approvedByName,
    approvedAt: row.approvedAt,
    createdAt: row.createdAt,
  }
}

const LEDGER_SELECT = `SELECT l.id, l.user_id AS "userId", u.nickname,
  l.currency, l.delta, l.balance_before AS "balanceBefore",
  l.balance_after AS "balanceAfter", l.source, l.reason,
  l.reference_type AS "referenceType", l.reference_id AS "referenceId",
  l.operator_id AS "operatorId", o.username AS "operatorName",
  l.idempotency_key AS "idempotencyKey", l.status,
  l.approved_by AS "approvedBy", a.username AS "approvedByName",
  l.approved_at AS "approvedAt", l.created_at AS "createdAt"
  FROM economy_ledger l
  LEFT JOIN users u ON u.id = l.user_id
  LEFT JOIN admin_users o ON o.id = l.operator_id
  LEFT JOIN admin_users a ON a.id = l.approved_by`

/** 经济调整与流水（技术设计 §14.6）。大额调整进入 pending_approval，需另一位管理员复核。 */
@Injectable()
export class AdminEconomyService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ledgerService: EconomyLedgerService,
    private readonly auditService: AdminAuditService,
  ) {}

  async userLedger(
    userId: number,
    query: EconomyLedgerQueryDto,
  ): Promise<AdminPageResult<LedgerView>> {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 20
    const params: unknown[] = [userId]
    let condition = 'WHERE l.user_id = $1'
    if (query.currency) {
      params.push(query.currency)
      condition += ` AND l.currency = $${params.length}`
    }
    const rows = await this.dataSource.query<LedgerRow[]>(
      `${LEDGER_SELECT} ${condition}
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    )
    const totalRows = await this.dataSource.query<CountRow[]>(
      `SELECT COUNT(*)::int AS total FROM economy_ledger l ${condition}`,
      params,
    )
    if (rows.length === 0 && page === 1) {
      const users = await this.dataSource.query<Array<{ id: string }>>(
        `SELECT id FROM users WHERE id = $1`,
        [userId],
      )
      if (users.length === 0) throw adminErrors.playerNotFound()
    }
    return toPageResult(
      rows.map(toView),
      toNumber(totalRows[0]?.total) ?? 0,
      page,
      pageSize,
    )
  }

  async pending(query: { page?: number; pageSize?: number }): Promise<
    AdminPageResult<LedgerView>
  > {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 20
    const rows = await this.dataSource.query<LedgerRow[]>(
      `${LEDGER_SELECT}
       WHERE l.status = 'pending_approval'
       ORDER BY l.created_at ASC
       LIMIT $1 OFFSET $2`,
      [pageSize, (page - 1) * pageSize],
    )
    const totalRows = await this.dataSource.query<CountRow[]>(
      `SELECT COUNT(*)::int AS total FROM economy_ledger WHERE status = 'pending_approval'`,
    )
    return toPageResult(
      rows.map(toView),
      toNumber(totalRows[0]?.total) ?? 0,
      page,
      pageSize,
    )
  }

  async adjust(
    userId: number,
    dto: AdjustEconomyDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<LedgerView> {
    if (dto.idempotencyKey) {
      const existing = await this.findByIdempotencyKey(dto.idempotencyKey)
      if (existing) return this.loadView(Number(existing.id))
    }

    const threshold =
      config.economy.adminApproval[dto.currency] ?? Number.MAX_SAFE_INTEGER
    const needsApproval = Math.abs(dto.delta) > threshold

    let ledgerId: number
    try {
      ledgerId = await this.dataSource.transaction(async (manager) => {
        const balance = await this.lockBalance(manager, userId)
        if (!balance) throw adminErrors.playerNotFound()

        if (needsApproval) {
          const projected = balance[dto.currency] + dto.delta
          const repo = manager.getRepository(EconomyLedgerEntity)
          const entry = await repo.save(
            repo.create({
              userId,
              currency: dto.currency,
              delta: dto.delta,
              balanceBefore: balance[dto.currency],
              balanceAfter: projected,
              source: 'admin_adjust',
              reason: dto.reason.trim(),
              operatorId: principal.id,
              idempotencyKey: dto.idempotencyKey ?? null,
              status: 'pending_approval',
            }),
          )
          await this.auditService.log(manager, {
            adminId: principal.id,
            actorName: principal.username,
            action: 'economy.adjust_request',
            targetType: 'user',
            targetId: String(userId),
            after: {
              ledgerId: Number(entry.id),
              currency: dto.currency,
              delta: dto.delta,
              threshold,
              status: 'pending_approval',
            },
            note: dto.reason.trim(),
            ip: meta.ip,
            userAgent: meta.userAgent,
          })
          return Number(entry.id)
        }

        const result = await this.ledgerService.apply(manager, {
          userId,
          currency: dto.currency,
          delta: dto.delta,
          source: 'admin_adjust',
          reason: dto.reason.trim(),
          operatorId: principal.id,
          idempotencyKey: dto.idempotencyKey ?? null,
        })
        await this.auditService.log(manager, {
          adminId: principal.id,
          actorName: principal.username,
          action: 'economy.adjust',
          targetType: 'user',
          targetId: String(userId),
          after: {
            ledgerId: result.id,
            currency: dto.currency,
            delta: dto.delta,
            balanceBefore: result.balanceBefore,
            balanceAfter: result.balanceAfter,
          },
          note: dto.reason.trim(),
          ip: meta.ip,
          userAgent: meta.userAgent,
        })
        return result.id
      })
    } catch (error) {
      // 并发重试命中唯一键：返回已存在的流水
      if (dto.idempotencyKey) {
        const existing = await this.findByIdempotencyKey(dto.idempotencyKey)
        if (existing) return this.loadView(Number(existing.id))
      }
      throw error
    }
    return this.loadView(ledgerId)
  }

  async approve(
    ledgerId: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<LedgerView> {
    await this.dataSource.transaction(async (manager) => {
      const entry = await this.lockEntry(manager, ledgerId)
      if (entry.status === 'applied') return
      if (entry.status !== 'pending_approval') {
        throw adminErrors.economyAdjustmentNotPending()
      }
      if (entry.operatorId !== null && Number(entry.operatorId) === principal.id) {
        throw adminErrors.economySelfApproval()
      }
      const balance = await this.lockBalance(manager, Number(entry.userId))
      if (!balance) throw adminErrors.playerNotFound()
      const currency = entry.currency as AdjustEconomyDto['currency']
      const before = balance[currency]
      const after = before + entry.delta
      if (after < 0) {
        throw adminErrors.invalidInput('调整后余额不能为负')
      }
      if (currency === 'stamina' && after > MAX_STAMINA) {
        throw adminErrors.invalidInput(`体力不能超过 ${MAX_STAMINA}`)
      }
      await manager.query(`UPDATE users SET "${currency}" = $2 WHERE id = $1`, [
        entry.userId,
        after,
      ])
      entry.balanceBefore = before
      entry.balanceAfter = after
      entry.status = 'applied'
      entry.approvedBy = principal.id
      entry.approvedAt = new Date()
      await manager.getRepository(EconomyLedgerEntity).save(entry)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'economy.approve',
        targetType: 'user',
        targetId: String(entry.userId),
        before: { ledgerId, status: 'pending_approval' },
        after: {
          ledgerId,
          status: 'applied',
          currency,
          delta: entry.delta,
          balanceBefore: before,
          balanceAfter: after,
        },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    return this.loadView(ledgerId)
  }

  async reject(
    ledgerId: number,
    note: string | undefined,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<LedgerView> {
    await this.dataSource.transaction(async (manager) => {
      const entry = await this.lockEntry(manager, ledgerId)
      if (entry.status === 'rejected') return
      if (entry.status !== 'pending_approval') {
        throw adminErrors.economyAdjustmentNotPending()
      }
      entry.status = 'rejected'
      entry.approvedBy = principal.id
      entry.approvedAt = new Date()
      await manager.getRepository(EconomyLedgerEntity).save(entry)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'economy.reject',
        targetType: 'user',
        targetId: String(entry.userId),
        before: { ledgerId, status: 'pending_approval' },
        after: { ledgerId, status: 'rejected' },
        note: note?.trim() || null,
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    return this.loadView(ledgerId)
  }

  private async lockEntry(
    manager: EntityManager,
    id: number,
  ): Promise<EconomyLedgerEntity> {
    const entry = await manager
      .getRepository(EconomyLedgerEntity)
      .createQueryBuilder('l')
      .setLock('pessimistic_write')
      .where('l.id = :id', { id })
      .getOne()
    if (!entry) throw adminErrors.economyLedgerNotFound()
    return entry
  }

  private async lockBalance(
    manager: EntityManager,
    userId: number,
  ): Promise<{ coins: number; diamonds: number; stamina: number } | null> {
    const rows = await manager.query<
      Array<{ coins: number; diamonds: number; stamina: number }>
    >(`SELECT coins, diamonds, stamina FROM users WHERE id = $1 FOR UPDATE`, [
      userId,
    ])
    return rows[0] ?? null
  }

  private async findByIdempotencyKey(
    key: string,
  ): Promise<{ id: string | number } | null> {
    const rows = await this.dataSource.query<Array<{ id: string }>>(
      `SELECT id FROM economy_ledger WHERE idempotency_key = $1`,
      [key],
    )
    return rows[0] ?? null
  }

  private async loadView(id: number): Promise<LedgerView> {
    const rows = await this.dataSource.query<LedgerRow[]>(
      `${LEDGER_SELECT} WHERE l.id = $1`,
      [id],
    )
    const row = rows[0]
    if (!row) throw adminErrors.economyLedgerNotFound()
    return toView(row)
  }
}
