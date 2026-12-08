<script setup lang="ts">
import { computed, ref } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { fetchHistory, type HistoryItem } from '../../api'

type Filter = 'all' | 'level' | 'pvp' | 'daily' | 'challenge'

const filters: Array<{ value: Filter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'level', label: '闯关' },
  { value: 'pvp', label: '对战' },
  { value: 'daily', label: '每日' },
  { value: 'challenge', label: '好友挑战' },
]

const items = ref<HistoryItem[]>([])
const loading = ref(true)
const error = ref('')
const limited = ref(false)
const active = ref<Filter>('all')

const filtered = computed(() => {
  if (active.value === 'all') return items.value
  if (active.value === 'pvp') {
    return items.value.filter(
      (item) => item.kind === 'pvp_1v1' || item.kind === 'pvp_4p',
    )
  }
  return items.value.filter((item) => item.kind === active.value)
})

const kindLabels: Record<string, string> = {
  level: '闯关',
  daily: '每日挑战',
  pvp_1v1: '1v1',
  pvp_4p: '4 人混战',
  challenge: '好友挑战',
}

function kindLabel(kind: string): string {
  return kindLabels[kind] ?? '对局'
}

function outcomeText(item: HistoryItem): string {
  switch (item.outcome) {
    case 'win':
      return '胜利'
    case 'lose':
      return item.kind === 'pvp_1v1' || item.kind === 'pvp_4p' ? '惜败' : '未通关'
    case 'draw':
      return '平局'
    case 'rank':
      return `第 ${item.rank ?? '-'} 名`
    case 'stars':
      return (item.stars ?? 0) > 0 ? `${item.stars}★` : '未通关'
    case 'challenge_win':
      return '挑战成功'
    case 'challenge_lose':
      return '挑战失败'
    case 'daily':
      return '已完成'
    default:
      return ''
  }
}

function outcomeClass(item: HistoryItem): string {
  if (item.outcome === 'win' || item.outcome === 'challenge_win') return 'is-win'
  if (item.outcome === 'draw') return 'is-draw'
  if (item.outcome === 'stars') {
    return (item.stars ?? 0) > 0 ? 'is-win' : 'is-lose'
  }
  if (item.outcome === 'rank') {
    return (item.rank ?? 0) === 1 ? 'is-win' : 'is-draw'
  }
  if (item.outcome === 'daily') return 'is-win'
  return 'is-lose'
}

function two(value: number): string {
  return value.toString().padStart(2, '0')
}

function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (sameDay) return time

  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  if (isYesterday) return `昨天 ${time}`
  return `${date.getMonth() + 1}月${date.getDate()}日 ${time}`
}

async function load(): Promise<void> {
  if (items.value.length === 0) loading.value = true
  error.value = ''
  try {
    const res = await fetchHistory()
    items.value = res.items
    limited.value = res.limited
  } catch (e) {
    error.value = e instanceof Error ? e.message : '获取最近对局失败'
  } finally {
    loading.value = false
  }
}

onShow(() => {
  void load()
})

onPullDownRefresh(async () => {
  await load()
  uni.stopPullDownRefresh()
})
</script>

<template>
  <view class="history">
    <view class="tabs">
      <text
        v-for="filter in filters"
        :key="filter.value"
        class="tab"
        :class="{ active: active === filter.value }"
        @tap="active = filter.value"
      >{{ filter.label }}</text>
    </view>

    <view v-if="loading" class="state">加载中...</view>
    <view v-else-if="error && items.length === 0" class="state error-state">
      <text>{{ error }}</text>
      <text class="retry" @tap="load">重试</text>
    </view>
    <view v-else-if="filtered.length === 0" class="state">
      <text>{{ items.length === 0 ? '还没有对局记录' : '最近 20 局中没有该分类记录' }}</text>
      <text class="empty-sub">去玩一局，战绩会出现在这里</text>
    </view>

    <view v-else class="list">
      <view
        v-for="item in filtered"
        :key="item.id"
        class="card"
        :class="'kind-' + item.kind"
      >
        <view class="card-top">
          <text class="kind">{{ kindLabel(item.kind) }}</text>
          <text class="time">{{ formatTime(item.endedAt) }}</text>
        </view>
        <view class="card-main">
          <text class="title">{{ item.title }}</text>
          <text class="score">{{ item.score }}<text class="score-unit">分</text></text>
        </view>
        <view class="card-meta">
          <text class="outcome" :class="outcomeClass(item)">{{ outcomeText(item) }}</text>
          <text v-if="item.subtitle" class="meta-text">{{ item.subtitle }}</text>
          <text v-if="item.foundCount > 0" class="meta-text">找到 {{ item.foundCount }} 词</text>
        </view>
      </view>
      <text class="limit-tip">{{ limited ? '仅展示最近 20 局' : '已展示全部对局' }}</text>
    </view>
  </view>
</template>

<style scoped>
.history {
  min-height: 100vh;
  box-sizing: border-box;
  padding: 28rpx 32rpx 60rpx;
  background: #f5f0e8;
}
.tabs {
  display: flex;
  flex-direction: row;
  gap: 12rpx;
  margin-bottom: 24rpx;
  overflow-x: auto;
  white-space: nowrap;
}
.tabs::-webkit-scrollbar { display: none; }
.tab {
  flex: none;
  padding: 12rpx 24rpx;
  border-radius: 28rpx;
  border: 2rpx solid #d4c8b8;
  background: #fff;
  color: #8a7a6a;
  font-size: 26rpx;
}
.tab.active {
  background: #4a90d9;
  border-color: #4a90d9;
  color: #fff;
}
.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12rpx;
  padding-top: 120rpx;
  color: #8a7a6a;
  font-size: 26rpx;
}
.empty-sub { font-size: 22rpx; color: #b0a090; }
.error-state { color: #d94a4a; }
.retry {
  margin-top: 8rpx;
  padding: 10rpx 28rpx;
  border-radius: 24rpx;
  background: #4a90d9;
  color: #fff;
  font-size: 24rpx;
}
.list { display: flex; flex-direction: column; gap: 16rpx; }
.card {
  width: 100%;
  box-sizing: border-box;
  padding: 20rpx 24rpx;
  background: #fff;
  border: 2rpx solid #e2d8c8;
  border-left: 6rpx solid #b0a090;
  border-radius: 14rpx;
}
.card.kind-level { border-left-color: #4a90d9; }
.card.kind-pvp_1v1 { border-left-color: #d94a4a; }
.card.kind-pvp_4p { border-left-color: #e67e22; }
.card.kind-daily { border-left-color: #4caf50; }
.card.kind-challenge { border-left-color: #ff7043; }
.card-top {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
}
.kind { font-size: 22rpx; color: #8a7a6a; }
.time { font-size: 22rpx; color: #b0a090; }
.card-main {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
  gap: 16rpx;
  margin-top: 8rpx;
}
.title {
  flex: 1;
  min-width: 0;
  font-size: 30rpx;
  font-weight: bold;
  color: #3a2e2e;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.score { flex: none; font-size: 38rpx; font-weight: bold; color: #4a90d9; }
.score-unit { font-size: 22rpx; color: #8a7a6a; margin-left: 4rpx; }
.card-meta {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: 12rpx;
  margin-top: 8rpx;
}
.outcome {
  font-size: 24rpx;
  font-weight: bold;
}
.outcome.is-win { color: #3f8f5a; }
.outcome.is-lose { color: #d94a4a; }
.outcome.is-draw { color: #8a7a6a; }
.meta-text { font-size: 22rpx; color: #8a7a6a; }
.limit-tip {
  padding: 20rpx 0 0;
  text-align: center;
  font-size: 22rpx;
  color: #b0a090;
}
</style>
