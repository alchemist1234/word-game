import { computed, onUnmounted, ref, watch } from 'vue'
import { useGameStore } from '../store/game'
import { playCombo, playFail } from '../utils/sound'

// 需与 server/src/game/game.service.ts 的 COMBO_WINDOW_MS、match.service.ts 保持一致
const COMBO_WINDOW = 10000

/** 对战页共用的错词闪烁 + 连击进度条/音效。 */
export interface BattleFeedbackOptions {
  pauseWhen?: () => boolean
  /** 是否由 composable 负责在动画结束后清理 store 反馈；Game 页自行管理飘字时传 false。 */
  clearFeedback?: boolean
}

export function useBattleFeedback(options: BattleFeedbackOptions = {}) {
  const manageFeedback = options.clearFeedback !== false
  const store = useGameStore()
  const comboCountdownMs = ref(0)
  const failFlash = ref(false)
  let comboInterval: ReturnType<typeof setInterval> | null = null
  let failTimer: ReturnType<typeof setTimeout> | null = null
  let feedbackTimer: ReturnType<typeof setTimeout> | null = null

  const comboBarWidth = computed(
    () => `${Math.max(0, (comboCountdownMs.value / COMBO_WINDOW) * 100)}%`,
  )

  function startComboCountdown() {
    comboCountdownMs.value = COMBO_WINDOW
    if (comboInterval) clearInterval(comboInterval)
    comboInterval = setInterval(() => {
      if (options.pauseWhen?.()) return
      comboCountdownMs.value -= 100
      if (comboCountdownMs.value <= 0) {
        comboCountdownMs.value = 0
        if (comboInterval) {
          clearInterval(comboInterval)
          comboInterval = null
        }
      }
    }, 100)
  }

  watch(
    () => store.lastFeedback,
    (feedback) => {
      if (!feedback) return
      if (feedback === 'success') {
        if (store.combo >= 1) playCombo(store.combo)
        startComboCountdown()
        if (manageFeedback) {
          if (feedbackTimer) clearTimeout(feedbackTimer)
          feedbackTimer = setTimeout(() => {
            feedbackTimer = null
            store.clearFeedback()
          }, 800)
        }
      } else if (feedback === 'fail') {
        failFlash.value = true
        playFail()
        if (typeof uni.vibrateShort === 'function') {
          try {
            void Promise.resolve(uni.vibrateShort({ type: 'light' })).catch(
              () => undefined,
            )
          } catch {
            // 不支持震动的平台忽略
          }
        }
        if (failTimer) clearTimeout(failTimer)
        failTimer = setTimeout(() => {
          failTimer = null
          failFlash.value = false
          store.clearFeedback()
        }, 350)
      } else if (feedback === 'duplicate') {
        if (manageFeedback) {
          if (feedbackTimer) clearTimeout(feedbackTimer)
          feedbackTimer = setTimeout(() => {
            feedbackTimer = null
            store.clearFeedback()
          }, 600)
        }
      }
    },
  )

  onUnmounted(() => {
    if (comboInterval) clearInterval(comboInterval)
    if (failTimer) clearTimeout(failTimer)
    const hadPending = Boolean(failTimer || feedbackTimer)
    if (feedbackTimer) clearTimeout(feedbackTimer)
    // 仅在本地还有未消费反馈时清理，避免误清其它页面刚产生的反馈。
    if (hadPending) store.clearFeedback()
  })

  return { comboBarWidth, failFlash }
}
