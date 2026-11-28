import { BadRequestException, Injectable } from '@nestjs/common'
import { EntityManager } from 'typeorm'
import { EconomyLedgerEntity } from './economy-ledger.entity'
import { MAX_STAMINA } from './economy.service'

export type LedgerCurrency = 'coins' | 'diamonds' | 'stamina'

export interface LedgerApplyInput {
  userId: number
  currency: LedgerCurrency
  delta: number
  source: string
  reason: string
  referenceType?: string | null
  referenceId?: string | null
  operatorId?: number | null
  idempotencyKey?: string | null
}

export interface LedgerApplyResult {
  id: number
  status: string
  balanceBefore: number
  balanceAfter: number
  idempotent: boolean
}

const COLUMN: Record<LedgerCurrency, string> = {
  coins: 'coins',
  diamonds: 'diamonds',
  stamina: 'stamina',
}

/**
 * 经济账本核心：余额变更 + 流水写入必须在同一事务内。
 * 余额行锁避免并发超扣；idempotency_key 唯一索引防重复入账。
 */
@Injectable()
export class EconomyLedgerService {
  async apply(
    manager: EntityManager,
    input: LedgerApplyInput,
  ): Promise<LedgerApplyResult> {
    const repo = manager.getRepository(EconomyLedgerEntity)
    if (input.idempotencyKey) {
      const existing = await repo.findOne({
        where: { idempotencyKey: input.idempotencyKey },
      })
      if (existing) {
        return {
          id: Number(existing.id),
          status: existing.status,
          balanceBefore: existing.balanceBefore,
          balanceAfter: existing.balanceAfter,
          idempotent: true,
        }
      }
    }

    const column = COLUMN[input.currency]
    const rows = await manager.query<
      Array<{ coins: number; diamonds: number; stamina: number }>
    >(
      `SELECT coins, diamonds, stamina FROM users WHERE id = $1 FOR UPDATE`,
      [input.userId],
    )
    if (rows.length === 0) {
      throw new BadRequestException({ code: 'USER_NOT_FOUND', message: '玩家不存在' })
    }
    const before = rows[0][input.currency]
    const after = before + input.delta
    if (after < 0) {
      throw new BadRequestException({
        code: 'INSUFFICIENT_BALANCE',
        message: '调整后余额不能为负',
      })
    }
    if (input.currency === 'stamina' && after > MAX_STAMINA) {
      throw new BadRequestException({
        code: 'STAMINA_LIMIT',
        message: `体力不能超过 ${MAX_STAMINA}`,
      })
    }

    await manager.query(
      `UPDATE users SET "${column}" = $2 WHERE id = $1`,
      [input.userId, after],
    )
    const saved = await repo.save(
      repo.create({
        userId: input.userId,
        currency: input.currency,
        delta: input.delta,
        balanceBefore: before,
        balanceAfter: after,
        source: input.source,
        reason: input.reason,
        referenceType: input.referenceType ?? null,
        referenceId: input.referenceId ?? null,
        operatorId: input.operatorId ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        status: 'applied',
      }),
    )
    return {
      id: Number(saved.id),
      status: saved.status,
      balanceBefore: before,
      balanceAfter: after,
      idempotent: false,
    }
  }
}
