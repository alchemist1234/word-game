import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { CellPos, FoundWord, GamePhase, Rarity } from '../core/types'
import { describeStartError } from '../core/startError'
import {
  fetchGrid,
  endGame as endGameApi,
  startLevel as startLevelApi,
  submitLevel as submitLevelApi,
  createChallenge as createChallengeApi,
  submitDailyRequest,
  submitChallengeRequest,
  submitWord as submitWordHttp,
  fetchEconomy,
  fetchRankMe,
  type SubmitWordResponse,
  type Battle4pPlayerView,
} from '../api'
import { connectSocket, sendWs, isWsConnected, type WsMessage } from '../api/socket'

const GAME_DURATION = 90
/** 词库最长 6 字（与服务端 MAX_WORD_LENGTH 一致）：划词超过上限不再追加，避免提交非法 payload */
const MAX_WORD_CHARS = 6

let timerId: ReturnType<typeof setInterval> | null = null
let requestSequence = 0
/** 自增的开局序号：resetState/abandon 会作废在途的开局请求，避免人已离开还启动计时 */
let startSequence = 0
/** 失败路径提示的自动消失计时（模块级：一个页面同时只有一个 store 实例） */
let failureTimer: ReturnType<typeof setTimeout> | null = null
/** 正确提词绿色路径的自动消失计时 */
let successTimer: ReturnType<typeof setTimeout> | null = null
let cooldownTimer: ReturnType<typeof setInterval> | null = null
const SUCCESS_HIGHLIGHT_MS = 800
const COOLDOWN_TICK_MS = 100

interface PendingWord {
  requestId: string
  word: string
  cells: CellPos[]
  sid: string
}

export const useGameStore = defineStore('game', () => {
  const phase = ref<GamePhase>('idle')
  const settling = ref(false)
  const matchSessionId = ref<string>('')
  const grid = ref<string[][]>([])
  const selectedCells = ref<CellPos[]>([])
  const foundWords = ref<FoundWord[]>([])
  const score = ref(0)
  const timeLeft = ref(GAME_DURATION)
  const lastFeedback = ref<'success' | 'fail' | 'duplicate' | null>(null)
  /** 服务端要求等待的剩余毫秒数（连续猜错冷却/提交节流） */
  const cooldownLeft = ref(0)
  const cooldownLabel = ref('冷却')
  const lastFloatScore = ref<number | null>(null)
  const lastFoundRarity = ref<string | null>(null)
  // 迭代9-1：本局未收录词（not_in_dict 去重记录，供结算页申请收录）
  const invalidAttempts = ref<Array<{ word: string; cells: CellPos[] }>>([])
  const invalidCounts = ref<Record<string, number>>({})
  const lastFailWord = ref<string | null>(null)
  const lastFailReason = ref<string | null>(null)
  const appliedWords = ref<string[]>([])
  // 划词失败提示：短暂显示失败词与红色路径，不阻塞下一次划词
  const failureNotice = ref<{ word: string; reason: string } | null>(null)
  const failedCells = ref<CellPos[]>([])
  // 本次正确提词的路径：短暂绿色高亮（不做常驻已找到标记）
  const successCells = ref<CellPos[]>([])
  // 开局失败态（与游戏内 WS errorMsg 区分）
  const startError = ref<string | null>(null)
  const startErrorRetryable = ref(true)
  // 闯关结算奖励（P0-4）
  const rewardCoins = ref(0)
  const staminaRefunded = ref(0)
  const firstClear = ref(false)
  const newUnlocked = ref<string[]>([])

  /** 迭代9-1：记录一次未收录失败，同一词提交满2次才列入申请视野 */
  function trackInvalidAttempt(word: string, cells: CellPos[]) {
    const count = (invalidCounts.value[word] ?? 0) + 1
    invalidCounts.value[word] = count
    if (count >= 2 && !invalidAttempts.value.some((a) => a.word === word)) {
      invalidAttempts.value.push({ word, cells })
    }
  }
  function isInvalidListed(word: string): boolean {
    return invalidAttempts.value.some((a) => a.word === word)
  }

  /** 清掉“失败词/红色路径”的临时显示，不清理用于申请收录的 lastFailWord。 */
  function clearFailureDisplay() {
    if (failureTimer) {
      clearTimeout(failureTimer)
      failureTimer = null
    }
    failureNotice.value = null
    failedCells.value = []
  }

  /** 清掉正确提词的绿色路径（独立计时，避免被其他反馈的清理提前打断）。 */
  function clearSuccessHighlight() {
    if (successTimer) {
      clearTimeout(successTimer)
      successTimer = null
    }
    successCells.value = []
  }

  function clearCooldown() {
    if (cooldownTimer) {
      clearInterval(cooldownTimer)
      cooldownTimer = null
    }
    cooldownLeft.value = 0
    cooldownLabel.value = '冷却'
  }

  function setCooldown(ms: number, label = '冷却') {
    if (!Number.isFinite(ms) || ms <= 0) return
    selectedCells.value = []
    cooldownLabel.value = label
    const deadline = Date.now() + Math.ceil(ms)
    const update = (): void => {
      cooldownLeft.value = Math.max(0, deadline - Date.now())
      if (cooldownLeft.value <= 0) clearCooldown()
    }
    update()
    if (cooldownTimer) clearInterval(cooldownTimer)
    cooldownTimer = setInterval(update, COOLDOWN_TICK_MS)
  }

  /**
   * 记录一次失败尝试。
   * - lastFailWord/lastFailReason 供“申请收录”等长生命周期入口使用；
   * - failureNotice/failedCells 只短暂显示，若玩家已经开始了下一次选择则不打扰。
   */
  function setFailure(
    word: string,
    reason: string,
    cells: CellPos[],
    force = false,
  ) {
    lastFailWord.value = word
    lastFailReason.value = reason
    if (!force && selectedCells.value.length > 0) return
    if (failureTimer) clearTimeout(failureTimer)
    failureNotice.value = { word, reason }
    failedCells.value = cells
    failureTimer = setTimeout(() => {
      failureTimer = null
      failureNotice.value = null
      failedCells.value = []
    }, 1600)
  }

  function setStartError(message: string, retryable = true) {
    startError.value = message
    startErrorRetryable.value = retryable
    phase.value = 'idle'
    loading.value = false
  }

  function clearStartError() {
    startError.value = null
    startErrorRetryable.value = true
  }
  const loading = ref(false)
  const errorMsg = ref<string | null>(null)
  const settlementError = ref<string | null>(null)
  const potentialCount = ref(0)
  // 闯关模式
  const levelMode = ref(false)
  const levelId = ref<string>('')
  const levelTitle = ref<string>('')
  const objective = ref<{ type: string; target?: number; score?: number; char?: string } | null>(null)
  const levelStarThresholds = ref<number[]>([])
  const lastStars = ref(0)
  const canNext = ref(false)
  const nextLevelId = ref<string | null>(null)
  const perfect = ref(false)
  const perfectBonus = ref(0)
  const unfoundWords = ref<Array<{ word: string; rarity: string }>>([])
  const isBossLevel = ref(false)
  const levelMercy = ref(false)
  // 每日/好友挑战模式（迭代7）
  const dailyMode = ref(false)
  const dailyDate = ref('')
  const dailyAttemptsLeft = ref(0)
  const dailyBest = ref<number | null>(null)
  const challengeMode = ref(false)
  const challengeId = ref('')
  const challengeChallenger = ref<{ nickname: string; score: number } | null>(null)
  const challengeResult = ref<{
    beat: boolean
    myScore: number
    challengerScore: number
    challengerNickname: string
    rank: number
  } | null>(null)
  // 对战模式（迭代6：实时 1v1）
  const matchMode = ref(false)
  const matchId = ref('')
  const mySid = ref('')
  const opponent = ref<{
    nickname: string
    rankTier: number
    score: number
  } | null>(null)
  const matchRemaining = ref(0)
  const matchPhase = ref<'idle' | 'queuing' | 'countdown' | 'playing' | 'finished'>('idle')
  const matchEnd = ref<{
    winnerUserId: number | null
    /** 己方是否获胜（以服务端判定为准） */
    won: boolean
    /** 是否有认输/断线判负 */
    forfeit: boolean
    /** 判负原因：主动认输 abandon / 断线超时 disconnect */
    forfeitReason: 'abandon' | 'disconnect' | null
    /** 对方是否判负（己方视角） */
    opponentForfeit: boolean
    my: MatchPlayerView
    opponent: MatchPlayerView
  } | null>(null)
  const wsConnected = ref(false)
  const opponentDelta = ref<{ delta: number; total: number } | null>(null)
  // 迭代8a：经济与段位
  const economy = ref<{ coins: number; diamonds: number; stamina: number; maxStamina: number; nextRecoverAt: string | null; rankTier: number; rankScore: number } | null>(null)
  const rankInfo = ref<{ rankTier: number; rankScore: number; wins: number; losses: number; winRate: number; season: string } | null>(null)
  // 迭代8a：4人混战
  const battle4pMode = ref(false)
  const battle4pPlayers = ref<Array<Battle4pPlayerView & { score: number; rank: number }>>([])
  const battle4pRemaining = ref(0)
  const battle4pPhase = ref<'idle' | 'queuing' | 'countdown' | 'playing' | 'finished'>('idle')
  interface Battle4pRankEntry {
    userId: number
    nickname?: string
    score: number
    rank: number
  }
  const battle4pEnd = ref<{ myRank: number; won: boolean; ranks: Battle4pRankEntry[] } | null>(null)
  const freezeUntil = ref<number | null>(null)

  interface MatchPlayerView {
    score: number
    rareCount: number
    foundWords: Array<{ word: string; score: number; rarity: string }>
  }
  interface MatchStartData {
    matchId: string
    grid: string[][]
    size: number
    duration: number
    mySid: string
    opponent: { nickname: string; rankTier: number }
  }

  /** 同一局的晚到广播不能重置；不同局仅在上一局已结束时允许切换。 */
  function canApplyMatchStart(nextMatchId: string, is4p = false): boolean {
    const currentPhase = is4p ? battle4pPhase.value : matchPhase.value
    // 跨模式：另一模式正在进行时拒绝切换。
    if (
      is4p &&
      !battle4pMode.value &&
      matchMode.value &&
      (matchPhase.value === 'countdown' || matchPhase.value === 'playing')
    ) {
      return false
    }
    if (
      !is4p &&
      battle4pMode.value &&
      (battle4pPhase.value === 'countdown' || battle4pPhase.value === 'playing')
    ) {
      return false
    }
    // 同一局的晚到广播：本地已进入该局流程（非 idle）时不再重置。
    if (nextMatchId && matchId.value === nextMatchId && currentPhase !== 'idle') {
      return false
    }
    return (
      !matchMode.value ||
      currentPhase === 'finished' ||
      currentPhase === 'idle'
    )
  }

  /** 应用对战开局数据（WS match_start 广播或轮询 matched 兜底） */
  function applyMatchStartData(d: MatchStartData) {
    if (!canApplyMatchStart(d.matchId, false)) return
    matchMode.value = true
    matchId.value = d.matchId
    mySid.value = d.mySid
    matchSessionId.value = d.mySid
    grid.value = d.grid
    score.value = 0
    foundWords.value = []
    matchRemaining.value = d.duration
    matchPhase.value = 'countdown'
    phase.value = 'playing'
    opponent.value = { ...d.opponent, score: 0 }
  }
  // WebSocket 提词待匹配队列（按 requestId 关联，避免乱序响应错配）
  const pendingWords = ref<PendingWord[]>([])

  const currentWord = computed(() => {
    if (grid.value.length === 0) return ''
    return selectedCells.value.map((c) => grid.value[c.row][c.col]).join('')
  })

  function clearTimer() {
    if (timerId !== null) {
      clearInterval(timerId)
      timerId = null
    }
  }

  function resetState() {
    startSequence += 1
    selectedCells.value = []
    foundWords.value = []
    score.value = 0
    timeLeft.value = GAME_DURATION
    lastFeedback.value = null
    lastFloatScore.value = null
    lastFoundRarity.value = null
    clearSuccessHighlight()
    clearCooldown()
    errorMsg.value = null
    settlementError.value = null
    settling.value = false
    potentialCount.value = 0
    lastStars.value = 0
    levelStarThresholds.value = []
    perfect.value = false
    perfectBonus.value = 0
    unfoundWords.value = []
    pendingWords.value = []
    isBossLevel.value = false
    levelMercy.value = false
    invalidAttempts.value = []
    invalidCounts.value = {}
    lastFailWord.value = null
    lastFailReason.value = null
    appliedWords.value = []
    freezeUntil.value = null
    clearFailureDisplay()
    startError.value = null
    startErrorRetryable.value = true
    rewardCoins.value = 0
    staminaRefunded.value = 0
    firstClear.value = false
    newUnlocked.value = []
  }

  function clearDailyChallengeState() {
    dailyMode.value = false
    dailyDate.value = ''
    dailyAttemptsLeft.value = 0
    dailyBest.value = null
  }
  function clearChallengeStateInternal() {
    challengeMode.value = false
    challengeId.value = ''
    challengeChallenger.value = null
    challengeResult.value = null
  }

  /** 自由模式：开始新一局 */
  async function startGame() {
    clearTimer()
    resetState()
    clearDailyChallengeState()
    clearChallengeStateInternal()
    levelMode.value = false
    levelId.value = ''
    objective.value = null
    grid.value = []
    matchSessionId.value = ''
    clearStartError()
    loading.value = true
    phase.value = 'playing'
    const seq = startSequence
    try {
      const res = await fetchGrid(5, 'standard')
      if (seq !== startSequence) return
      matchSessionId.value = res.matchSessionId
      grid.value = res.grid
      timeLeft.value = res.duration
      timerId = setInterval(tick, 1000)
    } catch (e) {
      if (seq !== startSequence) return
      console.error('fetchGrid failed', e)
      grid.value = []
      matchSessionId.value = ''
      const info = describeStartError(e, '网格加载失败，请重试')
      setStartError(info.message, info.retryable)
    } finally {
      if (seq === startSequence) loading.value = false
    }
  }

  /** 闯关模式：开始关卡 */
  async function startLevel(id: string) {
    clearTimer()
    resetState()
    clearDailyChallengeState()
    clearChallengeStateInternal()
    levelMode.value = true
    levelId.value = id
    canNext.value = false
    nextLevelId.value = null
    grid.value = []
    matchSessionId.value = ''
    clearStartError()
    loading.value = true
    phase.value = 'playing'
    const seq = startSequence
    try {
      const res = await startLevelApi(id)
      if (seq !== startSequence) return
      matchSessionId.value = res.matchSessionId
      grid.value = res.grid
      timeLeft.value = res.duration
      objective.value = res.objective
      levelStarThresholds.value = res.starThresholds ?? []
      levelMercy.value = res.mercy ?? false
      levelTitle.value = res.title
      isBossLevel.value = res.boss ?? false
      timerId = setInterval(tick, 1000)
    } catch (e) {
      if (seq !== startSequence) return
      console.error('startLevel failed', e)
      grid.value = []
      matchSessionId.value = ''
      const info = describeStartError(e, '关卡加载失败，请重试')
      setStartError(info.message, info.retryable)
    } finally {
      if (seq === startSequence) loading.value = false
    }
  }

  /** 每日挑战：用服务端返回直接开局（迭代7） */
  function startDaily(res: { matchSessionId: string; grid: string[][]; duration: number; date: string }) {
    clearTimer()
    resetState()
    clearChallengeStateInternal()
    levelMode.value = false
    levelId.value = ''
    objective.value = null
    dailyMode.value = true
    dailyDate.value = res.date
    matchSessionId.value = res.matchSessionId
    grid.value = res.grid
    timeLeft.value = res.duration
    clearStartError()
    phase.value = 'playing'
    timerId = setInterval(tick, 1000)
  }

  /** 好友挑战：用服务端返回直接开局（迭代7） */
  function startChallenge(res: { matchSessionId: string; grid: string[][]; duration: number; challengeId: string; challenger: { nickname: string; score: number } }) {
    clearTimer()
    resetState()
    clearDailyChallengeState()
    levelMode.value = false
    levelId.value = ''
    objective.value = null
    challengeMode.value = true
    challengeId.value = res.challengeId
    challengeChallenger.value = res.challenger
    matchSessionId.value = res.matchSessionId
    grid.value = res.grid
    timeLeft.value = res.duration
    clearStartError()
    phase.value = 'playing'
    timerId = setInterval(tick, 1000)
  }

  async function createChallenge(): Promise<string> {
    const sid = matchSessionId.value
    if (!sid) throw new Error('无会话')
    const res = await createChallengeApi(sid)
    return res.challengeId
  }

  function tick() {
    if (phase.value !== 'playing') return
    if (freezeUntil.value !== null && Date.now() < freezeUntil.value) return
    if (freezeUntil.value !== null && Date.now() >= freezeUntil.value) freezeUntil.value = null
    timeLeft.value--
    if (timeLeft.value <= 0) {
      endGame()
    }
  }

  function setFreeze(seconds: number) {
    freezeUntil.value = Date.now() + seconds * 1000
  }

  function selectCell(cell: CellPos) {
    if (phase.value !== 'playing' || settling.value || cooldownLeft.value > 0) return
    // 新一次划词立即收起上一次的红色失败路径
    clearFailureDisplay()
    // 词库只收录 2-6 字词：满 6 字后忽略后续格子，划词不会长到提交非法数据
    if (selectedCells.value.length >= MAX_WORD_CHARS) return
    selectedCells.value.push(cell)
  }

  function retreat() {
    if (phase.value !== 'playing' || settling.value) return
    selectedCells.value.pop()
  }

  function clearSelection() {
    selectedCells.value = []
  }

  function isFoundWord(word: string): boolean {
    return foundWords.value.some((item) => item.word === word)
  }

  /**
   * 重排道具：服务端会换网格并清空 found 集合，客户端必须同步，
   * 否则后续提词按旧盘校验、本地判重也会误拦。
   */
  function applyShuffleGrid(nextGrid: string[][]): boolean {
    if (!Array.isArray(nextGrid) || nextGrid.length === 0) return false
    if (nextGrid.length !== grid.value.length) return false
    grid.value = nextGrid
    foundWords.value = []
    selectedCells.value = []
    clearSuccessHighlight()
    clearFailureDisplay()
    return true
  }

  /** WebSocket 提词：优先 WS，WS 未连接/超时回退 HTTP，保证每日/好友等同体验 */
  async function submitSelection() {
    if (phase.value !== 'playing' || settling.value) return
    if (cooldownLeft.value > 0) return
    const cells = [...selectedCells.value]
    const word = currentWord.value
    selectedCells.value = []

    if (cells.length < 2) return

    // 新一轮提交：清掉上一轮失败入口和失败路径
    lastFailWord.value = null
    lastFailReason.value = null
    clearFailureDisplay()

    // 本地判重：已找到的词不再发请求，立即给出反馈
    if (isFoundWord(word)) {
      lastFeedback.value = 'duplicate'
      setFailure(word, 'duplicate', cells, true)
      return
    }

    // 记录待匹配的词（requestId 让乱序响应仍能准确归属）
    const requestId = `${Date.now()}-${++requestSequence}`
    const sid = matchSessionId.value
    pendingWords.value.push({ requestId, word, cells, sid })
    if (isWsConnected()) {
      // cells 压缩为 [[r,c],...] 省字节
      sendWs('submit_word', {
        sid: matchSessionId.value,
        word,
        cells: cells.map((c) => [c.row, c.col]),
        requestId,
      })
      // 超时兜底：1.5s 内未收到 word_result 则回退 HTTP，保证有反馈
      setTimeout(async () => {
        const pending = pendingWords.value.find((item) => item.requestId === requestId)
        if (!pending) return
        try {
          const res = await submitWordHttp(pending.sid, pending.word, pending.cells)
          handleWordResult({ ...res, requestId })
        } catch {
          pendingWords.value = pendingWords.value.filter((item) => item.requestId !== requestId)
          lastFeedback.value = 'fail'
          setFailure(pending.word, 'request_failed', pending.cells)
        }
      }, 1500)
    } else {
      try {
        const res = await submitWordHttp(sid, word, cells)
        handleWordResult({ ...res, requestId })
      } catch {
        pendingWords.value = pendingWords.value.filter((item) => item.requestId !== requestId)
        lastFeedback.value = 'fail'
        setFailure(word, 'request_failed', cells)
      }
    }
  }

  function processWordResponse(res: SubmitWordResponse, pending: PendingWord) {
    if (res.valid && res.score !== undefined) {
      clearCooldown()
      foundWords.value.push({
        word: pending.word,
        cells: pending.cells,
        score: res.score,
        rarity: (res.rarity ?? 'common') as Rarity,
      })
      score.value = res.totalScore ?? score.value + res.score
      lastFeedback.value = 'success'
      lastFloatScore.value = res.score
      lastFoundRarity.value = res.rarity ?? null
      clearSuccessHighlight()
      successCells.value = pending.cells
      successTimer = setTimeout(() => {
        successTimer = null
        successCells.value = []
      }, SUCCESS_HIGHLIGHT_MS)
      lastFailWord.value = null
      lastFailReason.value = null
      clearFailureDisplay()
      if (res.perfect) {
        perfect.value = true
        perfectBonus.value = res.perfectBonus ?? 0
        void endGame()
      }
    } else if (res.reason === 'duplicate') {
      lastFeedback.value = 'duplicate'
      setFailure(pending.word, 'duplicate', pending.cells)
    } else {
      lastFeedback.value = 'fail'
      const reason = res.reason ?? 'fail'
      lastFailWord.value = pending.word
      lastFailReason.value = reason
      if ((res.retryAfterMs ?? 0) > 0) {
        setCooldown(
          res.retryAfterMs as number,
          reason === 'too_fast' ? '过快' : '冷却',
        )
      }
      setFailure(pending.word, reason, pending.cells)
      if (res.reason === 'not_in_dict') {
        trackInvalidAttempt(pending.word, pending.cells)
      }
    }
  }

  /** 处理 WebSocket 返回的提词结果 */
  function handleWordResult(res: SubmitWordResponse) {
    const index = res.requestId
      ? pendingWords.value.findIndex((item) => item.requestId === res.requestId)
      : 0
    if (index < 0 || index >= pendingWords.value.length) return
    const [pending] = pendingWords.value.splice(index, 1)
    if (pending) processWordResponse(res, pending)
  }

  function applyMatchStart4pData(d: { matchId: string; grid: string[][]; size: number; duration: number; mySid: string; players: Battle4pPlayerView[] }) {
    if (!canApplyMatchStart(d.matchId, true)) return
    battle4pMode.value = true
    matchMode.value = true
    matchId.value = d.matchId
    mySid.value = d.mySid
    matchSessionId.value = d.mySid
    grid.value = d.grid
    score.value = 0
    foundWords.value = []
    battle4pRemaining.value = d.duration
    matchRemaining.value = d.duration
    battle4pPhase.value = 'countdown'
    matchPhase.value = 'countdown'
    phase.value = 'playing'
    battle4pPlayers.value = d.players.map(p => ({ ...p, score: 0, rank: 0 }))
  }

  /** WebSocket 消息分发 */
  function handleWsMessage(msg: WsMessage) {
    if (msg.event === 'error') {
      const d = msg.data as { requestId?: string; message?: string }
      if (d.requestId) {
        pendingWords.value = pendingWords.value.filter((item) => item.requestId !== d.requestId)
      }
      lastFeedback.value = 'fail'
      errorMsg.value = d.message ?? '提词失败，请重试'
      return
    }
    if (msg.event === 'match_error') {
      const d = msg.data as { matchId?: string; message?: string }
      errorMsg.value = d.message ?? '对局结算失败，请返回大厅重试'
      matchPhase.value = 'finished'
      phase.value = 'idle'
      matchRemaining.value = 0
      battle4pPhase.value = 'finished'
      battle4pRemaining.value = 0
      return
    }
    if (msg.event === 'word_result') {
      handleWordResult(msg.data as SubmitWordResponse)
      return
    }
    if (msg.event === 'match_start_4p') {
      applyMatchStart4pData(msg.data as { matchId: string; grid: string[][]; size: number; duration: number; mySid: string; players: Battle4pPlayerView[] })
      return
    }
    if (msg.event === 'match_tick_4p') {
      const d = msg.data as { remainingSec: number; myScore: number; players: Array<{ userId: number; score: number }>; ranks: Array<{ userId: number; score: number; rank: number }> }
      battle4pRemaining.value = d.remainingSec
      matchRemaining.value = d.remainingSec
      score.value = d.myScore
      phase.value = 'playing'
      battle4pPhase.value = 'playing'
      matchPhase.value = 'playing'
      if (d.ranks) {
        const rankMap = new Map(d.ranks.map(r => [r.userId, r.rank]))
        battle4pPlayers.value = battle4pPlayers.value.map(p => ({ ...p, score: d.players.find(x => x.userId === p.userId)?.score ?? p.score, rank: rankMap.get(p.userId) ?? p.rank }))
      }
      return
    }
    if (msg.event === 'match_end_4p') {
      const d = msg.data as { matchId: string; myRank: number; won: boolean; ranks: Battle4pRankEntry[]; my: unknown; winnerUserId: number }
      battle4pEnd.value = d
      battle4pPhase.value = 'finished'
      matchPhase.value = 'finished'
      phase.value = 'idle'
      battle4pRemaining.value = 0
      return
    }
    if (msg.event === 'match_restore_4p') {
      const d = msg.data as { matchId: string; remainingSec: number; myScore: number; grid: string[][]; size: number; mySid: string }
      battle4pMode.value = true
      matchMode.value = true
      matchId.value = d.matchId
      mySid.value = d.mySid
      matchSessionId.value = d.mySid
      grid.value = d.grid
      battle4pRemaining.value = d.remainingSec
      matchRemaining.value = d.remainingSec
      score.value = d.myScore
      battle4pPhase.value = 'playing'
      matchPhase.value = 'playing'
      phase.value = 'playing'
      return
    }
    if (msg.event === 'match_opponent_score_4p') {
      // 4人飘字复用 opponentDelta
      opponentDelta.value = msg.data as { delta: number; total: number }
      return
    }
    // 对战事件（迭代6）
    if (msg.event === 'match_start') {
      applyMatchStartData(msg.data as MatchStartData)
      return
    }
    if (msg.event === 'match_countdown') {
      matchPhase.value = 'countdown'
      return
    }
    if (msg.event === 'match_tick') {
      const d = msg.data as {
        remainingSec: number
        myScore: number
        opponentScore: number
      }
      matchRemaining.value = d.remainingSec
      score.value = d.myScore
      phase.value = 'playing'
      if (opponent.value) {
        opponent.value.score = d.opponentScore
      }
      matchPhase.value = 'playing'
      return
    }
    if (msg.event === 'match_opponent_score') {
      opponentDelta.value = msg.data as { delta: number; total: number }
      return
    }
    if (msg.event === 'match_restore') {
      const d = msg.data as {
        matchId: string
        remainingSec: number
        myScore: number
        opponentScore: number
        grid: string[][]
        size: number
        mySid: string
        opponent: { nickname: string; rankTier: number }
      }
      matchMode.value = true
      matchId.value = d.matchId
      mySid.value = d.mySid
      matchSessionId.value = d.mySid
      grid.value = d.grid
      matchRemaining.value = d.remainingSec
      score.value = d.myScore
      matchPhase.value = 'playing'
      phase.value = 'playing'
      opponent.value = { ...d.opponent, score: d.opponentScore }
      return
    }
    if (msg.event === 'match_end') {
      const data = msg.data as {
        winnerUserId: number | null
        won: boolean
        forfeit?: boolean
        forfeitReason?: 'abandon' | 'disconnect' | null
        opponentForfeit?: boolean
        my: MatchPlayerView
        opponent: MatchPlayerView
      }
      matchEnd.value = {
        winnerUserId: data.winnerUserId,
        won: data.won,
        forfeit: data.forfeit ?? false,
        forfeitReason: data.forfeitReason ?? null,
        opponentForfeit: data.opponentForfeit ?? false,
        my: data.my,
        opponent: data.opponent,
      }
      matchPhase.value = 'finished'
      phase.value = 'idle'
      matchRemaining.value = 0
      return
    }
    // pong / error: 无需特殊处理
  }

  /** 建立 WebSocket 连接（登录后调用） */
  function connectWs() {
    const token = uni.getStorageSync('token')
    if (token) {
      connectSocket(token, handleWsMessage, (connected) => {
        wsConnected.value = connected
        if (connected && matchMode.value && matchId.value && matchPhase.value !== 'finished') {
          sendWs('match_join', { matchId: matchId.value })
        }
        if (connected && battle4pMode.value && matchId.value && battle4pPhase.value !== 'finished') {
          sendWs('match_join', { matchId: matchId.value })
        }
      })
    }
  }

  /** 结束对局：闯关/每日/好友/自由 分流（迭代7） */
  async function endGame() {
    if (settling.value) return
    settling.value = true
    clearTimer()
    try {
      if (levelMode.value) {
        const res = await submitLevelApi(matchSessionId.value)
        score.value = res.score
        potentialCount.value = res.potentialCount
        lastStars.value = res.stars
        canNext.value = res.canNext
        nextLevelId.value = res.nextLevelId
        perfect.value = res.perfect
        perfectBonus.value = res.perfectBonus
        unfoundWords.value = res.unfoundWords
        firstClear.value = res.firstClear
        rewardCoins.value = res.rewardCoins
        staminaRefunded.value = res.staminaRefunded ?? 0
        newUnlocked.value = res.newUnlocked
        foundWords.value = res.foundWords.map((f) => ({
          word: f.word,
          cells: [],
          score: f.score,
          rarity: f.rarity as Rarity,
        }))
      } else if (dailyMode.value) {
        const res = await submitDailyRequest(matchSessionId.value)
        score.value = res.score
        potentialCount.value = 0
        dailyAttemptsLeft.value = res.attemptsLeft
        dailyBest.value = res.myBest
        foundWords.value = res.foundWords.map((f) => ({
          word: f.word,
          cells: [],
          score: f.score,
          rarity: f.rarity as Rarity,
        }))
      } else if (challengeMode.value && challengeId.value) {
        const res = await submitChallengeRequest(challengeId.value, matchSessionId.value)
        score.value = res.my.score
        foundWords.value = res.my.foundWords.map((f) => ({
          word: f.word,
          cells: [],
          score: f.score,
          rarity: f.rarity as Rarity,
        }))
        challengeResult.value = {
          beat: res.beat,
          myScore: res.my.score,
          challengerScore: res.challenger.score,
          challengerNickname: res.challenger.nickname,
          rank: res.rank,
        }
      } else {
        const res = await endGameApi(matchSessionId.value)
        score.value = res.score
        potentialCount.value = res.potentialCount
        perfect.value = res.perfect
        perfectBonus.value = res.perfectBonus
        unfoundWords.value = res.unfoundWords
        foundWords.value = res.foundWords.map((f) => ({
          word: f.word,
          cells: [],
          score: f.score,
          rarity: f.rarity as Rarity,
        }))
      }
      settlementError.value = null
      phase.value = 'finished'
    } catch (e) {
      console.error('endGame failed', e)
      settlementError.value = '结算失败，请检查网络后重试'
      phase.value = 'finished'
    } finally {
      settling.value = false
    }
  }

  /** 结算失败后重试；切回 idle 以让页面 watch 在成功时重新触发跳转。 */
  async function retrySettlement(): Promise<void> {
    if (settling.value) return
    phase.value = 'idle'
    await endGame()
  }

  function restart() {
    clearTimer()
    economy.value = null
    rankInfo.value = null
    phase.value = 'idle'
    matchSessionId.value = ''
    grid.value = []
    resetState()
    clearMatchState()
    clearBattle4pState()
    clearDailyChallengeState()
    clearChallengeStateInternal()
    levelMode.value = false
    levelId.value = ''
    objective.value = null
    levelTitle.value = ''
    canNext.value = false
    nextLevelId.value = null
    isBossLevel.value = false
  }

  /** 离开对局页清理：未结算时重置（再次进入重新开始），已结算保留数据给结算页 */
  function abandon() {
    if (settling.value) return
    clearTimer()
    const shouldClear =
      phase.value === 'playing' ||
      (phase.value === 'idle' && (matchMode.value || battle4pMode.value))
    if (shouldClear) {
      phase.value = 'idle'
      matchSessionId.value = ''
      grid.value = []
      resetState()
      clearMatchState()
      clearBattle4pState()
      clearDailyChallengeState()
      clearChallengeStateInternal()
      levelMode.value = false
      levelId.value = ''
      objective.value = null
      levelTitle.value = ''
      canNext.value = false
      nextLevelId.value = null
      isBossLevel.value = false
    }
  }

  function clearFeedback() {
    lastFeedback.value = null
    lastFloatScore.value = null
    lastFoundRarity.value = null
  }

  /** 迭代9-1：标记某词本局已申请（入口置灰） */
  function markWordApplied(word: string) {
    if (!appliedWords.value.includes(word)) appliedWords.value.push(word)
  }
  function hasWordApplied(word: string): boolean {
    return appliedWords.value.includes(word)
  }
  /** 清理对战状态（离开对战/重开时） */
  function clearMatchState() {
    matchMode.value = false
    matchId.value = ''
    mySid.value = ''
    opponent.value = null
    matchRemaining.value = 0
    matchPhase.value = 'idle'
    matchEnd.value = null
    opponentDelta.value = null
  }

  /** 对战结束/离开时清理（页面调用） */
  function resetMatch() {
    clearTimer()
    matchSessionId.value = ''
    grid.value = []
    foundWords.value = []
    score.value = 0
    clearSuccessHighlight()
    clearCooldown()
    clearMatchState()
    clearBattle4pState()
  }

  function clearBattle4pState() {
    battle4pMode.value = false
    battle4pPlayers.value = []
    battle4pRemaining.value = 0
    battle4pPhase.value = 'idle'
    battle4pEnd.value = null
    clearSuccessHighlight()
    clearCooldown()
  }

  async function refreshEconomy() {
    try {
      economy.value = await fetchEconomy()
    } catch (error: unknown) {
      console.warn('[store] refresh economy failed', error)
    }
  }
  async function refreshRank() {
    try {
      rankInfo.value = await fetchRankMe()
    } catch (error: unknown) {
      console.warn('[store] refresh rank failed', error)
    }
  }

  return {
    phase,
    settling,
    matchSessionId,
    grid,
    selectedCells,
    foundWords,
    score,
    timeLeft,
    lastFeedback,
    cooldownLeft,
    cooldownLabel,
    lastFloatScore,
    lastFoundRarity,
    invalidAttempts,
    lastFailWord,
    lastFailReason,
    appliedWords,
    isInvalidListed,
    failureNotice,
    failedCells,
    successCells,
    startError,
    startErrorRetryable,
    rewardCoins,
    staminaRefunded,
    firstClear,
    newUnlocked,
    setStartError,
    clearStartError,
    loading,
    errorMsg,
    settlementError,
    potentialCount,
    levelMode,
    levelId,
    levelTitle,
    objective,
    levelStarThresholds,
    lastStars,
    canNext,
    nextLevelId,
    perfect,
    perfectBonus,
    unfoundWords,
    isBossLevel,
    levelMercy,
    dailyMode,
    dailyDate,
    dailyAttemptsLeft,
    dailyBest,
    challengeMode,
    challengeId,
    challengeChallenger,
    challengeResult,
    matchMode,
    matchId,
    mySid,
    opponent,
    matchRemaining,
    matchPhase,
    matchEnd,
    wsConnected,
    opponentDelta,
    economy,
    rankInfo,
    battle4pMode,
    battle4pPlayers,
    battle4pRemaining,
    battle4pPhase,
    battle4pEnd,
    freezeUntil,
    currentWord,
    startGame,
    startLevel,
    startDaily,
    startChallenge,
    createChallenge,
    tick,
    selectCell,
    retreat,
    clearSelection,
    applyShuffleGrid,
    submitSelection,
    endGame,
    retrySettlement,
    restart,
    abandon,
    resetMatch,
    applyMatchStartData,
    applyMatchStart4pData,
    clearBattle4pState,
    clearFeedback,
    markWordApplied,
    hasWordApplied,
    refreshEconomy,
    refreshRank,
    connectWs,
    setFreeze,
  }
})
