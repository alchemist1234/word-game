<script setup lang="ts">
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { fetchPokedex, fetchPokedexTitles, type PokedexResponse } from '../../api'
import { rarityLabel } from '../../core/rarity'
import { mergePokedex } from '../../core/pokedex'

type PokedexWord = PokedexResponse['words'][number]

const data = ref<PokedexResponse | null>(null)
const loading = ref(true)
const errorMsg = ref('')
let loadSeq = 0
const groupBy = ref<'rarity' | 'length' | 'tag'>('rarity')
const page = ref(1)
const hasMore = ref(false)
const loadingMore = ref(false)
const titles = ref<Array<{ threshold: number; title: string; unlocked: boolean }>>([])
const isEmpty = computed(() => (data.value?.collected ?? 0) === 0)

async function load(reset = true): Promise<void> {
  if (!reset && (loadingMore.value || !hasMore.value)) return
  const seq = ++loadSeq
  const nextPage = reset ? 1 : page.value + 1
  if (reset) {
    loading.value = true
    errorMsg.value = ''
  } else {
    loadingMore.value = true
  }
  try {
    const [pokedexResult, titlesResult] = await Promise.allSettled([
      fetchPokedex({
        groupBy: groupBy.value,
        page: nextPage,
      }),
      reset ? fetchPokedexTitles() : Promise.resolve(null),
    ])
    if (seq !== loadSeq) return
    if (pokedexResult.status === 'fulfilled') {
      if (reset) data.value = pokedexResult.value
      else data.value = mergePokedex(data.value, pokedexResult.value)
      page.value = pokedexResult.value.page
      hasMore.value = pokedexResult.value.hasMore
    } else if (reset) {
      errorMsg.value = '图鉴加载失败，请稍后重试'
      console.error('fetchPokedex', pokedexResult.reason)
    } else {
      uni.showToast({ title: '加载更多失败，请重试', icon: 'none' })
    }
    if (titlesResult.status === 'fulfilled' && titlesResult.value) {
      titles.value = titlesResult.value.titles
    } else if (titlesResult.status === 'rejected') {
      console.error('fetchPokedexTitles', titlesResult.reason)
    }
  } finally {
    if (seq === loadSeq) {
      loading.value = false
      loadingMore.value = false
    }
  }
}

function loadMore(): void {
  if (!hasMore.value || loading.value || loadingMore.value) return
  void load(false)
}

function switchGroup(g: 'rarity' | 'length' | 'tag') {
  groupBy.value = g
  page.value = 1
  hasMore.value = false
  void load(true)
}

function onWord(w: PokedexWord) {
  uni.showModal({
    title: `${w.word} · ${rarityLabel(w.rarity)}`,
    content: w.meaning || '暂无释义',
    showCancel: false,
    confirmText: '知道了',
  })
}

onShow(() => {
  void load(true)
})
</script>

<template>
  <view class="pokedex">
    <view class="stats">
      <text class="count">已收集 {{ data?.collected ?? 0 }} / {{ data?.total ?? 0 }}</text>
      <view class="titles">
        <text v-for="t in titles" :key="t.threshold" class="title-badge" :class="{ unlocked: t.unlocked }">{{ t.title }}({{ t.threshold }})</text>
      </view>
    </view>
    <view class="tabs">
      <text class="tab" :class="{ active: groupBy === 'rarity' }" @tap="switchGroup('rarity')">稀有度</text>
      <text class="tab" :class="{ active: groupBy === 'length' }" @tap="switchGroup('length')">字数</text>
      <text class="tab" :class="{ active: groupBy === 'tag' }" @tap="switchGroup('tag')">主题</text>
    </view>
    <view v-if="errorMsg" class="error"><text>{{ errorMsg }}</text></view>
    <scroll-view v-else-if="!loading" scroll-y class="word-list">
      <template v-if="data?.groups">
        <view v-for="g in data.groups" :key="g.key" class="group">
          <text class="group-key">{{ groupBy === 'rarity' ? rarityLabel(g.key) : g.key }} ({{ g.count }})</text>
          <view class="words-grid">
            <view
              v-for="w in g.words"
              :key="w.word"
              class="word-tag"
              :class="'rarity-' + w.rarity"
              @tap="onWord(w)"
            >
              <text class="word">{{ w.word }}</text>
            </view>
          </view>
        </view>
      </template>
      <template v-else>
        <view class="words-grid">
          <view
            v-for="w in data?.words"
            :key="w.word"
            class="word-tag"
            :class="'rarity-' + w.rarity"
            @tap="onWord(w)"
          >
            <text class="word">{{ w.word }}</text>
          </view>
        </view>
      </template>
      <view v-if="isEmpty" class="empty">
        <text>还没有收集到任何词，去闯关吧！</text>
      </view>
      <view v-else-if="hasMore" class="load-more" @tap="loadMore">
        <text>{{ loadingMore ? '加载中...' : '加载更多' }}</text>
      </view>
      <view v-else class="load-end"><text>已全部加载</text></view>
    </scroll-view>
    <view v-else class="loading">加载中...</view>
  </view>
</template>

<style scoped>
.pokedex { display: flex; flex-direction: column; min-height: 100vh; background: #f5f0e8; width: 100%; box-sizing: border-box; overflow-x: hidden; }
.stats { padding: 24rpx 32rpx; box-sizing: border-box; width: 100%; }
.count { font-size: 30rpx; color: #3a2e2e; font-weight: bold; }
.titles { margin-top: 12rpx; display: flex; flex-wrap: wrap; gap: 12rpx; }
.title-badge { font-size: 20rpx; padding: 6rpx 12rpx; border-radius: 8rpx; background: #e0d8c8; color: #8a7a6a; }
.title-badge.unlocked { background: #d4a017; color: #fff; }
.tabs { display: flex; flex-direction: row; padding: 0 32rpx; gap: 24rpx; border-bottom: 1rpx solid #e0d8c8; box-sizing: border-box; width: 100%; }
.tab { padding: 16rpx 0; font-size: 26rpx; color: #8a7a6a; }
.tab.active { color: #3a2e2e; font-weight: bold; border-bottom: 4rpx solid #d4a017; }
.word-list { flex: 1; padding: 0 32rpx 40rpx; box-sizing: border-box; width: 100%; }
.group { margin-top: 20rpx; width: 100%; box-sizing: border-box; }
.group-key { font-size: 26rpx; font-weight: bold; color: #3a2e2e; margin-bottom: 12rpx; display: block; }
.words-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12rpx; width: 100%; box-sizing: border-box; }
.word-tag { display: flex; align-items: center; justify-content: center; padding: 16rpx 4rpx; background: #ffffff; border-radius: 12rpx; border: 1rpx solid #d4c8b8; border-left: 6rpx solid #d4c8b8; box-sizing: border-box; min-width: 0; }
.word-tag.rarity-idiom { border-left-color: #d4a017; background: #fffbeb; }
.word-tag.rarity-rare { border-left-color: #8e44ad; }
.word-tag.rarity-normal { border-left-color: #4a90d9; }
.word { font-size: 28rpx; font-weight: bold; color: #3a2e2e; }
.rarity-idiom .word { color: #b8860b; }
.empty { text-align: center; padding: 80rpx; color: #b0a090; }
.loading { text-align: center; padding: 80rpx; color: #b0a090; }
.error { text-align: center; padding: 80rpx; color: #d94a4a; }
.load-more { margin: 24rpx 0; padding: 20rpx; text-align: center; background: #fff; border: 1rpx solid #d4c8b8; border-radius: 12rpx; color: #4a90d9; font-size: 26rpx; }
.load-end { padding: 24rpx 0; text-align: center; color: #b0a090; font-size: 22rpx; }
</style>
