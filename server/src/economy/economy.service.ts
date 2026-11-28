import { Injectable, Logger, BadRequestException, ForbiddenException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { EntityManager, Repository } from 'typeorm'
import { Interval } from '@nestjs/schedule'
import { UserEntity } from '../user/user.entity'

export const MAX_STAMINA = 5
const RECOVER_MS = 60 * 60 * 1000

@Injectable()
export class EconomyService {
  private readonly logger = new Logger(EconomyService.name)

  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {}

  private calcRefill(stamina: number, updatedAt: Date, nowMs: number) {
    const last = updatedAt ? new Date(updatedAt).getTime() : nowMs
    const elapsed = nowMs - last
    if (elapsed < RECOVER_MS || stamina >= MAX_STAMINA) return { refill: 0, nextAt: null as Date | null, newUpdatedAt: updatedAt }
    const hours = Math.floor(elapsed / RECOVER_MS)
    const refill = Math.min(MAX_STAMINA - stamina, hours)
    const newUpdatedAt = new Date(last + refill * RECOVER_MS)
    const nextAt = stamina + refill >= MAX_STAMINA ? null : new Date(newUpdatedAt.getTime() + RECOVER_MS)
    return { refill, nextAt, newUpdatedAt }
  }

  async getStamina(userId: number): Promise<{ stamina: number; max: number; nextRecoverAt: Date | null }> {
    const user = await this.userRepo.findOne({ where: { id: userId } })
    if (!user) throw new BadRequestException('用户不存在')
    const now = Date.now()
    const normalizedStamina = Math.min(MAX_STAMINA, Math.max(0, user.stamina))
    const { refill, nextAt, newUpdatedAt } = this.calcRefill(
      normalizedStamina,
      user.staminaUpdatedAt,
      now,
    )
    if (normalizedStamina !== user.stamina || refill > 0) {
      user.stamina = normalizedStamina + refill
      user.staminaUpdatedAt = newUpdatedAt!
      await this.userRepo.save(user)
    }
    let nextRecoverAt: Date | null = nextAt
    if (user.stamina < MAX_STAMINA && !nextRecoverAt) {
      const last = refill > 0 ? newUpdatedAt!.getTime() : new Date(user.staminaUpdatedAt).getTime()
      nextRecoverAt = new Date(last + RECOVER_MS)
    }
    if (user.stamina >= MAX_STAMINA) nextRecoverAt = null
    return { stamina: user.stamina, max: MAX_STAMINA, nextRecoverAt }
  }

  async getBalance(userId: number): Promise<{
    coins: number
    diamonds: number
    stamina: number
    maxStamina: number
    nextRecoverAt: Date | null
    staminaNextAt: Date | null
    rankTier: number
    rankScore: number
  }> {
    const staminaInfo = await this.getStamina(userId)
    const user = await this.userRepo.findOne({ where: { id: userId } })
    if (!user) throw new BadRequestException('用户不存在')
    return {
      coins: user.coins,
      diamonds: user.diamonds,
      stamina: staminaInfo.stamina,
      maxStamina: staminaInfo.max,
      nextRecoverAt: staminaInfo.nextRecoverAt,
      staminaNextAt: staminaInfo.nextRecoverAt,
      rankTier: user.rankTier,
      rankScore: user.rankScore,
    }
  }

  async consumeStamina(userId: number, amount = 1): Promise<void> {
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new BadRequestException('体力消耗数量不合法')
    }
    const info = await this.getStamina(userId)
    if (info.stamina < amount) {
      throw new ForbiddenException('STAMINA_EXHAUSTED')
    }
    const result = await this.userRepo
      .createQueryBuilder()
      .update(UserEntity)
      .set({
        stamina: () => `"stamina" - ${amount}`,
        // 消耗后重置恢复基线，避免下一次读取按旧的满体力时间戳立即回满。
        staminaUpdatedAt: new Date(),
      })
      .where('id = :userId AND "stamina" >= :amount', { userId, amount })
      .execute()
    if (result.affected !== 1) {
      throw new ForbiddenException('STAMINA_EXHAUSTED')
    }
  }

  async addStamina(userId: number, amount = 1): Promise<void> {
    if (!Number.isInteger(amount) || amount <= 0) return
    const user = await this.userRepo.findOne({ where: { id: userId } })
    if (!user) throw new BadRequestException('用户不存在')
    user.stamina = Math.min(MAX_STAMINA, Math.max(0, user.stamina) + amount)
    user.staminaUpdatedAt = new Date()
    await this.userRepo.save(user)
  }

  async addCoins(
    userId: number,
    amount: number,
    manager?: EntityManager,
  ): Promise<void> {
    if (!Number.isInteger(amount) || amount < 0) throw new BadRequestException('金币数量不合法')
    if (amount === 0) return
    await this.incrementCurrency(userId, 'coins', amount, manager)
  }

  async addDiamonds(
    userId: number,
    amount: number,
    manager?: EntityManager,
  ): Promise<void> {
    if (!Number.isInteger(amount) || amount < 0) throw new BadRequestException('钻石数量不合法')
    if (amount === 0) return
    await this.incrementCurrency(userId, 'diamonds', amount, manager)
  }

  private async incrementCurrency(
    userId: number,
    column: 'coins' | 'diamonds',
    amount: number,
    manager?: EntityManager,
  ): Promise<void> {
    if (manager) {
      await manager.increment(UserEntity, { id: userId }, column, amount)
      return
    }
    await this.userRepo.increment({ id: userId }, column, amount)
  }

  @Interval(5 * 60 * 1000)
  async cronRefill(): Promise<void> {
    // 与 calcRefill 同口径；分批更新避免一次锁住全部命中行。
    const batchSize = 500
    try {
      await this.userRepo.query(
        `UPDATE "users"
         SET "stamina" = LEAST(${MAX_STAMINA}, GREATEST(0, "stamina"))
         WHERE "stamina" < 0 OR "stamina" > ${MAX_STAMINA}`,
      )
      for (let batch = 0; batch < 20; batch += 1) {
        const rows = await this.userRepo.query<Array<Record<string, unknown>>>(
          `WITH eligible AS (
             SELECT
               id,
               LEAST(
                 GREATEST(${MAX_STAMINA} - "stamina", 0),
                 FLOOR(
                   EXTRACT(EPOCH FROM (NOW() - "staminaUpdatedAt")) * 1000 / ${RECOVER_MS}
                 )::int
               ) AS refill
             FROM "users"
             WHERE "stamina" < ${MAX_STAMINA}
               AND "staminaUpdatedAt" <= NOW() - (${RECOVER_MS} * INTERVAL '1 millisecond')
             ORDER BY "staminaUpdatedAt"
             LIMIT ${batchSize}
           )
           UPDATE "users" u SET
             "stamina" = LEAST(${MAX_STAMINA}, u."stamina" + e.refill),
             "staminaUpdatedAt" = LEAST(
               NOW(),
               u."staminaUpdatedAt" + (e.refill * ${RECOVER_MS} * INTERVAL '1 millisecond')
             )
           FROM eligible e
           WHERE u.id = e.id AND e.refill > 0
             AND u."stamina" < ${MAX_STAMINA}
             AND u."staminaUpdatedAt" <= NOW() - (${RECOVER_MS} * INTERVAL '1 millisecond')
           RETURNING 1`,
        )
        if (rows.length < batchSize) break
      }
    } catch (e) {
      this.logger.warn(`cronRefill failed: ${(e as Error).message}`)
    }
  }
}