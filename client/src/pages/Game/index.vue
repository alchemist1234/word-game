<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue'
import { onShow, onBackPress, onUnload } from '@dcloudio/uni-app'
import { useGameStore } from '../../store/game'
import GridBoard from '../../components/GridBoard.vue'
import SoundToggle from '../../components/SoundToggle.vue'
import type { CellPos } from '../../core/types'
import { describeStartError } from '../../core/startError'
import { sortByScore } from '../../core/rarity'
import { formatFailureNotice, isDuplicateFailure } from '../../core/failureNotice'
import { playSuccess, playIdiom } from '../../utils/sound'
import { useBattleFeedback } from '../../composables/useBattleFeedback'
import { fetchItems, useItem, type ItemConfig, startDailyRequest, startChallengeRequest, fetchInventory, fetchEconomy, applyWord } from '../../api'

const store = useGameStore()
const { failFlash } = useBattleFeedback({ clearFeedback: false })
const itemConfigs = ref<ItemConfig[]>([])
const hintCell = ref<{ row: number; col: number } | null>(null)
const hintChar = ref<string | null>(null)
let freezeTimer: ReturnType<typeof setTimeout> | null = null
const freezeLeft = ref(0)
const inventoryMap = ref<Map<string, number>>(new Map())
const economyInfo = ref<{ coins: number; diamonds: number } | null>(null)
const usageMap = ref<Map<string, number>>(new Map())
/**
 * 棋盘尺寸：宽度取 88vw，高度预留 HUD/词条/申请位（约 250px）。
 * 320×568 约 274px，375×667 约 330px，390×844 约 343px。
 */
const boardSize = ref('620rpx')

function computeBoardSize(): void {
  try {
    const info = uni.getSystemInfoSync()
    const width = info.windowWidth ?? 375
    const height = info.windowHeight ?? 667
    const size = Math.max(220, Math.min(width * 0.88, height - 250))
    boardSize.value = `${Math.round(size)}px`
  } catch {
    boardSize.value = '620rpx'
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('resize', computeBoardSize)
}

const levelItems = computed(() =>
  itemConfigs.value.filter(
    (it) =>
      it.allowedModes.includes('level') &&
      (!it.bossOnly || store.isBossLevel),
  ),
)

// 迭代9-1：未收录词一键申请（仅 not_in_dict，对战中不打扰）
const applying = ref(false)
const applyHint = ref('')
const showApplyEntry = computed(
  () =>
    store.lastFailReason === 'not_in_dict' &&
    !!store.lastFailWord &&
    store.isInvalidListed(store.lastFailWord) &&
    !store.matchMode &&
    !store.battle4pMode,
)

/** 失败词条文案：短暂显示，和失败路径一起出现。 */
const failureText = computed(() => formatFailureNotice(store.failureNotice))
/** 已找过的词不是错误：提示走绿色，和未收录等失败词的红色区分 */
const isDuplicateNotice = computed(
  () => isDuplicateFailure(store.failureNotice),
)
watch(
  () => store.lastFailWord,
  () => {
    applyHint.value = ''
  },
)
async function onApplyWord() {
  if (store.settling) return
  const word = store.lastFailWord
  if (!word || applying.value || store.hasWordApplied(word)) return
  const attempt = store.invalidAttempts.find((a) => a.word === word)
  const confirmed = await new Promise<boolean>((resolve) => {
    uni.showModal({
      title: `申请收录“${word}”？`,
      content: '达到申请阈值后进入待审核队列，审核通过后新对局可用；本局不加分',
      confirmText: '提交申请',
      cancelText: '取消',
      success: (r) => resolve(!!r.confirm),
    })
  })
  if (!confirmed) return
  applying.value = true
  try {
    const res = await applyWord(word, store.matchSessionId || undefined, attempt?.cells)
    store.markWordApplied(word)
    if (res.inDict) applyHint.value = '已收录，新开对局可用'
    else if (res.autoMerged) applyHint.value = '已加入词库，新开对局可用'
    else applyHint.value = `已申请 ${res.supporters}/${res.threshold}，待审核`
  } catch (e) {
    uni.showToast({ title: (e as Error).message || '提交失败', icon: 'none' })
  } finally {
    applying.value = false
  }
}

function isItemDisabled(it: ItemConfig): boolean {
  const used = usageMap.value.get(it.id) ?? 0
  if (used >= it.maxPerLevel) return true
  if (it.bossOnly && !store.isBossLevel) return true
  // 道具是否可用：库存>0 或 金币/钻石足以支付单次成本
  const qty = inventoryMap.value.get(it.id) ?? 0
  if (qty > 0) return false
  if (!economyInfo.value) return false // 未加载完成前不置灰
  if (it.costType === 'coins') return (economyInfo.value.coins ?? 0) < it.cost
  return (economyInfo.value.diamonds ?? 0) < it.cost
}

function itemQty(it: ItemConfig): number {
  return inventoryMap.value.get(it.id) ?? 0
}

function itemRemaining(it: ItemConfig): number {
  return Math.max(0, it.maxPerLevel - (usageMap.value.get(it.id) ?? 0))
}

/** 按钮第二行：库存优先展示，其次价格；末尾是本关剩余次数。 */
function itemMeta(it: ItemConfig): string {
  const left = itemRemaining(it)
  if (left <= 0) return '本关已用完'
  const qty = itemQty(it)
  const cost = qty > 0
    ? `库存${qty}`
    : it.costType === 'coins'
      ? `🪙${it.cost}`
      : `💎${it.cost}`
  return `${cost} · 剩${left}`
}

function itemDisabledReason(it: ItemConfig): string {
  if (itemRemaining(it) <= 0) return '本关已用完'
  if (it.bossOnly && !store.isBossLevel) return 'Boss 关可用'
  const qty = itemQty(it)
  if (qty > 0 || !economyInfo.value) return ''
  if (it.costType === 'coins') {
    return economyInfo.value.coins < it.cost ? '金币不足' : ''
  }
  return economyInfo.value.diamonds < it.cost ? '钻石不足' : ''
}

function itemSpendText(it: ItemConfig): string {
  if (itemQty(it) > 0) return '库存-1'
  return it.costType === 'coins' ? `金币-${it.cost}` : `钻石-${it.cost}`
}

function isStringGrid(value: unknown): value is string[][] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (row) =>
        Array.isArray(row) &&
        row.length === value.length &&
        row.every((ch) => typeof ch === 'string'),
    )
  )
}

async function loadItems() {
  const [items, inv, eco] = await Promise.allSettled([
    fetchItems(),
    fetchInventory(),
    fetchEconomy(),
  ])
  if (items.status === 'fulfilled') itemConfigs.value = items.value.items
  else console.warn('[Game] load items failed', items.reason)
  if (inv.status === 'fulfilled') {
    inventoryMap.value = new Map(inv.value.items.map((i) => [i.itemId, i.quantity]))
  } else {
    console.warn('[Game] load inventory failed', inv.reason)
  }
  if (eco.status === 'fulfilled') {
    economyInfo.value = { coins: eco.value.coins, diamonds: eco.value.diamonds }
  } else {
    console.warn('[Game] load economy failed', eco.reason)
  }
}

onShow(() => {
  // 同一局的生命周期内保留使用次数；页面重建时会重新初始化。
  computeBoardSize()
  loadItems()
})

async function onUseItem(itemId: string) {
  if (store.settling) return
  const cfg = itemConfigs.value.find((i) => i.id === itemId)
  if (!cfg) return
  if (isItemDisabled(cfg)) {
    uni.showToast({
      title: itemDisabledReason(cfg) || '道具不可用',
      icon: 'none',
    })
    return
  }
  if (!store.matchSessionId) return
  const spend = itemSpendText(cfg)
  try {
    const result = await useItem(store.matchSessionId, itemId)
    // 更新本地使用计数与经济/库存（用于置灰与角标）
    usageMap.value.set(itemId, (usageMap.value.get(itemId) ?? 0) + 1)
    // 刷新库存与经济（角标与可购买判断）
    fetchInventory().then((inv) => { inventoryMap.value = new Map(inv.items.map((i) => [i.itemId, i.quantity])) }).catch((error: unknown) => {
      console.warn('[Game] refresh inventory failed', error)
    })
    fetchEconomy().then((eco) => { economyInfo.value = { coins: eco.coins, diamonds: eco.diamonds } }).catch((error: unknown) => {
      console.warn('[Game] refresh economy failed', error)
    })
    if (itemId === 'hint' && result.hintCell) {
      const c = result.hintCell as { row: number; col: number }
      hintCell.value = c
      // 上方显示对应字（hintWord 首字或格子字），常驻直至该字开头的词被找到
      const hw = result.hintWord as string | undefined
      if (hw) hintChar.value = hw[0]
      else if (store.grid[c.row]?.[c.col]) hintChar.value = store.grid[c.row][c.col]
      else hintChar.value = null
      uni.showToast({ title: `提示 · ${spend}`, icon: 'none' })
    }
    if (itemId === 'shuffle') {
      if (isStringGrid(result.grid) && store.applyShuffleGrid(result.grid)) {
        hintCell.value = null
        hintChar.value = null
        uni.showToast({ title: `已重排 · ${spend}`, icon: 'none' })
      }
    }
    if (itemId === 'freeze' && result.freezeUntil) {
      const until = Number(result.freezeUntil)
      const seconds = (result.seconds as number) ?? 10
      store.setFreeze(seconds)
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000))
      freezeLeft.value = left
      if (freezeTimer) clearInterval(freezeTimer)
      freezeTimer = setInterval(() => {
        const l = Math.max(0, Math.ceil((until - Date.now()) / 1000))
        freezeLeft.value = l
        if (l <= 0 && freezeTimer) { clearInterval(freezeTimer); freezeTimer = null }
      }, 1000)
      uni.showToast({ title: `冻结 ${seconds}s · ${spend}`, icon: 'none' })
    }
    if (itemId === 'double') {
      uni.showToast({ title: `下一词双倍 · ${spend}`, icon: 'none' })
    }
    if (itemId === 'peek' && Array.isArray(result.targets) && result.targets.length > 0) {
      const first = result.targets[0] as { word: string; cells: Array<{ row: number; col: number }> }
      const firstCell = first.cells[0]
      if (firstCell) {
        hintCell.value = firstCell
        hintChar.value = first.word[0]
      }
      uni.showToast({
        title: `透视 ${result.targets.length} 词 · ${spend}`,
        icon: 'none',
      })
    }
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : '使用失败'
    uni.showToast({ title: message, icon: 'none' })
  }
}

// 提示常驻：该字开头的词被找到后自动清除提示
watch(
  () => store.foundWords.map((w) => w.word).join(','),
  () => {
    if (!hintChar.value || !hintCell.value) return
    const target = hintChar.value
    if (store.foundWords.some((w) => w.word[0] === target)) {
      hintCell.value = null
      hintChar.value = null
    }
  },
)
// shuffle 换网格时清除提示（旧坐标失效）
watch(
  () => store.grid,
  () => {
    // 仅当 grid 引用变化且是 shuffle 触发时，已在 onUseItem 中清空 foundWords，此处同步清提示
    // 若仍需保留提示则不清除，这里选择清除以防错位
    if (hintCell.value) {
      // 检查提示坐标是否仍对应原字，否则清除
      const c = hintCell.value
      if (!store.grid[c.row]?.[c.col] || store.grid[c.row][c.col] !== hintChar.value) {
        hintCell.value = null
        hintChar.value = null
      }
    }
  },
)

// 进入页面确保对局进行中（支持 闯关/每日/好友 参数）
interface GamePageOptions {
  levelId?: string
  challengeId?: string
  daily?: string
}

let pageDisposed = false

function currentPageOptions(): GamePageOptions {
  const pages = getCurrentPages()
  const currentPage = pages[pages.length - 1] as
    | { options?: GamePageOptions }
    | undefined
  return currentPage?.options ?? {}
}

async function startFromPage(): Promise<void> {
  // 结算中/对局进行中不重开；仅「结算失败」的 finished 保留页面重试入口。
  if (store.settling || store.phase === 'playing') return
  if (store.phase === 'finished' && store.settlementError) return
  const opts = currentPageOptions()
  if (opts.levelId) {
    await store.startLevel(opts.levelId)
    return
  }
  if (opts.challengeId) {
    // 刷新后 store 丢失，重新拉取同 challenge 网格（同网格，同日不重建）
    store.clearStartError()
    try {
      const res = await startChallengeRequest(opts.challengeId)
      if (pageDisposed) return
      store.startChallenge({
        matchSessionId: res.matchSessionId,
        grid: res.grid,
        duration: res.duration,
        challengeId: opts.challengeId,
        challenger: res.challenger,
      })
    } catch (e) {
      const info = describeStartError(e, '挑战加载失败，请重试')
      store.setStartError(info.message, info.retryable)
    }
    return
  }
  if (opts.daily) {
    // 日常挑战：同日同一网格，刷新后重新 startDaily 获取同网格（后端 ensureToday 保证同网格）
    store.clearStartError()
    try {
      const res = await startDailyRequest()
      if (pageDisposed) return
      store.startDaily(res)
    } catch (e) {
      const info = describeStartError(e, '每日挑战加载失败，请重试')
      store.setStartError(info.message, info.retryable)
    }
    return
  }
  await store.startGame()
}

onShow(() => {
  void startFromPage()
})

function onRetryStart() {
  store.clearStartError()
  void startFromPage()
}

function onBackHome() {
  store.restart()
  uni.reLaunch({ url: '/pages/Home/index' })
}

// 拦截返回：对局进行中弹窗确认，确认后结束对局并结算
onBackPress(() => {
  if (store.settling) {
    uni.showToast({ title: '结算中，请稍候', icon: 'none' })
    return true
  }
  // 网格还没加载完就返回：直接离开，避免对空会话发起结算
  if (store.grid.length === 0) return false
  if (store.phase === 'playing') {
    uni.showModal({
      title: '结束当前对局',
      content: '确定要结束当前对局并结算吗？',
      confirmText: '结算',
      cancelText: '继续游戏',
      success: (res) => {
        if (res.confirm) {
          store.endGame()
        }
      },
    })
    return true // 阻止默认返回
  }
  return false
})

// 页面销毁：清理对局（未结算时重置，防止再次进入残留旧对局）
onUnload(() => {
  pageDisposed = true
  store.abandon()
  store.clearStartError()
})

// 关卡名显示在页面标题（原生导航栏），不额外占用局内高度
watch(
  [() => store.levelMode, () => store.levelId, () => store.levelTitle],
  ([levelMode, levelId, levelTitle]) => {
    if (!levelMode || !levelTitle) return
    uni.setNavigationBarTitle({
      title: levelId ? `${levelId} ${levelTitle}` : levelTitle,
    })
  },
  { immediate: true },
)

// 结束 -> 跳结算页
watch(
  () => store.phase,
  (p) => {
    if (p === 'finished' && !store.settlementError) {
      uni.redirectTo({ url: '/pages/Result/index' })
    }
  },
)

// GridBoard 事件代理到 store
function onSelect(cell: CellPos) {
  store.selectCell(cell)
}
function onRetreat() {
  store.retreat()
}
function onSubmit() {
  store.submitSelection()
}
function onClear() {
  store.clearSelection()
}

function onRetrySettlement() {
  void store.retrySettlement()
}

// 已找到词按找到顺序倒序排列（最新在前）
const grid = computed(() => store.grid)

const sortedFoundWords = computed(() => sortByScore(store.foundWords))
const duplicateWord = computed(() =>
  isDuplicateNotice.value ? store.failureNotice?.word ?? '' : '',
)

// 倒计时 mm:ss
const timeText = computed(() => {
  const m = Math.floor(store.timeLeft / 60)
  const s = store.timeLeft % 60
  return `${m}:${s.toString().padStart(2, '0')}`
})

const isLowTime = computed(() => store.timeLeft <= 30)

// 关卡目标文案：星级阈值以服务端锁定值为准；旧服务端没有该字段时回退到旧公式。
function fallbackStarThresholds(goal: number): [number, number, number] {
  const s2 = Math.max(1, goal)
  return [
    Math.max(1, Math.round(goal * 0.5)),
    s2,
    Math.max(s2 + 1, Math.round(goal * 1.5)),
  ]
}
const starThresholds = computed<[number, number, number] | null>(() => {
  const fromServer = store.levelStarThresholds
  if (fromServer.length === 3) {
    return [fromServer[0], fromServer[1], fromServer[2]]
  }
  const o = store.objective
  if (!o) return null
  const goal = o.type === 'timeLimit' ? (o.score ?? 0) : (o.target ?? 0)
  if (goal <= 0) return null
  return fallbackStarThresholds(goal)
})
function starLine(unit = ''): string {
  const thresholds = starThresholds.value
  if (!thresholds) return ''
  return `1★${thresholds[0]} · 2★${thresholds[1]} · 3★${thresholds[2]}${unit ? ` ${unit}` : ''}`
}
const displayGoal = computed(() => {
  const o = store.objective
  if (!o) return 0
  const base = o.type === 'timeLimit' ? (o.score ?? 0) : (o.target ?? 0)
  if (store.levelMercy && starThresholds.value) return starThresholds.value[1]
  return base
})
const objectiveText = computed(() => {
  if (!store.levelMode || !store.objective) return ''
  const o = store.objective
  if (o.type === 'specificWord') {
    const goal = displayGoal.value
    const n = store.foundWords.filter((w) => w.word.includes(o.char ?? '')).length
    return `找到${goal}个含“${o.char ?? ''}”的词（当前${n}）· ${starLine('个')}`
  }
  if (o.type === 'score') {
    const goal = displayGoal.value
    return `目标 ${goal} 分（当前 ${store.score}）· ${starLine('分')}`
  }
  if (o.type === 'wordCount') {
    const goal = displayGoal.value
    return `找到 ${goal} 个词（当前 ${store.foundWords.length}）· ${starLine('个')}`
  }
  if (o.type === 'idiom') {
    const goal = displayGoal.value
    const n = store.foundWords.filter((w) => w.rarity === 'idiom').length
    return `找到 ${goal} 个成语（当前 ${n}）· ${starLine('个')}`
  }
  if (o.type === 'timeLimit') {
    const goal = displayGoal.value
    return `限时得 ${goal} 分（当前 ${store.score}）· ${starLine('分')}`
  }
  return ''
})

// 飘字与反馈：成功飘字（稀有度颜色）+ 失败震动 + 音效
const floatVisible = ref(false)
let floatTimer: ReturnType<typeof setTimeout> | null = null

onUnmounted(() => {
  if (freezeTimer) clearInterval(freezeTimer)
  if (floatTimer) clearTimeout(floatTimer)
  if (typeof window !== 'undefined') {
    window.removeEventListener('resize', computeBoardSize)
  }
})

watch(
  () => store.lastFeedback,
  (fb) => {
    if (!fb) return
    if (fb !== 'success') return
    floatVisible.value = true
    if (store.lastFoundRarity === 'idiom') playIdiom()
    else playSuccess()
    if (typeof uni.vibrateShort === 'function') {
      try {
        void Promise.resolve(uni.vibrateShort({ type: 'light' })).catch(
          () => undefined,
        )
      } catch {
        // 不支持的平台忽略
      }
    }
    if (floatTimer) clearTimeout(floatTimer)
    floatTimer = setTimeout(() => {
      floatVisible.value = false
      store.clearFeedback()
    }, 800)
  },
)

// 失败提示优先于飘字，避免“+分”和“已找过”同时出现
watch(
  () => store.failureNotice,
  (notice) => {
    if (notice) floatVisible.value = false
  },
)
</script>

<template>
  <view class="game">
    <!-- 开局失败：整页错误态，不渲染计时、道具和空棋盘 -->
    <view v-if="store.startError" class="load-state">
      <text class="load-title">无法开始对局</text>
      <text class="load-message">{{ store.startError }}</text>
      <view class="load-actions">
        <view v-if="store.startErrorRetryable" class="load-btn load-btn-primary" @tap="onRetryStart">
          重试
        </view>
        <view class="load-btn" @tap="onBackHome">返回大厅</view>
      </view>
    </view>

    <!-- 网格加载中：不展示会误导玩家的计时/分数/道具 -->
    <view v-else-if="store.grid.length === 0" class="load-state">
      <text class="load-title">正在准备网格…</text>
      <text class="load-message">马上开始</text>
    </view>

    <template v-else>
      <view v-if="store.errorMsg" class="error-banner">
        <text>{{ store.errorMsg }}</text>
      </view>
      <view v-if="store.settlementError" class="settle-error">
        <text>{{ store.settlementError }}</text>
        <view class="settle-retry" @tap="onRetrySettlement">{{ store.settling ? '结算中…' : '重试结算' }}</view>
      </view>
      <view v-if="store.dailyMode" class="mode-banner daily-banner">
        <text>每日挑战 · {{ store.dailyDate }}</text>
      </view>
      <view v-if="store.challengeMode && store.challengeChallenger" class="mode-banner challenge-banner">
        <text>挑战 {{ store.challengeChallenger.nickname }} 的 {{ store.challengeChallenger.score }} 分</text>
      </view>

      <view class="topbar">
        <view class="topbar-left">
          <text class="timer" :class="{ 'timer-low': isLowTime }">{{ timeText }}</text>
          <text v-if="store.isBossLevel" class="boss-label">Boss</text>
          <view v-if="store.cooldownLeft > 0" class="cooldown-banner">
            {{ store.cooldownLabel }} · {{ Math.ceil(store.cooldownLeft / 1000) }}s 后可继续
          </view>
        </view>
        <view class="topbar-right">
          <SoundToggle />
          <text v-if="economyInfo" class="eco-mini">🪙 {{ economyInfo.coins }}</text>
          <text v-if="economyInfo" class="eco-mini">💎 {{ economyInfo.diamonds }}</text>
          <text class="score">{{ store.score }}<text class="score-unit">分</text></text>
        </view>
      </view>

      <view v-if="objectiveText" class="objective-banner">
        <text class="objective-text">{{ objectiveText }}</text>
      </view>

      <view v-if="store.levelMode" class="item-bar">
        <view
          v-for="it in levelItems"
          :key="it.id"
          class="item-btn"
          :class="{ 'item-btn-disabled': isItemDisabled(it) }"
          @tap="onUseItem(it.id)"
        >
          <text class="item-name">{{ it.name }}</text>
          <text class="item-meta">{{ itemMeta(it) }}</text>
        </view>
        <text v-if="freezeLeft > 0" class="freeze-hint">冻结 {{ freezeLeft }}s</text>
      </view>

      <view class="word-area">
        <view v-if="showApplyEntry && store.lastFailWord" class="apply-entry">
          <text class="apply-text">“{{ store.lastFailWord }}”暂未收录</text>
          <view
            v-if="!store.hasWordApplied(store.lastFailWord)"
            class="apply-btn"
            @tap="onApplyWord"
          >
            <text class="apply-btn-text">{{ applying ? '提交中...' : '申请收录' }}</text>
          </view>
          <text v-else class="apply-done">{{ applyHint || '已申请' }}</text>
        </view>
        <view v-else class="current-word">
          <text v-if="store.currentWord" class="word-text">{{ store.currentWord }}</text>
          <text v-else-if="failureText" class="word-text" :class="isDuplicateNotice ? 'word-duplicate' : 'word-error'">{{ failureText }}</text>
          <text v-else-if="!floatVisible" class="word-placeholder">滑动连接相邻汉字</text>
        </view>
        <view class="float-score" :class="{ 'float-show': floatVisible }">
          <template v-if="store.lastFloatScore !== null">
            <text>+{{ store.lastFloatScore }}</text>
          </template>
        </view>
      </view>

      <view
        class="board-area"
        :class="{ 'board-fail': failFlash }"
        :style="{ width: boardSize, height: boardSize }"
      >
        <GridBoard
          v-if="grid.length > 0"
          :grid="grid"
          :selected-cells="store.selectedCells"
          :failed-cells="store.failedCells"
          :success-cells="store.successCells"
          :failed-kind="isDuplicateNotice ? 'duplicate' : 'error'"
          :hint-cell="hintCell"
          @select="onSelect"
          @retreat="onRetreat"
          @submit="onSubmit"
          @clear="onClear"
        />
      </view>

      <view class="found-words">
        <text v-if="sortedFoundWords.length === 0" class="found-hint">
          已找到的词显示在这里
        </text>
        <template v-else>
          <text class="found-count">已找 {{ store.foundWords.length }}</text>
          <text
            v-for="fw in sortedFoundWords"
            :key="fw.word"
            class="word-tag"
            :class="['tag-' + fw.rarity, { 'word-tag-blink': fw.word === duplicateWord }]"
          >{{ fw.word }}<text class="word-tag-score">+{{ fw.score }}</text></text>
        </template>
      </view>
    </template>
  </view>
</template>

<style scoped>
.game {
  --content-width: 88vw;
  display: flex;
  flex-direction: column;
  align-items: center;
  box-sizing: border-box;
  padding: 16rpx 0 calc(12rpx + env(safe-area-inset-bottom));
  min-height: calc(100vh - var(--window-top, 0px));
  background: #f5f0e8;
}
.load-state {
  flex: 1;
  width: 100%;
  min-height: 60vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16rpx;
  padding: 0 48rpx;
  box-sizing: border-box;
}
.load-title {
  font-size: 36rpx;
  font-weight: bold;
  color: #3a2e2e;
}
.load-message {
  font-size: 26rpx;
  line-height: 1.6;
  color: #8a7a6a;
  text-align: center;
}
.load-actions {
  display: flex;
  flex-direction: row;
  gap: 20rpx;
  margin-top: 20rpx;
}
.load-btn {
  min-width: 180rpx;
  padding: 16rpx 32rpx;
  border-radius: 40rpx;
  background: #ffffff;
  border: 2rpx solid #d4c8b8;
  color: #3a2e2e;
  font-size: 28rpx;
  text-align: center;
  box-sizing: border-box;
}
.load-btn-primary {
  background: #4a90d9;
  border-color: #4a90d9;
  color: #ffffff;
  font-weight: bold;
}
.settle-error {
  width: var(--content-width);
  margin: 20rpx auto 0;
  padding: 20rpx;
  background: #fff3e0;
  border: 2rpx solid #ff7043;
  border-radius: 12rpx;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  font-size: 24rpx;
  color: #d94a4a;
}
.settle-retry {
  flex: none;
  padding: 10rpx 24rpx;
  background: #ff7043;
  color: #fff;
  border-radius: 20rpx;
  font-size: 24rpx;
}
.error-banner {
  width: var(--content-width);
  padding: 16rpx;
  margin-bottom: 12rpx;
  border-radius: 8rpx;
  background: #ffebee;
  color: #b71c1c;
  border: 1rpx solid #ef9a9a;
  font-size: 24rpx;
  text-align: center;
}
.mode-banner {
  width: var(--content-width);
  padding: 12rpx 16rpx;
  border-radius: 8rpx;
  text-align: center;
  font-size: 24rpx;
  font-weight: bold;
  margin-bottom: 12rpx;
}
.daily-banner { background: #e8f5e9; color: #2e7d32; border: 1rpx solid #a5d6a7; }
.challenge-banner { background: #fff3e0; color: #e65100; border: 1rpx solid #ffcc80; }
.topbar {
  width: var(--content-width);
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16rpx;
}
.topbar-left {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8rpx;
  flex: none;
}
.cooldown-banner {
  position: fixed;
  left: 50%;
  top: calc(var(--window-top, 0px) + 24rpx);
  transform: translateX(-50%);
  z-index: 100;
  max-width: 88vw;
  box-sizing: border-box;
  padding: 10rpx 24rpx;
  border-radius: 24rpx;
  background: #fff4cc;
  border: 1rpx solid #e0b84a;
  color: #8a6d1f;
  font-size: 24rpx;
  font-weight: bold;
  white-space: nowrap;
  pointer-events: none;
}
.topbar-right {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8rpx;
  flex: none;
}
.timer {
  font-size: 48rpx;
  font-weight: bold;
  color: #3a2e2e;
  font-variant-numeric: tabular-nums;
}
.timer-low {
  color: #d94a4a;
}
.boss-label {
  font-size: 24rpx;
  color: #fff;
  background: #d94a4a;
  border-radius: 8rpx;
  padding: 4rpx 14rpx;
  font-weight: bold;
}
.score {
  font-size: 48rpx;
  font-weight: bold;
  color: #4a90d9;
}
.score-unit {
  font-size: 28rpx;
  color: #8a7a6a;
  margin-left: 8rpx;
}
.eco-mini {
  font-size: 22rpx;
  color: #3a2e2e;
  background: #fff;
  border: 1rpx solid #d4c8b8;
  border-radius: 16rpx;
  padding: 2rpx 10rpx;
  line-height: 1.5;
}
.objective-banner {
  width: var(--content-width);
  background: #e8f0fe;
  border: 1rpx solid #4a90d9;
  border-radius: 8rpx;
  padding: 10rpx 16rpx;
  margin-bottom: 12rpx;
  text-align: center;
}
.objective-text {
  font-size: 24rpx;
  color: #2a70b9;
  font-weight: bold;
}
.current-word {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}
.word-area {
  width: var(--content-width);
  height: 80rpx;
  position: relative;
  margin-bottom: 16rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}
.word-text {
  font-size: 44rpx;
  font-weight: bold;
  color: #3a2e2e;
  letter-spacing: 8rpx;
}
.word-error {
  font-size: 30rpx;
  letter-spacing: 2rpx;
  color: #d94a4a;
}
.word-duplicate {
  display: inline-block;
  font-size: 28rpx;
  letter-spacing: 2rpx;
  color: #8a6d1f;
  background: #fff4cc;
  border: 1rpx solid #e0b84a;
  border-radius: 24rpx;
  padding: 6rpx 18rpx;
}
.word-placeholder {
  font-size: 28rpx;
  color: #b0a090;
}
.apply-entry {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 16rpx;
  background: #fffbeb;
  border: 1rpx solid #d4a017;
  border-radius: 24rpx;
  padding: 6rpx 12rpx 6rpx 20rpx;
}
.apply-text {
  font-size: 24rpx;
  color: #b8860b;
}
.apply-btn {
  background: #d4a017;
  border-radius: 20rpx;
  padding: 6rpx 20rpx;
}
.apply-btn-text {
  font-size: 24rpx;
  color: #fff;
  font-weight: bold;
}
.apply-done {
  font-size: 24rpx;
  color: #4caf50;
  font-weight: bold;
}
.float-score {
  position: absolute;
  left: 50%;
  top: 0;
  z-index: 5;
  font-size: 64rpx;
  font-weight: bold;
  color: #4caf50;
  opacity: 0;
  transform: translate(-50%, 12rpx);
  transition: opacity 0.2s, transform 0.2s;
  pointer-events: none;
}
.float-show {
  opacity: 1;
  transform: translate(-50%, 0);
}
.found-words {
  width: var(--content-width);
  height: 52rpx;
  margin-top: 10rpx;
  display: flex;
  flex-direction: row;
  flex-wrap: nowrap;
  align-items: center;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  white-space: nowrap;
}
.found-words::-webkit-scrollbar {
  display: none;
}
.found-count {
  flex: none;
  margin-right: 8rpx;
  font-size: 22rpx;
  color: #8a7a6a;
}
.board-area {
  width: var(--content-width);
  height: var(--content-width);
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 12rpx;
}
.board-fail {
  animation: board-fail 0.35s ease-out;
}
@keyframes board-fail {
  0% { box-shadow: 0 0 0 0 rgba(217, 74, 74, 0.5); }
  100% { box-shadow: 0 0 0 12rpx rgba(217, 74, 74, 0); }
}
.item-bar { width: var(--content-width); display: flex; flex-direction: row; flex-wrap: nowrap; gap: 10rpx; margin-bottom: 12rpx; align-items: stretch; overflow-x: auto; overflow-y: hidden; -webkit-overflow-scrolling: touch; }
.item-bar::-webkit-scrollbar { display: none; }
.item-btn { flex: none; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 6rpx 14rpx; background: #fff; border: 1rpx solid #d4c8b8; border-radius: 8rpx; }
.item-btn-disabled { opacity: 0.4; background: #f0e8d8; }
.item-name { font-size: 24rpx; line-height: 1.25; color: #3a2e2e; white-space: nowrap; }
.item-meta { font-size: 20rpx; line-height: 1.25; color: #8a7a6a; white-space: nowrap; }
.item-btn-disabled .item-meta { color: #b0a090; }
.freeze-hint { flex: none; align-self: center; font-size: 22rpx; color: #4a90d9; margin-left: 4rpx; }
.hint-banner { width: var(--content-width); background: #fffbeb; border: 1rpx solid #d4a017; border-radius: 8rpx; padding: 10rpx 16rpx; margin-bottom: 16rpx; text-align: center; }
.hint-banner-text { font-size: 24rpx; color: #b8860b; font-weight: bold; }
.found-hint {
  font-size: 22rpx;
  color: #b0a090;
  padding: 0;
  flex: none;
}
.word-tag {
  flex: none;
  display: inline-block;
  font-size: 24rpx;
  line-height: 1.4;
  padding: 4rpx 10rpx;
  margin: 0 6rpx 0 0;
  border: 1rpx solid;
  border-radius: 8rpx;
  background: #ffffff;
}
.word-tag-blink {
  animation: word-tag-blink 0.4s ease-in-out 3;
}
@keyframes word-tag-blink {
  0%, 100% { background: #ffffff; }
  50% { background: #fff4cc; box-shadow: 0 0 0 4rpx rgba(212, 160, 23, 0.35); }
}
.word-tag-score {
  font-size: 20rpx;
  color: #8a7a6a;
  margin-left: 4rpx;
}
.tag-idiom {
  color: #b8860b;
  border-color: #d4a017;
}
.tag-rare {
  color: #8e44ad;
  border-color: #8e44ad;
}
.tag-normal {
  color: #4a90d9;
  border-color: #4a90d9;
}
.tag-common {
  color: #6a5a4a;
  border-color: #b0a090;
}
</style>
