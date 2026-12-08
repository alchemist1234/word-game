<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onUnload, onBackPress } from '@dcloudio/uni-app'
import { useGameStore } from '../../store/game'
import GridBoard from '../../components/GridBoard.vue'
import type { CellPos } from '../../core/types'
import { sortByScore } from '../../core/rarity'
import { formatFailureNotice, isDuplicateFailure } from '../../core/failureNotice'
import { abandonMatch } from '../../api'
import { sendWs } from '../../api/socket'
import { useBattleFeedback } from '../../composables/useBattleFeedback'
import { useMatchQueue } from '../../composables/useMatchQueue'
import { useMatchCountdown } from '../../composables/useMatchCountdown'

const store = useGameStore()
const queueSeconds = ref(0)
let queueTimer: ReturnType<typeof setInterval> | null = null
const { queuing, queueError, queueProgress, startQueue, cancelQueue } =
  useMatchQueue({
    size: 4,
    timeoutMessage: '匹配超时，请重试',
    onMatched: (res) => {
      if (!res.grid || !res.mySid || !res.players) return false
      store.applyMatchStart4pData({
        matchId: res.matchId ?? '',
        grid: res.grid,
        size: res.size ?? 5,
        duration: res.duration ?? 180,
        mySid: res.mySid,
        players: res.players,
      })
      const joinMatchId = store.matchId || res.matchId
      if (joinMatchId) sendWs('match_join', { matchId: joinMatchId })
      return true
    },
  })

onLoad(() => {
  store.clearBattle4pState()
  queueSeconds.value = 0
  if (queueTimer) clearInterval(queueTimer)
  queueTimer = setInterval(() => {
    if (queuing.value) queueSeconds.value += 1
  }, 1000)
  void startQueue()
})

async function onCancel() {
  await cancelQueue()
  store.clearBattle4pState()
  uni.navigateBack()
}

const phase = computed(() => store.battle4pPhase)
const countdown = useMatchCountdown(phase)

function onSelect(cell: CellPos) { store.selectCell(cell) }
function onRetreat() { store.retreat() }
function onSubmit() { store.submitSelection() }
function onClear() { store.clearSelection() }

const grid = computed(() => store.grid)
const sortedFoundWords = computed(() => sortByScore(store.foundWords))
const failureText = computed(() => formatFailureNotice(store.failureNotice))
const isDuplicateNotice = computed(() => isDuplicateFailure(store.failureNotice))
const isUnlistedNotice = computed(
  () => store.failureNotice?.reason === 'not_in_dict',
)
const duplicateWord = computed(() =>
  isDuplicateNotice.value ? store.failureNotice?.word ?? '' : '',
)

const myScore = computed(() => store.score)
const players = computed(() => store.battle4pPlayers)
const remainingText = computed(() => {
  const m = Math.floor(store.battle4pRemaining / 60)
  const s = store.battle4pRemaining % 60
  return `${m}:${s.toString().padStart(2, '0')}`
})

const { failFlash, floatVisible, floatScore } = useBattleFeedback()

const end = computed(() => store.battle4pEnd)

function onBackHome() {
  store.clearBattle4pState()
  store.resetMatch()
  uni.reLaunch({ url: '/pages/Home/index' })
}

onUnload(() => {
  if (queueTimer) { clearInterval(queueTimer); queueTimer = null }
  if (queuing.value) void cancelQueue()
})
onBackPress(() => {
  const active = queuing.value || (phase.value !== 'idle' && phase.value !== 'finished')
  if (active) {
    uni.showModal({
      title: '离开对战',
      content: queuing.value ? '确定要取消匹配并离开吗？' : '确定要离开当前对战吗？离开即判末位。',
      confirmText: queuing.value ? '离开' : '离开',
      cancelText: '继续',
      success: (res) => {
        if (res.confirm) {
          if (queuing.value) void cancelQueue()
          else void abandonMatch().catch((error: unknown) => {
            console.warn('[Battle4p] abandon failed', error)
          })
          store.clearBattle4pState()
          uni.navigateBack()
        }
      },
    })
    return true
  }
  return false
})
</script>

<template>
  <view class="battle" :class="{ 'battle-fail': failFlash }">
    <view v-if="queuing && phase === 'idle'" class="queuing">
      <view class="queuing-title">正在凑齐 4 人...</view>
      <view class="queuing-anim"><text class="queuing-dot">●</text><text class="queuing-dot">●</text><text class="queuing-dot">●</text></view>
      <view class="queue-tip">
        已等待 {{ queueSeconds }}s<template v-if="queueProgress"> · {{ queueProgress.joined >= queueProgress.total ? '正在进入对局…' : `正在集结 ${queueProgress.joined}/${queueProgress.total}` }}</template>
      </view>
      <view v-if="queueError" class="queue-error">{{ queueError }}</view>
      <view class="cancel-btn" @tap="onCancel">取消匹配</view>
    </view>

    <view v-else-if="queueError && phase === 'idle'" class="queuing">
      <view class="queue-error">{{ queueError }}</view>
      <view class="retry-btn" @tap="startQueue">重试匹配</view>
      <view class="cancel-btn" @tap="onCancel">返回大厅</view>
    </view>

    <view v-else-if="phase === 'countdown'" class="countdown-screen">
      <text class="countdown-num">{{ countdown > 0 ? countdown : '开战！' }}</text>
      <text class="countdown-opp">4人同网格竞技</text>
    </view>

    <view v-else-if="phase === 'playing'" class="playing">
      <view class="score-board-4p">
        <view v-for="p in players" :key="p.userId" class="side-4p" :class="{ mine: p.isMe }">
          <text class="side-name-4p">{{ p.nickname }}</text>
          <text class="side-score-4p">{{ p.score }}</text>
          <text class="side-rank-4p">#{{ p.rank || '-' }}</text>
        </view>
        <view class="timer-4p">{{ remainingText }}</view>
        <view v-if="store.cooldownLeft > 0" class="cooldown-banner">
          {{ store.cooldownLabel }} · {{ Math.ceil(store.cooldownLeft / 1000) }}s 后可继续
        </view>
      </view>

      <view class="current-word">
        <text v-if="store.currentWord" class="word-text">{{ store.currentWord }}</text>
        <text v-else-if="failureText" class="word-text" :class="isDuplicateNotice ? 'word-duplicate' : isUnlistedNotice ? 'word-unlisted' : 'word-error'">{{ failureText }}</text>
        <text v-else-if="!floatVisible" class="word-placeholder">滑动连接相邻汉字</text>
        <view v-if="floatScore !== null" class="float-score" :class="{ 'float-show': floatVisible }">
          +{{ floatScore }}
        </view>
      </view>

      <view class="board-wrap">
        <GridBoard v-if="grid.length>0" :grid="grid" :selected-cells="store.selectedCells" :failed-cells="store.failedCells" :success-cells="store.successCells" :failed-kind="isDuplicateNotice ? 'duplicate' : 'error'" @select="onSelect" @retreat="onRetreat" @submit="onSubmit" @clear="onClear" />
      </view>

      <view class="found-words">
        <text v-if="sortedFoundWords.length===0" class="found-hint">已找到的词显示在这里</text>
        <text v-for="fw in sortedFoundWords" :key="fw.word" class="word-tag" :class="['tag-'+fw.rarity, { 'word-tag-blink': fw.word === duplicateWord }]">{{ fw.word }}</text>
      </view>
    </view>

    <view v-else-if="phase === 'finished' && end" class="result">
      <text class="result-title" :class="end.won ? 'win' : 'lose'">{{ end.won ? '胜利！' : `第 ${end.myRank} 名` }}</text>
      <view class="result-scores">
        <view v-for="r in end.ranks" :key="r.userId" class="result-side">
          <text class="result-name">{{ r.nickname ?? '对手' }} #{{ r.rank }}</text>
          <text class="result-score">{{ r.score }}分</text>
        </view>
      </view>
      <view class="back-btn" @tap="onBackHome">返回大厅</view>
    </view>
  </view>
</template>

<style scoped>
.battle { --content-width: 88vw; box-sizing: border-box; min-height: calc(100vh - var(--window-top, 0px)); background: #f5f0e8; display: flex; flex-direction: column; transition: background 0.15s; }
.battle-fail { background: #f8d8d8; }
.queuing { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:40rpx; }
.queuing-title { font-size:40rpx; font-weight:bold; color:#3a2e2e; }
.queuing-anim { display:flex; gap:16rpx; }
.queuing-dot { font-size:32rpx; color:#e67e22; animation: pulse 1.2s infinite; }
.queuing-dot:nth-child(2){animation-delay:0.2s} .queuing-dot:nth-child(3){animation-delay:0.4s}
@keyframes pulse{0%,100%{opacity:0.2}50%{opacity:1}}
.queue-tip{font-size:24rpx;color:#8a7a6a}
.queue-error{font-size:28rpx;color:#d94a4a}
.cancel-btn{padding:20rpx 80rpx;border-radius:40rpx;font-size:30rpx;color:#fff;background:#d94a4a}
.countdown-screen{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:32rpx}
.countdown-num{font-size:160rpx;font-weight:bold;color:#3a2e2e}
.countdown-opp{font-size:30rpx;color:#8a7a6a}
.playing{flex:1;display:flex;flex-direction:column;padding:24rpx 32rpx}
.score-board-4p{display:flex;flex-direction:row;flex-wrap:wrap;gap:12rpx;background:#fff;border-radius:16rpx;border:2rpx solid #d4c8b8;padding:16rpx}
.side-4p.mine{border:2rpx solid #d94a4a;background:#fff3e0}
.side-4p{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;background:#faf6ef;border-radius:8rpx;padding:8rpx 4rpx}
.side-name-4p{display:block;width:100%;box-sizing:border-box;text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:20rpx;color:#8a7a6a}
.side-score-4p{font-size:32rpx;font-weight:bold;color:#3a2e2e}
.side-rank-4p{font-size:18rpx;color:#e67e22}
.timer-4p{width:100%;text-align:center;font-size:30rpx;font-weight:bold;color:#d94a4a;margin-top:8rpx}
.cooldown-banner{position:fixed;left:50%;top:calc(var(--window-top, 0px) + 24rpx);transform:translateX(-50%);z-index:100;max-width:88vw;box-sizing:border-box;padding:10rpx 24rpx;border-radius:24rpx;background:#fff4cc;border:1rpx solid #e0b84a;color:#8a6d1f;font-size:24rpx;font-weight:bold;white-space:nowrap;pointer-events:none}
.word-text.word-unlisted{font-size:30rpx;letter-spacing:2rpx;color:#b8860b}
.current-word{position:relative;height:72rpx;display:flex;align-items:center;justify-content:center;margin:16rpx 0}
.word-text{font-size:40rpx;font-weight:bold;color:#3a2e2e;letter-spacing:8rpx}
.word-error{font-size:30rpx;letter-spacing:2rpx;color:#d94a4a}
.word-duplicate{display:inline-block;font-size:28rpx;letter-spacing:2rpx;color:#8a6d1f;background:#fff4cc;border:1rpx solid #e0b84a;border-radius:24rpx;padding:6rpx 18rpx}
.word-placeholder{font-size:28rpx;color:#b0a090}
.float-score{position:absolute;left:50%;top:-8rpx;z-index:5;font-size:56rpx;font-weight:bold;color:#4caf50;opacity:0;transform:translate(-50%,12rpx);transition:opacity 0.2s,transform 0.2s;pointer-events:none}
.float-show{opacity:1;transform:translate(-50%,0)}
.board-wrap{width:var(--content-width);height:var(--content-width);align-self:center;display:flex;justify-content:center;align-items:center}
.found-words{width:var(--content-width);max-height:150rpx;margin-top:16rpx;align-self:center;display:flex;flex-wrap:wrap;align-content:flex-start;overflow-y:auto}
.found-hint{font-size:22rpx;color:#b0a090;padding:8rpx 0}
.word-tag{display:inline-block;font-size:22rpx;line-height:1.2;padding:4rpx 12rpx;margin:4rpx;border:1rpx solid;border-radius:8rpx;background:#fff}
.word-tag-blink{animation:word-tag-blink 0.4s ease-in-out 3}
@keyframes word-tag-blink{0%,100%{background:#fff}50%{background:#fff4cc;box-shadow:0 0 0 4rpx rgba(212,160,23,0.35)}}
.tag-idiom{color:#b8860b;border-color:#d4a017}
.tag-rare{color:#8e44ad;border-color:#8e44ad}
.tag-normal{color:#4a90d9;border-color:#4a90d9}
.tag-common{color:#6a5a4a;border-color:#b0a090}
.result{flex:1;display:flex;flex-direction:column;align-items:center;padding:60rpx 40rpx;gap:40rpx}
.result-title{font-size:72rpx;font-weight:bold}
.result-title.win{color:#d4a017}
.result-title.lose{color:#8a7a6a}
.result-scores{width:100%;display:flex;flex-direction:row;flex-wrap:wrap;gap:16rpx;background:#fff;border-radius:16rpx;border:2rpx solid #d4c8b8;padding:24rpx}
.result-side{flex:1 1 40%;display:flex;flex-direction:column;align-items:center;gap:8rpx}
.result-name{font-size:26rpx;color:#8a7a6a}
.result-score{font-size:36rpx;font-weight:bold;color:#3a2e2e}
.back-btn{margin-top:auto;padding:20rpx 100rpx;border-radius:40rpx;background:#4a90d9;color:#fff;font-size:30rpx}
</style>
