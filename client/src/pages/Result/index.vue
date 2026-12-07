<script setup lang="ts">
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { useGameStore } from '../../store/game'
import { applyWord, fetchWordSupporters } from '../../api'
import { rarityLabel, sortByScore } from '../../core/rarity'

const store = useGameStore()
const sharing = ref(false)
const shareLink = ref('')
const showShareCard = ref(false)
// 迭代9-1：结算页申请收录（本局未收录词 + 手输补报）
const manualWord = ref('')
const applyingWord = ref<string | null>(null)
const showAllUnfound = ref(false)
const showApplyPanel = ref(store.invalidAttempts.length > 0)
const applyStatus = ref<Map<string, string>>(new Map())

let applyLoadSeq = 0

async function loadApplyStatus() {
  const seq = ++applyLoadSeq
  const words = store.invalidAttempts.map((attempt) => attempt.word)
  const appliedBefore = new Set(store.appliedWords)
  const status = new Map<string, string>()
  const queried: string[] = []
  let cursor = 0
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor++
      if (index >= words.length) return
      const word = words[index]
      try {
        const res = await fetchWordSupporters(word)
        queried.push(word)
        if (res.inDict) status.set(word, '已收录，新开对局可用')
        else if (res.appliedByMe || store.hasWordApplied(word)) {
          status.set(word, `已申请 ${res.supporters}/${res.threshold}，待审核`)
        }
      } catch {
        // 查询失败不阻塞展示，保留已有状态
      }
    }
  }
  const workers = Math.min(4, words.length)
  await Promise.all(Array.from({ length: workers }, () => worker()))
  if (seq !== applyLoadSeq) return
  // 查询成功的词以最新结果为准（无状态则清除旧状态），查询失败的词保留旧状态；
  // 本次加载期间用户刚申请的词保护本地最新提示。
  queried.forEach((word) => {
    if (!appliedBefore.has(word) && store.hasWordApplied(word)) return
    const text = status.get(word)
    if (text) applyStatus.value.set(word, text)
    else applyStatus.value.delete(word)
  })
}

onShow(() => {
  loadApplyStatus()
})

async function onApplyInvalid(word: string) {
  if (applyingWord.value || store.hasWordApplied(word)) return
  const attempt = store.invalidAttempts.find((a) => a.word === word)
  applyingWord.value = word
  try {
    const res = await applyWord(word, store.matchSessionId || undefined, attempt?.cells)
    store.markWordApplied(word)
    if (res.inDict) applyStatus.value.set(word, '已收录，新开对局可用')
    else if (res.autoMerged) applyStatus.value.set(word, '已加入词库，新开对局可用')
    else applyStatus.value.set(word, `已申请 ${res.supporters}/${res.threshold}，待审核`)
  } catch (e) {
    const status = (e as Error & { status?: number }).status
    if (status === 404) {
      manualWord.value = word
      uni.showToast({ title: '会话已过期，请用下方文字申请', icon: 'none' })
    } else {
      uni.showToast({ title: (e as Error).message || '提交失败', icon: 'none' })
    }
  } finally {
    applyingWord.value = null
  }
}

async function onApplyManual() {
  if (applyingWord.value) return
  const word = manualWord.value.trim()
  if (!word) return
  if (!/^[\u4e00-\u9fff]{2,6}$/.test(word)) {
    uni.showToast({ title: '请输入2-6个汉字', icon: 'none' })
    return
  }
  applyingWord.value = word
  try {
    const res = await applyWord(word)
    store.markWordApplied(word)
    if (!store.invalidAttempts.some((a) => a.word === word)) {
      store.invalidAttempts.push({ word, cells: [] })
    }
    if (res.inDict) applyStatus.value.set(word, '已收录，新开对局可用')
    else if (res.autoMerged) applyStatus.value.set(word, '已加入词库，新开对局可用')
    else applyStatus.value.set(word, `已申请 ${res.supporters}/${res.threshold}，待审核`)
    manualWord.value = ''
  } catch (e) {
    uni.showToast({ title: (e as Error).message || '提交失败', icon: 'none' })
  } finally {
    applyingWord.value = null
  }
}

function goWordApplies() {
  uni.navigateTo({ url: '/pages/WordApply/index' })
}

const canShareChallenge = computed(() => !store.levelMode && !store.matchMode && store.phase === 'finished')
const dailyInfoText = computed(() => {
  if (!store.dailyMode) return ''
  return `今日最佳 ${store.dailyBest ?? store.score} · 剩余 ${store.dailyAttemptsLeft} 次`
})
const challengeInfoText = computed(() => {
  if (!store.challengeMode || !store.challengeResult) return ''
  const r = store.challengeResult
  return r.beat ? `挑战成功！击败 ${r.challengerNickname} 的 ${r.challengerScore} 分` : `惜败，对手 ${r.challengerNickname} 得分 ${r.challengerScore}`
})
const resultTitle = computed(() => {
  if (store.levelMode) return store.levelTitle
  if (store.dailyMode) return '每日挑战完成'
  if (store.challengeMode && store.challengeResult) return store.challengeResult.beat ? '挑战成功' : '挑战结束'
  return '本局结束'
})

async function onShareChallenge() {
  if (sharing.value) return
  sharing.value = true
  try {
    const challengeId = await store.createChallenge()
    const origin = typeof location !== 'undefined' ? location.origin : ''
    const link = origin ? `${origin}/#/pages/ChallengeEntry/index?challenge=${challengeId}` : challengeId
    shareLink.value = link
    showShareCard.value = true
    // 复制
    uni.setClipboardData({
      data: link,
      success: () => uni.showToast({ title: '链接已复制，发给好友吧', icon: 'success' }),
    })
  } catch (e) {
    uni.showToast({ title: (e as Error).message || '发起挑战失败', icon: 'none' })
  } finally {
    sharing.value = false
  }
}

function onCopyLink() {
  if (!shareLink.value) return
  uni.setClipboardData({
    data: shareLink.value,
    success: () => uni.showToast({ title: '链接已复制', icon: 'success' }),
  })
}
function closeShare() {
  showShareCard.value = false
}

// 找到的词按分值降序
const sortedWords = computed(() => sortByScore(store.foundWords))
const wordListScroll = computed(() => sortedWords.value.length > 5)

// 成语数

const idiomCount = computed(
  () => store.foundWords.filter((w) => w.rarity === 'idiom').length,
)

// 潜在词池覆盖率（对齐迭代3详细设计 §7）
const coveragePercent = computed(() => {
  if (store.potentialCount <= 0) return null
  return Math.round((store.foundWords.length / store.potentialCount) * 100)
})

// 离下一颗星还差多少：分数/词数/成语/指定字
const nextGoalText = computed(() => {
  if (!store.levelMode || store.lastStars >= 3) return ''
  const thresholds = store.levelStarThresholds
  const o = store.objective
  if (!o || thresholds.length !== 3) return ''
  const next = thresholds[Math.min(store.lastStars, 2)]
  const targetStar = store.lastStars + 1
  if (o.type === 'specificWord') {
    const current = store.foundWords.filter((w) =>
      w.word.includes(o.char ?? ''),
    ).length
    const gap = next - current
    return gap > 0
      ? `再找到 ${gap} 个含“${o.char ?? ''}”的词可升 ${targetStar}★`
      : ''
  }
  if (o.type === 'wordCount') {
    const gap = next - store.foundWords.length
    return gap > 0 ? `再找到 ${gap} 个词可升 ${targetStar}★` : ''
  }
  if (o.type === 'idiom') {
    const gap = next - idiomCount.value
    return gap > 0 ? `再找到 ${gap} 个成语可升 ${targetStar}★` : ''
  }
  if (o.type === 'score' || o.type === 'timeLimit') {
    const gap = next - store.score
    return gap > 0 ? `再得 ${gap} 分可升 ${targetStar}★` : ''
  }
  return ''
})

function playAgain() {
  if (store.levelMode && store.levelId) {
    store.startLevel(store.levelId)
    uni.redirectTo({ url: `/pages/Game/index?levelId=${store.levelId}` })
  } else if (store.dailyMode) {
    uni.redirectTo({ url: '/pages/Daily/index' })
  } else if (store.challengeMode && store.challengeId) {
    uni.redirectTo({ url: `/pages/ChallengeEntry/index?challenge=${store.challengeId}` })
  } else {
    store.startGame()
    uni.redirectTo({ url: '/pages/Game/index' })
  }
}

function goNextLevel() {
  if (store.nextLevelId) {
    store.startLevel(store.nextLevelId)
    uni.redirectTo({ url: `/pages/Game/index?levelId=${store.nextLevelId}` })
  }
}

function goHome() {
  store.restart()
  uni.reLaunch({ url: '/pages/Home/index' })
}
function goDaily() {
  store.restart()
  uni.redirectTo({ url: '/pages/Daily/index' })
}
</script>

<template>
  <view class="result">
    <text class="title">{{ resultTitle }}</text>
    <view v-if="store.levelMode" class="stars-display">
      <text :class="store.lastStars >= 1 ? 'star-active' : 'star-inactive'">★</text>
      <text :class="store.lastStars >= 2 ? 'star-active' : 'star-inactive'">★</text>
      <text :class="store.lastStars >= 3 ? 'star-active' : 'star-inactive'">★</text>
    </view>
    <view v-if="store.dailyMode" class="challenge-banner">
      <text>{{ dailyInfoText }}</text>
    </view>
    <view v-if="store.challengeMode && store.challengeResult" class="challenge-banner" :class="{ beat: store.challengeResult.beat }">
      <text>{{ challengeInfoText }} · 排名 {{ store.challengeResult.rank }}</text>
    </view>
    <view class="score-wrap">
      <text class="total-score">{{ store.score }}</text>
      <text class="score-unit">分</text>
    </view>
    <view v-if="store.perfect" class="perfect-badge">
      <text>完美通关 +{{ store.perfectBonus }}</text>
    </view>
    <view v-if="store.levelMode && (store.firstClear || store.lastStars >= 1)" class="reward-card">
      <view v-if="store.firstClear" class="reward-line">
        <text class="reward-label">首通奖励</text>
        <text class="reward-value">+{{ store.rewardCoins }} 🪙</text>
      </view>
      <text v-else class="reward-none">首通奖励已领取</text>
      <text v-if="store.staminaRefunded > 0" class="reward-refund">
        3★ 通关返还 {{ store.staminaRefunded }} 点体力
      </text>
      <view v-if="store.newUnlocked.length > 0" class="reward-unlock">
        <text>新关卡已解锁：{{ store.newUnlocked.join('、') }}</text>
      </view>
    </view>
    <view class="stats">
      <text class="stat">找到 {{ store.foundWords.length }} 个词</text>
      <text class="stat">含 {{ idiomCount }} 个成语</text>
    </view>

    <view v-if="nextGoalText" class="next-goal">
      <text>{{ nextGoalText }}</text>
    </view>

    <view v-if="coveragePercent !== null" class="coverage">
      <text class="coverage-text">
        本局可形成 {{ store.potentialCount }} 个词，你找到了 {{ store.foundWords.length }} 个（{{ coveragePercent }}%）
      </text>
      <view class="coverage-track">
        <view class="coverage-fill" :style="{ width: coveragePercent + '%' }" />
      </view>
    </view>

    <scroll-view class="word-list" :class="{ 'word-list-scroll': wordListScroll }" scroll-y>
      <view
        v-for="fw in sortedWords"
        :key="fw.word"
        class="word-item"
        :class="'rarity-' + fw.rarity"
      >
        <text class="word-text">{{ fw.word }}</text>
        <text class="word-rarity">{{ rarityLabel(fw.rarity) }}</text>
        <text class="word-score">+{{ fw.score }}</text>
      </view>
      <view v-if="sortedWords.length === 0" class="empty">
        <text>没有找到词，再接再厉</text>
      </view>
    </scroll-view>

    <view v-if="store.unfoundWords.length > 0" class="unfound-section">
      <view class="unfound-header">
        <text class="unfound-title">本局未找到的词（{{ store.unfoundWords.length }} 个）</text>
        <text class="unfound-toggle" @tap="showAllUnfound = !showAllUnfound">
          {{ showAllUnfound ? '收起' : '展开' }}
        </text>
      </view>
      <scroll-view v-if="showAllUnfound" scroll-y class="unfound-list">
        <view class="unfound-tags">
          <text
            v-for="uw in store.unfoundWords"
            :key="uw.word"
            class="unfound-tag"
            :class="'tag-' + uw.rarity"
          >{{ uw.word }}</text>
        </view>
      </scroll-view>
    </view>

    <view class="apply-section" :class="{ collapsed: !showApplyPanel }">
      <view class="apply-header" @tap="showApplyPanel = !showApplyPanel">
        <text class="apply-title">本局未收录的词</text>
        <text class="apply-mine" @tap.stop="goWordApplies">我的申请 ›</text>
      </view>
      <text v-if="!showApplyPanel" class="apply-collapsed-hint" @tap="showApplyPanel = true">
        {{ store.invalidAttempts.length > 0
          ? `${store.invalidAttempts.length} 个词待申请 · 点此展开`
          : '本局没有未收录词 · 点此手动补充' }}
      </text>
      <template v-if="showApplyPanel">
      <text v-if="store.invalidAttempts.length === 0" class="apply-empty">本局没有未收录的词，可手动补充</text>
      <view
        v-for="ia in store.invalidAttempts"
        :key="ia.word"
        class="apply-row"
      >
        <text class="apply-word">{{ ia.word }}</text>
        <text v-if="applyStatus.get(ia.word)" class="apply-state">{{ applyStatus.get(ia.word) }}</text>
        <view
          v-else-if="!store.hasWordApplied(ia.word)"
          class="apply-btn"
          @tap="onApplyInvalid(ia.word)"
        >
          <text class="apply-btn-text">{{ applyingWord === ia.word ? '提交中...' : '申请收录' }}</text>
        </view>
        <text v-else class="apply-state">已申请</text>
      </view>
      <view class="apply-manual">
        <input
          v-model="manualWord"
          class="apply-input"
          placeholder="手动输入要补充的词"
          :maxlength="6"
        />
        <view class="apply-btn" :class="{ disabled: applyingWord !== null }" @tap="onApplyManual">
          <text class="apply-btn-text">{{ applyingWord ? '提交中...' : '提交' }}</text>
        </view>
      </view>
      <text class="apply-hint">达到阈值后进入待审核队列，审核通过后新对局可用；本局不加分</text>
      </template>
    </view>

    <view v-if="canShareChallenge" class="share-section">
      <button class="btn-share" :disabled="sharing" @tap="onShareChallenge">{{ sharing ? '生成中...' : '发起好友挑战' }}</button>
      <text class="share-hint">生成同网格挑战，分享给好友</text>
    </view>
    <view v-if="showShareCard" class="share-card">
      <text class="share-title">挑战已生成</text>
      <text class="share-link">{{ shareLink }}</text>
      <view class="share-actions">
        <button class="btn-small" @tap="onCopyLink">复制链接</button>
        <button class="btn-small ghost" @tap="closeShare">关闭</button>
      </view>
    </view>

    <view class="actions">
      <button v-if="store.canNext && store.nextLevelId" class="btn-next" @tap="goNextLevel">下一关</button>
      <button v-if="store.dailyMode" class="btn-primary" @tap="goDaily">返回每日</button>
      <button v-else class="btn-primary" @tap="playAgain">再来一局</button>
      <button class="btn-secondary" @tap="goHome">返回大厅</button>
    </view>
  </view>
</template>

<style scoped>
.result {
  display: flex;
  flex-direction: column;
  align-items: center;
  box-sizing: border-box;
  padding: 60rpx 40rpx;
  min-height: calc(100vh - var(--window-top, 0px));
  background: linear-gradient(180deg, #f5f0e8 0%, #ede4d3 100%);
}
.title {
  font-size: 40rpx;
  color: #8a7a6a;
}
.stars-display {
  display: flex;
  flex-direction: row;
  justify-content: center;
  gap: 16rpx;
  margin: 16rpx 0;
}
.star-active {
  font-size: 72rpx;
  color: #d4a017;
}
.star-inactive {
  font-size: 72rpx;
  color: #d4c8b8;
}
.score-wrap {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  margin: 24rpx 0;
}
.total-score {
  font-size: 120rpx;
  font-weight: bold;
  color: #4a90d9;
}
.score-unit {
  font-size: 40rpx;
  color: #8a7a6a;
  margin-left: 12rpx;
}
.perfect-badge {
  padding: 12rpx 32rpx;
  background: #d4a017;
  border-radius: 40rpx;
  margin-bottom: 16rpx;
}
.perfect-badge text {
  font-size: 30rpx;
  font-weight: bold;
  color: #ffffff;
}
.reward-card {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8rpx;
  padding: 20rpx 24rpx;
  box-sizing: border-box;
  background: #fff8e6;
  border: 2rpx solid #e8c46a;
  border-radius: 16rpx;
}
.reward-line {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 16rpx;
}
.reward-label {
  font-size: 26rpx;
  color: #8a6a20;
}
.reward-value {
  font-size: 34rpx;
  font-weight: bold;
  color: #b8860b;
}
.reward-unlock {
  font-size: 24rpx;
  color: #4caf50;
}
.reward-refund {
  font-size: 24rpx;
  color: #4caf50;
  font-weight: bold;
}
.reward-none {
  font-size: 24rpx;
  color: #8a7a6a;
}
.stats {
  display: flex;
  flex-direction: row;
  gap: 32rpx;
  margin-bottom: 24rpx;
}
.stat {
  font-size: 26rpx;
  color: #6a5a4a;
}
.next-goal {
  width: 100%;
  margin-bottom: 12rpx;
  padding: 10rpx 16rpx;
  border: 1rpx solid #4a90d9;
  border-radius: 8rpx;
  background: #eef5ff;
}
.next-goal text {
  font-size: 24rpx;
  color: #2a70b9;
  font-weight: bold;
}
.coverage {
  width: 100%;
  margin-bottom: 24rpx;
}
.coverage-text {
  font-size: 24rpx;
  color: #8a7a6a;
}
.coverage-track {
  height: 12rpx;
  background: #e8e0d0;
  border-radius: 6rpx;
  margin-top: 8rpx;
  overflow: hidden;
}
.coverage-fill {
  height: 100%;
  background: linear-gradient(90deg, #4caf50, #8bc34a);
  border-radius: 6rpx;
}
.word-list {
  width: 100%;
  flex: none;
}
.word-list-scroll {
  height: 560rpx;
  max-height: 560rpx;
}
.word-item {
  display: flex;
  flex-direction: row;
  align-items: center;
  padding: 20rpx 32rpx;
  margin-bottom: 12rpx;
  background: #ffffff;
  border-radius: 12rpx;
  border-left: 8rpx solid #d4c8b8;
}
.word-item.rarity-idiom {
  border-left-color: #d4a017;
  background: #fffbeb;
}
.word-item.rarity-rare {
  border-left-color: #8e44ad;
}
.word-item.rarity-normal {
  border-left-color: #4a90d9;
}
.word-text {
  width: 220rpx;
  flex: none;
  font-size: 36rpx;
  font-weight: bold;
  color: #3a2e2e;
  letter-spacing: 4rpx;
}
.rarity-idiom .word-text {
  color: #b8860b;
}
.word-rarity {
  width: 140rpx;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-size: 22rpx;
  color: #b0a090;
}
.word-score {
  flex: 1;
  text-align: right;
  font-size: 32rpx;
  font-weight: bold;
  color: #4caf50;
}
.empty {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 80rpx 0;
  color: #b0a090;
}
.unfound-section {
  width: 100%;
  margin-top: 16rpx;
}
.unfound-header {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8rpx;
}
.unfound-title {
  font-size: 24rpx;
  color: #b0a090;
  display: block;
}
.unfound-toggle {
  font-size: 22rpx;
  color: #4a90d9;
}
.unfound-list {
  max-height: 180rpx;
}
.unfound-tags {
  display: flex;
  flex-wrap: wrap;
}
.unfound-tag {
  font-size: 22rpx;
  line-height: 1.2;
  padding: 4rpx 12rpx;
  margin: 4rpx;
  border: 1rpx solid;
  border-radius: 8rpx;
  background: #f0ece4;
  opacity: 0.75; /* 未找到：淡化显示 */
}
.apply-section {
  width: 100%;
  margin-top: 16rpx;
  background: #ffffff;
  border-radius: 12rpx;
  border: 1rpx solid #d4a017;
  padding: 20rpx 24rpx;
}
.apply-header {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12rpx;
}
.apply-title {
  font-size: 26rpx;
  font-weight: bold;
  color: #3a2e2e;
}
.apply-mine {
  font-size: 24rpx;
  color: #4a90d9;
}
.apply-section.collapsed .apply-header {
  margin-bottom: 0;
}
.apply-collapsed-hint {
  display: block;
  font-size: 22rpx;
  color: #8a7a6a;
}
.apply-empty {
  font-size: 24rpx;
  color: #b0a090;
  display: block;
  margin-bottom: 12rpx;
}
.apply-row {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  padding: 12rpx 0;
  border-top: 1rpx solid #f0e8d8;
}
.apply-word {
  font-size: 30rpx;
  font-weight: bold;
  color: #3a2e2e;
  letter-spacing: 4rpx;
}
.apply-state {
  font-size: 24rpx;
  color: #4caf50;
}
.apply-btn {
  background: #d4a017;
  border-radius: 20rpx;
  padding: 8rpx 24rpx;
}
.apply-btn-text {
  font-size: 24rpx;
  color: #fff;
  font-weight: bold;
}
.apply-manual {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 16rpx;
  margin-top: 12rpx;
}
.apply-input {
  flex: 1;
  border: 1rpx solid #d4c8b8;
  border-radius: 8rpx;
  padding: 10rpx 16rpx;
  font-size: 26rpx;
  min-height: 48rpx;
}
.apply-hint {
  font-size: 22rpx;
  color: #b0a090;
  display: block;
  margin-top: 8rpx;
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
.actions {
  display: flex;
  flex-direction: row;
  gap: 24rpx;
  width: 100%;
  margin-top: 32rpx;
}
.btn-primary {
  flex: 1;
  background: #4a90d9;
  color: #ffffff;
  font-size: 32rpx;
  border-radius: 48rpx;
  border: none;
}
.btn-secondary {
  flex: 1;
  background: #ffffff;
  color: #4a90d9;
  font-size: 32rpx;
  border-radius: 48rpx;
  border: 2rpx solid #4a90d9;
}
.btn-primary::after,
.btn-secondary::after,
.btn-next::after {
  border: none;
}
.btn-next {
  flex: 1;
  background: #d4a017;
  color: #ffffff;
  font-size: 32rpx;
  border-radius: 48rpx;
  border: none;
}
.challenge-banner {
  padding: 12rpx 24rpx;
  background: #fff3e0;
  color: #e65100;
  border-radius: 24rpx;
  font-size: 26rpx;
  font-weight: bold;
  margin-bottom: 12rpx;
  border: 1rpx solid #ffcc80;
}
.challenge-banner.beat { background: #e8f5e9; color: #2e7d32; border-color: #a5d6a7; }
.share-section { width: 100%; margin-top: 16rpx; display: flex; flex-direction: column; align-items: center; gap: 8rpx; }
.btn-share { width: 100%; background: #ff7043; color: #fff; border-radius: 44rpx; font-size: 30rpx; }
.btn-share::after { border: none; }
.share-hint { font-size: 22rpx; color: #b0a090; }
.share-card { width: 100%; background: #fff; border-radius: 16rpx; padding: 24rpx; margin-top: 16rpx; display: flex; flex-direction: column; gap: 12rpx; border: 1rpx solid #d4c8b8; }
.share-title { font-size: 28rpx; font-weight: bold; color: #3a2e2e; text-align: center; }
.share-link { font-size: 22rpx; color: #4a90d9; word-break: break-all; background: #f5f0e8; padding: 12rpx; border-radius: 8rpx; }
.share-actions { display: flex; flex-direction: row; gap: 16rpx; }
.btn-small { flex: 1; font-size: 26rpx; border-radius: 24rpx; background: #4a90d9; color: #fff; }
.btn-small.ghost { background: #fff; color: #4a90d9; border: 1rpx solid #4a90d9; }
.btn-small::after { border: none; }
</style>
