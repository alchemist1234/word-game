<script setup lang="ts">
import { computed } from 'vue'
import { soundMuted, toggleSound } from '../utils/sound'

const icon = computed(() => (soundMuted.value ? '🔇' : '🔊'))

function onTap(): void {
  const muted = toggleSound()
  uni.showToast({
    title: muted ? '已静音' : '声音已开启',
    icon: 'none',
    duration: 900,
  })
}
</script>

<template>
  <view class="sound-toggle" @tap.stop="onTap">
    <text class="sound-icon">{{ icon }}</text>
  </view>
</template>

<style scoped>
.sound-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48rpx;
  height: 48rpx;
  border-radius: 24rpx;
  background: #ffffff;
  border: 1rpx solid #d4c8b8;
  box-sizing: border-box;
}
.sound-icon {
  font-size: 26rpx;
  line-height: 1;
}
</style>
