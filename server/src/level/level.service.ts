import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Inject,
  ForbiddenException,
  Logger,
} from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import Redis from 'ioredis'
import { GameService } from '../game/game.service'
import { UserProgressEntity } from '../user/user-progress.entity'
import { REDIS_TOKEN } from '../common/redis.module'
import { EconomyService } from '../economy/economy.service'
import { AchievementService } from '../achievement/achievement.service'
import { HistoryService } from '../history/history.service'
import { DictionaryService } from '../dictionary/dictionary.service'
import { generateGrid } from '../grid-gen/grid-gen'
import { v4 as uuidv4 } from 'uuid'
import type { GeneratedGrid } from '../grid-gen/types'
import levelsConfig from './levels.json'
import { ConfigRuntimeService } from '../config/config-runtime.service'
import {
  buildGridOptions,
  computeCapacity,
  staminaRefundForStars,
} from './level-rules'
import type { LevelConfig } from './level-types'
import {
  resolveStarThresholds,
  scaleStarsForMercy,
  starsFor,
  type StarThresholds,
} from './star-thresholds'

const DEFAULT_LEVELS = levelsConfig as LevelConfig[]
/** 体力返还去重键 TTL：覆盖结算缓存与会话重试窗口。 */
const STAMINA_REFUND_TTL_SECONDS = 3600
const FIRST_CLEAR_COINS_PER_STAR = 20
const MERCY_FAILURE_THRESHOLD = 3
const MERCY_FAILURE_TTL_SECONDS = 7 * 24 * 3600
const CHAPTER_TITLES: Record<number, string> = {
  1: '初识字海',
  2: '春夏秋冬',
  3: '诗词雅韵',
  4: '节气节日',
  5: '历史典故',
  6: '山川地理',
}

@Injectable()
export class LevelService {
  private readonly logger = new Logger(LevelService.name)

  constructor(
    private readonly gameService: GameService,
    @InjectRepository(UserProgressEntity)
    private readonly progressRepo: Repository<UserProgressEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
    private readonly economyService: EconomyService,
    private readonly achievementService: AchievementService,
    private readonly dictionaryService: DictionaryService,
    private readonly configRuntime: ConfigRuntimeService,
    private readonly historyService: HistoryService,
  ) {}

  /** 已发布关卡配置优先，未发布时使用文件默认值 */
  private get levels(): LevelConfig[] {
    return this.configRuntime.get('levels', DEFAULT_LEVELS)
  }

  /** 获取章节地图 + 进度 */
  async getChapters(userId: number): Promise<{
    chapters: Array<{
      chapter: number
      title: string
      unlocked: boolean
      levels: Array<{ id: string; title: string; stars: number; unlocked: boolean }>
    }>
  }> {
    const progress = await this.progressRepo.find({ where: { userId } })
    const progressMap = new Map(progress.map((p) => [p.levelId, p]))
    // 一次请求内复用同一份配置快照，避免运行中热更新造成新旧混算
    const levels = this.levels

    const chaptersMap = new Map<number, LevelConfig[]>()
    for (const l of levels) {
      if (!chaptersMap.has(l.chapter)) chaptersMap.set(l.chapter, [])
      chaptersMap.get(l.chapter)!.push(l)
    }

    const chapters = [...chaptersMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([ch, levels]) => {
        const prevChapterAllCleared =
          ch === 1 ||
          (chaptersMap
            .get(ch - 1)
            ?.every((l) => (progressMap.get(l.id)?.stars ?? 0) >= 1) ??
            false)
        return {
          chapter: ch,
          title: CHAPTER_TITLES[ch] ?? `第${ch}章`,
          unlocked: prevChapterAllCleared,
          levels: levels.map((l) => ({
            id: l.id,
            title: l.title,
            stars: progressMap.get(l.id)?.stars ?? 0,
            unlocked: this.isLevelUnlocked(
              l,
              levels,
              progressMap,
              prevChapterAllCleared,
            ),
            boss: !!l.boss,
          })),
        }
      })

    return { chapters }
  }

  private isLevelUnlocked(
    level: LevelConfig,
    levels: LevelConfig[],
    progressMap: Map<string, UserProgressEntity>,
    chapterUnlocked: boolean,
  ): boolean {
    if (!chapterUnlocked) return false
    if (level.level === 1) return true
    const prev = levels.find((l) => l.level === level.level - 1)
    if (!prev) return true
    return (progressMap.get(prev.id)?.stars ?? 0) >= 1
  }

  /** 开始关卡：生成满足星级容量的棋盘 + 会话加 levelId/objective/starThresholds */
  async startLevel(
    userId: number,
    levelId: string,
  ): Promise<{
    matchSessionId: string
    grid: string[][]
    size: number
    duration: number
    objective: LevelConfig['objective']
    stars: number[]
    starThresholds: StarThresholds
    capacity: number
    adjusted: boolean
    mercy: boolean
    title: string
    boss: boolean
  }> {
    const levels = this.levels
    const cfg = levels.find((l) => l.id === levelId)
    if (!cfg) throw new NotFoundException('关卡不存在')
    const progress = await this.progressRepo.find({ where: { userId } })
    const progressMap = new Map(progress.map((p) => [p.levelId, p]))
    const chapterLevels = levels.filter((l) => l.chapter === cfg.chapter)
    const chapterUnlocked =
      cfg.chapter === 1 ||
      levels.filter((l) => l.chapter === cfg.chapter - 1).every(
        (l) => (progressMap.get(l.id)?.stars ?? 0) >= 1,
      )
    if (
      !this.isLevelUnlocked(
        cfg,
        chapterLevels,
        progressMap,
        chapterUnlocked,
      )
    ) {
      throw new ForbiddenException('关卡尚未解锁')
    }
    await this.economyService.consumeStamina(userId, 1)
    try {
      const failures = await this.getLevelFailures(userId, cfg.id)
      const mercy = failures >= MERCY_FAILURE_THRESHOLD
      const baseStars = mercy ? scaleStarsForMercy(cfg.stars) : cfg.stars
      const { raw, capacity } = await this.buildLevelGrid(cfg)
      const resolved = resolveStarThresholds(baseStars, capacity)
      if (!resolved) {
        throw new BadRequestException('本关棋盘容量不足，请稍后重试')
      }
      const sess = await this.gameService.createSessionFromRaw(
        raw,
        userId,
        cfg.duration,
      )
      await this.redis.hset(`match_session:${sess.matchSessionId}`, {
        levelId,
        objective: JSON.stringify(cfg.objective),
        isLevelMode: '1',
        starThresholds: JSON.stringify(resolved.thresholds),
        levelCapacity: capacity.toString(),
        levelAdjusted: resolved.adjusted ? '1' : '0',
      })
      return {
        matchSessionId: sess.matchSessionId,
        grid: sess.grid,
        size: sess.size,
        duration: cfg.duration,
        objective: cfg.objective,
        stars: cfg.stars,
        starThresholds: resolved.thresholds,
        capacity,
        adjusted: resolved.adjusted,
        mercy,
        title: cfg.title,
        boss: !!cfg.boss,
      }
    } catch (error) {
      // 建局失败不吞掉体力，避免用户为系统故障付费。
      await this.economyService.addStamina(userId, 1).catch((refundError: unknown) => {
        this.logger.warn(`stamina refund failed: ${String(refundError)}`)
      })
      throw error
    }
  }

  /**
   * 生成满足硬约束与星级容量的棋盘；
   * 优先使用内存生成，避免网格池里的旧棋盘容量不足。
   */
  private async buildLevelGrid(cfg: LevelConfig): Promise<{
    raw: {
      id: string
      grid: string[][]
      targetWords: string[]
      potentialWords: string[]
      potentialCount: number
      size: number
    }
    capacity: number
  }> {
    const { words, trie } = await this.dictionaryService.loadAll()
    const options = buildGridOptions(cfg)
    const attempts =
      cfg.objective.type === 'specificWord'
        ? 8
        : cfg.objective.type === 'idiom'
          ? 4
          : 2
    let best: { generated: GeneratedGrid; capacity: number } | null = null
    for (let i = 0; i < attempts; i++) {
      let generated: GeneratedGrid
      try {
        generated = generateGrid(cfg.difficulty, words, trie, undefined, options)
      } catch (error) {
        this.logger.warn(
          `level ${cfg.id} grid generation failed: ${(error as Error).message}`,
        )
        continue
      }
      const capacity = computeCapacity(
        cfg.objective,
        generated.potentialWords,
        (word) => this.dictionaryService.findByWord(word),
      )
      if (!best || capacity > best.capacity) {
        best = { generated, capacity }
      }
      if (capacity >= cfg.stars[2]) break
    }
    if (!best) {
      throw new BadRequestException('本关暂无可用棋盘，请稍后重试')
    }
    const generated = best.generated
    return {
      raw: {
        id: `level-${cfg.id}-${uuidv4()}`,
        grid: generated.grid,
        targetWords: generated.targetWords,
        potentialWords: generated.potentialWords,
        potentialCount: generated.potentialCount,
        size: generated.size,
      },
      capacity: best.capacity,
    }
  }

  /** 提交关卡：结算 + 星级 + 进度 */
  async submitLevel(
    userId: number,
    matchSessionId: string,
  ): Promise<{
    score: number
    potentialCount: number
    foundWords: Array<{ word: string; score: number; rarity: string }>
    unfoundWords: Array<{ word: string; rarity: string }>
    perfect: boolean
    perfectBonus: number
    stars: number
    objectiveMet: boolean
    canNext: boolean
    nextLevelId: string | null
    newUnlocked: string[]
    firstClear: boolean
    rewardCoins: number
    /** 本次 3★ 返还的体力（0/1） */
    staminaRefunded: number
  }> {
    const session = await this.redis.hgetall(`match_session:${matchSessionId}`)
    if (!session?.levelId) {
      throw new BadRequestException('非闯关会话或会话已过期')
    }
    if (session.userId !== userId.toString()) {
      throw new ForbiddenException('会话不属于当前用户')
    }
    const levels = this.levels
    const cfg = levels.find((l) => l.id === session.levelId)
    if (!cfg) throw new NotFoundException('关卡配置不存在')

    const result = await this.gameService.endGame(userId, matchSessionId)
    const actualValue = this.calcActualValue(cfg.objective, result)
    const thresholds = this.readStarThresholds(session, cfg)
    const stars = starsFor(actualValue, thresholds)
    await this.recordLevelResult(userId, cfg.id, stars)
    let firstClear = false
    let rewardCoins = 0

    if (stars >= 1) {
      await this.dataSource.transaction(async (manager) => {
        // 同一用户同一关卡的首次通关奖励必须只发一次。
        await manager.query(
          'SELECT pg_advisory_xact_lock(hashtext($1)::bigint)',
          [`level:${userId}:${cfg.id}`],
        )
        const previous = await manager.findOne(UserProgressEntity, {
          where: { userId, levelId: cfg.id },
        })
        await this.upsertProgress(manager, userId, cfg.id, stars, result.score)
        if (!previous?.completed) {
          firstClear = true
          rewardCoins = stars * FIRST_CLEAR_COINS_PER_STAR
          await this.economyService.addCoins(userId, rewardCoins, manager)
        }
      })
    }
    const staminaRefunded = await this.refundStaminaOnce(
      userId,
      matchSessionId,
      stars,
    )
    await this.historyService.record({
      userId,
      kind: 'level',
      sourceId: matchSessionId,
      score: result.score,
      outcome: 'stars',
      stars,
      foundCount: result.foundWords.length,
      endedAt: new Date(),
      summary: {
        title: `${cfg.id} ${cfg.title}`,
        subtitle: cfg.boss
          ? 'Boss 关'
          : CHAPTER_TITLES[cfg.chapter] ?? `第${cfg.chapter}章`,
        levelId: cfg.id,
        objective: cfg.objective,
        foundWords: result.foundWords.map((word) => word.word),
      },
    })
    // 成就钩子（8b）
    try {
      if (stars >= 1) {
        await this.achievementService.check(userId, 'level_complete', { levelId: cfg.id })
      }
      if (result.foundWords.some((w) => w.rarity === 'idiom')) {
        await this.achievementService.check(userId, 'word_found', { rarity: 'idiom' })
      }
      await this.achievementService.check(userId, 'pokedex', {})
    } catch (error) {
      this.logger.warn(`level achievement check failed: ${(error as Error).message}`)
    }

    // 本关是否已通关：本次 ≥1 星，或历史已 ≥1 星（0 星不写进度，历史记录即通关）
    let maxStars = stars
    if (stars < 1) {
      const history = await this.progressRepo.findOne({
        where: { userId, levelId: cfg.id },
      })
      if (history) maxStars = Math.max(maxStars, history.stars)
    }
    const canNext = maxStars >= 1

    const nextLevel = levels.find(
      (l) => l.chapter === cfg.chapter && l.level === cfg.level + 1,
    )
    const nextLevelId = nextLevel ? nextLevel.id : null
    // 只有本次首次通关才把下一关视为“新解锁”；重打已通关关卡不重复提示。
    const newUnlocked: string[] =
      firstClear && nextLevelId ? [nextLevelId] : []

    return {
      score: result.score,
      potentialCount: result.potentialCount,
      perfect: result.perfect,
      perfectBonus: result.perfectBonus,
      foundWords: result.foundWords,
      unfoundWords: result.unfoundWords,
      stars,
      objectiveMet: stars >= 1,
      canNext,
      nextLevelId,
      newUnlocked,
      firstClear,
      rewardCoins,
      staminaRefunded,
    }
  }

  /** 3★ 返还 1 点体力；同一 matchSessionId 只返还一次，避免重试重复加体力。 */
  private async refundStaminaOnce(
    userId: number,
    matchSessionId: string,
    stars: number,
  ): Promise<number> {
    const amount = staminaRefundForStars(stars)
    if (amount <= 0) return 0
    const key = `level:stamina-refund:${matchSessionId}`
    try {
      const granted = await this.redis.set(
        key,
        '1',
        'EX',
        STAMINA_REFUND_TTL_SECONDS,
        'NX',
      )
      if (granted !== 'OK') return 0
      try {
        await this.economyService.addStamina(userId, amount)
        return amount
      } catch (error) {
        await this.redis.del(key)
        throw error
      }
    } catch (error) {
      this.logger.warn(
        `level stamina refund failed for ${userId}/${matchSessionId}: ${(error as Error).message}`,
      )
      return 0
    }
  }

  private calcActualValue(
    objective: LevelConfig['objective'],
    result: { score: number; foundWords: Array<{ word: string; rarity: string }> },
  ): number {
    switch (objective.type) {
      case 'score':
        return result.score
      case 'wordCount':
        return result.foundWords.length
      case 'idiom':
        return result.foundWords.filter((w) => w.rarity === 'idiom').length
      case 'timeLimit':
        return result.score
      case 'specificWord':
        return result.foundWords.filter((w) =>
          w.word.includes(objective.char ?? ''),
        ).length
      default:
        return 0
    }
  }

  private levelFailureKey(userId: number, levelId: string): string {
    return `level:fail:${userId}:${levelId}`
  }

  private async getLevelFailures(userId: number, levelId: string): Promise<number> {
    try {
      const raw = await this.redis.get(this.levelFailureKey(userId, levelId))
      const count = Number(raw)
      return Number.isFinite(count) && count > 0 ? count : 0
    } catch (error) {
      this.logger.warn(
        `level failure counter read failed: ${(error as Error).message}`,
      )
      return 0
    }
  }

  /** 0★ 累计，≥1★ 清零；Redis 故障只降级为无连败保护，不影响结算。 */
  private async recordLevelResult(
    userId: number,
    levelId: string,
    stars: number,
  ): Promise<void> {
    const key = this.levelFailureKey(userId, levelId)
    try {
      if (stars >= 1) {
        await this.redis.del(key)
        return
      }
      const count = await this.redis.incr(key)
      if (count === 1) {
        await this.redis.expire(key, MERCY_FAILURE_TTL_SECONDS)
      }
    } catch (error) {
      this.logger.warn(
        `level failure counter update failed: ${(error as Error).message}`,
      )
    }
  }

  /** 读开局时锁定的星级阈值；旧会话没有该字段时回退到配置。 */
  private readStarThresholds(
    session: Record<string, string>,
    cfg: LevelConfig,
  ): StarThresholds {
    const raw = session.starThresholds
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as unknown
        if (Array.isArray(parsed) && parsed.length === 3) {
          const [s1, s2, s3] = parsed
          if (
            typeof s1 === 'number' &&
            Number.isFinite(s1) &&
            typeof s2 === 'number' &&
            Number.isFinite(s2) &&
            typeof s3 === 'number' &&
            Number.isFinite(s3) &&
            s1 > 0 &&
            s1 < s2 &&
            s2 < s3
          ) {
            return [s1, s2, s3]
          }
        }
      } catch (error) {
        this.logger.warn(
          `invalid starThresholds for ${cfg.id}: ${(error as Error).message}`,
        )
      }
    }
    return [cfg.stars[0], cfg.stars[1], cfg.stars[2]]
  }

  private async upsertProgress(
    manager: EntityManager,
    userId: number,
    levelId: string,
    stars: number,
    score: number,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO user_progress (user_id, level_id, stars, "bestScore", completed, "updatedAt")
       VALUES ($1, $2, $3, $4, true, NOW())
       ON CONFLICT (user_id, level_id) DO UPDATE SET
         stars = GREATEST(user_progress.stars, EXCLUDED.stars),
         "bestScore" = GREATEST(user_progress."bestScore", EXCLUDED."bestScore"),
         completed = true,
         "updatedAt" = NOW()`,
      [userId, levelId, stars, score],
    )
  }
}
