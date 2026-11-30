<script setup lang="ts">
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { fetchChapters, fetchEconomy, type ChaptersResponse } from '../../api'
import { logout } from '../../utils/session'

const data = ref<ChaptersResponse | null>(null)
const loading = ref(true)
const economy = ref<{ stamina: number; maxStamina: number; nextRecoverAt: string | null } | null>(null)

async function load() {
  loading.value = true
  try {
    data.value = await fetchChapters()
  } catch (e) {
    console.error('fetchChapters', e)
  } finally {
    loading.value = false
  }
}

function loadEconomy() {
  fetchEconomy()
    .then((res) => {
      economy.value = res
    })
    .catch((error: unknown) => {
      console.warn('[Chapters] economy load failed', error)
    })
}

onShow(() => {
  void load()
  loadEconomy()
})

function formatRecoverClock(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const hh = date.getHours().toString().padStart(2, '0')
  const mm = date.getMinutes().toString().padStart(2, '0')
  return `${hh}:${mm}`
}

const staminaText = computed(() => {
  const info = economy.value
  if (!info) return ''
  if (info.stamina >= info.maxStamina) return '每关消耗 1 · 当前已满'
  const clock = formatRecoverClock(info.nextRecoverAt)
  return clock
    ? `每关消耗 1 · ${clock} 后恢复 1 点`
    : '每关消耗 1 · 每小时恢复 1 点'
})

function onLevel(levelId: string, unlocked: boolean) {
  if (!unlocked) {
    uni.showToast({ title: '先完成上一关解锁', icon: 'none' })
    return
  }
  const info = economy.value
  if (info && info.stamina <= 0) {
    const clock = formatRecoverClock(info.nextRecoverAt)
    uni.showModal({
      title: '体力不足',
      content: clock
        ? `体力每小时恢复 1 点，${clock} 后可恢复 1 点。`
        : '体力每小时恢复 1 点，稍后再来。',
      showCancel: false,
      confirmText: '知道了',
    })
    return
  }
  uni.navigateTo({ url: `/pages/Game/index?levelId=${levelId}` })
}

function onPokedex() {
  uni.navigateTo({ url: '/pages/Pokedex/index' })
}

function onLogout() {
  logout()
}
</script>

<template>
  <view class="chapters">
    <view class="header">
      <text class="header-title">章节地图</text>
      <view class="header-actions">
        <text class="action" @tap="onPokedex">图鉴</text>
        <text class="action" @tap="onLogout">退出</text>
      </view>
    </view>
    <view v-if="economy" class="stamina-bar">
      <text class="stamina-value">⚡ {{ economy.stamina }}/{{ economy.maxStamina }}</text>
      <text class="stamina-text">{{ staminaText }}</text>
    </view>

    <view v-if="loading" class="loading">加载中...</view>

    <scroll-view v-else scroll-y class="chapter-list">
      <view
        v-for="ch in data?.chapters"
        :key="ch.chapter"
        class="chapter"
        :class="{ locked: !ch.unlocked }"
      >
        <text class="chapter-title">第{{ ch.chapter }}章 {{ ch.title }}</text>
        <view class="level-grid">
          <view
            v-for="lv in ch.levels"
            :key="lv.id"
            class="level-node"
            :class="{ unlocked: lv.unlocked, locked: !lv.unlocked, boss: lv.boss }"
            @tap="onLevel(lv.id, lv.unlocked)"
          >
            <text class="level-num">{{ lv.id }}</text>
            <text class="level-title">{{ lv.title }}</text>
            <text v-if="lv.boss" class="boss-tag">Boss</text>
            <text v-else class="boss-tag boss-tag-placeholder">Boss</text>
            <text class="level-stars">
              {{ lv.stars >= 1 ? '★' : '☆' }}{{ lv.stars >= 2 ? '★' : '☆' }}{{ lv.stars >= 3 ? '★' : '☆' }}
            </text>
          </view>
        </view>
      </view>
    </scroll-view>
  </view>
</template>

<style scoped>
.chapters {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background: #f5f0e8;
}
.header {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
  padding: 24rpx 32rpx;
}
.header-title { font-size: 36rpx; font-weight: bold; color: #3a2e2e; }
.header-actions { display: flex; flex-direction: row; gap: 24rpx; }
.action { font-size: 28rpx; color: #4a90d9; }
.stamina-bar {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 16rpx;
  padding: 0 32rpx 12rpx;
}
.stamina-value { font-size: 24rpx; color: #3a2e2e; font-weight: bold; }
.stamina-text { font-size: 22rpx; color: #8a7a6a; }
.loading { text-align: center; padding: 80rpx; color: #b0a090; }
.chapter-list { flex: 1; padding: 0 32rpx 40rpx; box-sizing: border-box; width: 100%; }
.chapter { margin-bottom: 32rpx; width: 100%; box-sizing: border-box; }
.chapter.locked { opacity: 0.5; }
.chapter-title { font-size: 32rpx; font-weight: bold; color: #3a2e2e; margin-bottom: 16rpx; display: block; }
.level-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16rpx; width: 100%; box-sizing: border-box; }
.level-node {
  width: 100%;
  box-sizing: border-box;
  min-width: 0;
  padding: 20rpx 16rpx;
  background: #ffffff;
  border-radius: 12rpx;
  border: 2rpx solid #d4c8b8;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.level-node.unlocked { border-color: #4a90d9; }
.level-node.boss { border-color: #d94a4a; }
.level-node.locked { opacity: 0.4; background: #e8e0d0; }
.level-num { font-size: 22rpx; color: #8a7a6a; }
.level-title { font-size: 26rpx; color: #3a2e2e; margin: 4rpx 0; min-height: 36rpx; display: flex; align-items: center; text-align: center; }
.boss-tag { font-size: 20rpx; color: #fff; background: #d94a4a; border-radius: 8rpx; padding: 2rpx 10rpx; margin-top: 4rpx; }
.boss-tag-placeholder { visibility: hidden; }
.level-stars { font-size: 24rpx; color: #d4a017; }
</style>
