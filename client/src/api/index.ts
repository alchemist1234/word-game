import type { CellPos } from '../core/types'

const BASE = '/api'

// token 管理（双端兼容 uni storage）
function getToken(): string {
  return uni.getStorageSync('token') || ''
}
function setToken(token: string): void {
  uni.setStorageSync('token', token)
}
function clearToken(): void {
  uni.removeStorageSync('token')
}

// 请求封装：自动带 Authorization + 401 跳登录
async function request(
  url: string,
  options: RequestInit = {},
): Promise<Response> {
  const token = getToken()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  }
  if (token) headers['Authorization'] = `Bearer ${token}`
  const res = await fetch(`${BASE}${url}`, { ...options, headers })
  if (res.status === 401) {
    clearToken()
    uni.$emit('auth:expired')
    uni.reLaunch({ url: '/pages/Login/index' })
    const error = new Error('未授权，请重新登录') as Error & { status?: number }
    error.status = 401
    throw error
  }
  return res
}

export { getToken, setToken, clearToken }

/** 统一解析 JSON 响应：带服务端 message/status 的错误，避免每个接口重复 if (!res.ok)。 */
export async function readJson<T = unknown>(
  res: Response,
  fallback: string,
): Promise<T> {
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as {
      message?: string | string[]
      code?: string
    } | null
    const raw = Array.isArray(data?.message)
      ? data?.message.join('；')
      : data?.message
    // 服务端部分异常以内部错误码作为 message，不直接展示给用户。
    const isErrorCode = !!raw && /^[A-Z][A-Z0-9_]*$/.test(raw)
    // 5xx 与明显技术文案（如 Internal server error）不展示给用户。
    const isTechnical =
      res.status >= 500 ||
      (!!raw && /internal|exception|error/i.test(raw))
    const error = new Error(
      raw && !isErrorCode && !isTechnical ? raw : fallback,
    ) as Error & {
      status?: number
      code?: string
    }
    error.status = res.status
    error.code = data?.code ?? (isErrorCode ? raw : undefined)
    throw error
  }
  return res.json().catch(() => {
    const error = new Error(fallback) as Error & { status?: number }
    error.status = res.status
    throw error
  }) as Promise<T>
}


// ===== Auth API =====
export async function login(
  platform: string,
  phone: string,
  code: string,
): Promise<{ token: string; user: { id: number; nickname: string; chapterCurrent: number } }> {
  const res = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ platform, phone, code }),
  })
  return readJson(res, '登录失败')
}

export async function sendSmsCode(phone: string): Promise<{ sent: boolean }> {
  const res = await request('/auth/sms-code', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  })
  return readJson<{ sent: boolean }>(res, '发送验证码失败')
}

// ===== Game API =====
export interface GridResponse {
  matchSessionId: string
  grid: string[][]
  size: number
  duration: number
}
export interface SubmitWordResponse {
  valid: boolean
  reason?: string
  retryAfterMs?: number
  score?: number
  rarity?: string
  totalScore?: number
  perfect?: boolean
  perfectBonus?: number
  remainingSec?: number
  requestId?: string
}

export interface EndGameResponse {
  score: number
  potentialCount: number
  perfect: boolean
  perfectBonus: number
  foundWords: Array<{ word: string; score: number; rarity: string }>
  unfoundWords: Array<{ word: string; rarity: string }>
}
export async function fetchGrid(
  size = 5,
  difficulty = 'standard',
): Promise<GridResponse> {
  const res = await request(`/game/grid?size=${size}&difficulty=${difficulty}`)
  return readJson(res, '获取网格失败')
}

export async function submitWord(
  matchSessionId: string,
  word: string,
  cells: CellPos[],
): Promise<SubmitWordResponse> {
  const res = await request('/game/word', {
    method: 'POST',
    body: JSON.stringify({ matchSessionId, word, cells }),
  })
  return readJson(res, '提词失败')
}

export async function endGame(matchSessionId: string): Promise<EndGameResponse> {
  const res = await request('/game/end', {
    method: 'POST',
    body: JSON.stringify({ matchSessionId }),
  })
  return readJson(res, '结算失败')
}

// ===== Level API =====
export interface LevelStartResponse {
  matchSessionId: string
  grid: string[][]
  size: number
  duration: number
  objective: { type: string; target?: number; score?: number; char?: string }
  stars: number[]
  /** 服务端锁定的 [1★,2★,3★] 阈值；旧服务端可能没有 */
  starThresholds?: number[]
  /** 本局棋盘对当前目标的可达上限 */
  capacity?: number
  /** 3★ 是否因棋盘容量下调 */
  adjusted?: boolean
  /** 连败保护（连续 0★ 后目标下调） */
  mercy?: boolean
  title: string
  boss?: boolean
}
export interface LevelSubmitResponse extends EndGameResponse {
  stars: number
  objectiveMet: boolean
  canNext: boolean
  nextLevelId: string | null
  newUnlocked: string[]
  /** 本次是否为该关首次通关（只有首次通关发金币） */
  firstClear: boolean
  /** 本次首次通关获得的 coins；非首通为 0 */
  rewardCoins: number
  /** 本次 3★ 返还的体力（0/1） */
  staminaRefunded?: number
}
export interface ChaptersResponse {
  chapters: Array<{
    chapter: number
    title: string
    unlocked: boolean
    levels: Array<{ id: string; title: string; stars: number; unlocked: boolean; boss?: boolean }>
  }>
}

export async function fetchChapters(): Promise<ChaptersResponse> {
  const res = await request('/level/chapters')
  return readJson(res, '获取章节失败')
}

export async function startLevel(levelId: string): Promise<LevelStartResponse> {
  const res = await request('/level/start', {
    method: 'POST',
    body: JSON.stringify({ levelId }),
  })
  return readJson(res, '开始关卡失败')
}

export async function submitLevel(
  matchSessionId: string,
): Promise<LevelSubmitResponse> {
  const res = await request('/level/submit', {
    method: 'POST',
    body: JSON.stringify({ matchSessionId }),
  })
  return readJson(res, '提交关卡失败')
}

// ===== Pokedex API (8b: 分组/释义/称号) =====
export interface PokedexResponse {
  words: Array<{ word: string; rarity: string; foundCount: number; firstFoundAt: string; meaning?: string | null; tags?: string[]; length?: number }>
  total: number
  collected: number
  filtered: number
  page: number
  pageSize: number
  hasMore: boolean
  groups?: Array<{ key: string; count: number; words: PokedexResponse['words'] }>
}

export async function fetchPokedex(query?: {
  groupBy?: string
  rarity?: string
  tag?: string
  page?: number
  pageSize?: number
}): Promise<PokedexResponse> {
  const qs = new URLSearchParams()
  if (query?.groupBy) qs.set('groupBy', query.groupBy)
  if (query?.rarity) qs.set('rarity', query.rarity)
  if (query?.tag) qs.set('tag', query.tag)
  if (query?.page !== undefined && query.page !== null) {
    qs.set('page', String(query.page))
  }
  if (query?.pageSize !== undefined && query.pageSize !== null) {
    qs.set('pageSize', String(query.pageSize))
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  const res = await request(`/pokedex${suffix}`)
  return readJson(res, '获取图鉴失败')
}

export async function fetchPokedexTitles(): Promise<{ collected: number; titles: Array<{ threshold: number; title: string; unlocked: boolean }> }> {
  const res = await request('/pokedex/titles')
  return readJson(res, '获取称号失败')
}

// ===== Match API（迭代6：实时 1v1 对战，迭代8：4人混战） =====
export interface Battle4pPlayerView {
  userId: number
  nickname: string
  rankTier: number
  isMe: boolean
}

export interface MatchQueueResponse {
  status: 'queued' | 'matched' | 'timeout'
  matchId?: string
  elapsedSec?: number
  progress?: { joined: number; total: number }
  grid?: string[][]
  size?: number
  duration?: number
  mySid?: string
  opponent?: { nickname: string; rankTier: number }
  players?: Battle4pPlayerView[]
}

/** 入队匹配（8a：支持 size=4 四人混战，mode=ranked 段位赛） */
export async function queueMatch(opts?: { size?: number; mode?: string }): Promise<{ status: string; matchId?: string }> {
  const res = await request('/match/queue', { method: 'POST', body: JSON.stringify(opts ?? {}) })
  return readJson(res, '匹配入队失败')
}

/** 轮询匹配状态：queued / matched / timeout（8a：size=4 查询4人队列） */
export async function matchQueueStatus(size?: number): Promise<MatchQueueResponse> {
  const qs = size === 4 ? '?size=4' : ''
  const res = await request(`/match/queue${qs}`)
  return readJson(res, '匹配状态查询失败')
}

/** 取消排队 */
export async function cancelMatchQueue(size?: number): Promise<{ cancelled: boolean }> {
  const qs = size === 4 ? '?size=4' : ''
  const res = await request(`/match/queue${qs}`, { method: 'DELETE' })
  return readJson(res, '取消匹配失败')
}

/** 主动离开对战：服务端立即判负，对方直接获胜（与得分无关） */
export async function abandonMatch(): Promise<{ ok: boolean }> {
  const res = await request('/match/abandon', { method: 'POST' })
  return readJson(res, '离开对战失败')
}

// ===== Challenge API（迭代7：好友挑战） =====
export interface ChallengeDetailResponse {
  id: string
  gridSeed: string
  duration: number
  challenger: { userId: number; nickname: string; score: number }
  stats: { attemptCount: number; bestScore: number; bestNickname: string | null }
  myBest: number | null
  beatChallenger: boolean
}
export interface ChallengeStartResponse {
  matchSessionId: string
  grid: string[][]
  size: number
  duration: number
  challenger: { nickname: string; score: number }
}
export interface ChallengeSubmitResponse {
  saved: boolean
  beat: boolean
  my: { score: number; foundCount: number; foundWords: Array<{ word: string; score: number; rarity: string }> }
  challenger: { nickname: string; score: number }
  rank: number
}
export async function createChallenge(matchSessionId: string): Promise<{ challengeId: string }> {
  const res = await request('/challenge/create', { method: 'POST', body: JSON.stringify({ matchSessionId }) })
  return readJson(res, '创建挑战失败')
}
export async function fetchChallengeDetail(id: string): Promise<ChallengeDetailResponse> {
  const res = await request(`/challenge/${id}`)
  return readJson(res, '获取挑战失败')
}
export async function startChallengeRequest(id: string): Promise<ChallengeStartResponse> {
  const res = await request(`/challenge/${id}/start`, { method: 'POST' })
  return readJson(res, '开始挑战失败')
}
export async function submitChallengeRequest(id: string, matchSessionId: string): Promise<ChallengeSubmitResponse> {
  const res = await request(`/challenge/${id}/submit`, { method: 'POST', body: JSON.stringify({ matchSessionId }) })
  return readJson(res, '提交挑战失败')
}
export async function fetchMyChallenges(): Promise<{ challenges: Array<{ challengeId: string; createdAt: string; challengerScore: number; attemptCount: number; bestScore: number; bestNickname: string | null; beaten: boolean }> }> {
  const res = await request('/challenge/mine')
  return readJson(res, '获取我的挑战失败')
}

// ===== Daily API（迭代7：每日挑战） =====
export interface DailyInfoResponse {
  date: string
  size: number
  duration: number
  attemptsUsed: number
  attemptsLeft: number
  myBest: number | null
}
export interface DailyStartResponse {
  matchSessionId: string
  grid: string[][]
  size: number
  duration: number
  date: string
  attemptsLeft: number
}
export interface DailySubmitResponse {
  saved: boolean
  score: number
  attemptsLeft: number
  myBest: number
  foundCount: number
  foundWords: Array<{ word: string; score: number; rarity: string }>
}
export async function fetchDailyInfo(): Promise<DailyInfoResponse> {
  const res = await request('/daily')
  return readJson(res, '获取每日挑战失败')
}
export async function startDailyRequest(): Promise<DailyStartResponse> {
  const res = await request('/daily/start', { method: 'POST' })
  return readJson(res, '开始每日挑战失败')
}
export async function submitDailyRequest(matchSessionId: string): Promise<DailySubmitResponse> {
  const res = await request('/daily/submit', { method: 'POST', body: JSON.stringify({ matchSessionId }) })
  return readJson(res, '提交每日挑战失败')
}

// ===== History API（最近对局） =====
export interface HistoryItem {
  id: string
  kind: 'level' | 'daily' | 'challenge' | 'pvp_1v1' | 'pvp_4p'
  title: string
  subtitle: string | null
  score: number
  outcome: 'win' | 'lose' | 'draw' | 'rank' | 'stars' | 'challenge_win' | 'challenge_lose' | 'daily'
  rank: number | null
  stars: number | null
  foundCount: number
  opponent: { nickname: string; score: number } | null
  endedAt: string
}
export async function fetchHistory(): Promise<{ items: HistoryItem[]; limited: boolean }> {
  const res = await request('/history')
  return readJson(res, '获取最近对局失败')
}

// ===== Leaderboard API（迭代7：排行榜） =====
export interface LeaderboardResponse {
  type: string
  period: string
  mine: { userId: number; nickname: string; score: number; rank: number } | null
  list: Array<{ userId: number; nickname: string; score: number }>
}
export async function fetchLeaderboard(type: string): Promise<LeaderboardResponse> {
  const res = await request(`/leaderboard?type=${type}`)
  return readJson(res, '获取排行榜失败')
}

// ===== Economy API（迭代8a） =====
export interface EconomyResponse {
  coins: number
  diamonds: number
  stamina: number
  maxStamina: number
  nextRecoverAt: string | null
  staminaNextAt?: string | null
  rankTier: number
  rankScore: number
}
export async function fetchEconomy(): Promise<EconomyResponse> {
  const res = await request('/economy/me')
  return readJson(res, '获取经济信息失败')
}

// ===== WordApply API（迭代9-1：用户申请收录） =====
export interface WordApplyResponse {
  applied: boolean
  alreadyApplied?: boolean
  inDict?: boolean
  supporters: number
  threshold: number
  status: string
  autoMerged: boolean
  reviewRequired?: boolean
}
export interface MyWordApply {
  word: string
  status: string
  supporters: number
  createdAt: string
}
export async function applyWord(
  word: string,
  matchSessionId?: string,
  cells?: CellPos[],
): Promise<WordApplyResponse> {
  const res = await request('/word-applies', {
    method: 'POST',
    body: JSON.stringify({ word, matchSessionId, cells }),
  })
  return readJson(res, '提交申请失败')
}
export async function fetchMyWordApplies(): Promise<{ threshold: number; list: MyWordApply[] }> {
  const res = await request('/word-applies/mine')
  return readJson(res, '获取申请列表失败')
}
export interface WordSupportersResponse {
  word: string
  supporters: number
  threshold: number
  inDict: boolean
  appliedByMe: boolean
}

export async function fetchWordSupporters(word: string): Promise<WordSupportersResponse> {
  const res = await request(`/word-applies/supporters?word=${encodeURIComponent(word)}`)
  return readJson(res, '获取申请状态失败')
}
// ===== Rank API（迭代8a） =====
export interface RankResponse {
  rankTier: number
  rankScore: number
  wins: number
  losses: number
  draws: number
  winRate: number
  season: string
}
export async function fetchRankMe(): Promise<RankResponse> {
  const res = await request('/rank/me')
  return readJson(res, '获取段位失败')
}

// ===== Item API (8b) =====
export interface ItemConfig {
  id: string
  name: string
  desc: string
  costType: string
  cost: number
  maxPerLevel: number
  allowedModes: string[]
  effect: string
  params?: Record<string, unknown>
  bossOnly?: boolean
}
export async function fetchItems(): Promise<{ items: ItemConfig[] }> {
  const res = await request('/items')
  return readJson(res, '获取道具失败')
}
export async function fetchInventory(): Promise<{ items: Array<{ itemId: string; quantity: number }> }> {
  const res = await request('/inventory')
  return readJson(res, '获取背包失败')
}
export async function useItem(matchSessionId: string, itemId: string): Promise<Record<string, unknown>> {
  const res = await request('/item/use', { method: 'POST', body: JSON.stringify({ matchSessionId, itemId }) })
  return readJson(res, '使用道具失败')
}
export async function purchaseItem(itemId: string, quantity = 1): Promise<{ quantity: number }> {
  const res = await request('/shop/buy', { method: 'POST', body: JSON.stringify({ itemId, quantity }) })
  return readJson(res, '购买失败')
}

// ===== Achievement API (8b) =====
export interface AchievementItem {
  id: string
  name: string
  desc: string
  unlocked: boolean
  unlockedAt?: string
}
export async function fetchAchievements(): Promise<{ list: AchievementItem[] }> {
  const res = await request('/achievements')
  return readJson(res, '获取成就失败')
}
