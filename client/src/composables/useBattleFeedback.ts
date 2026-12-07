import { onUnmounted, ref, watch } from 'vue'
import { useGameStore } from '../store/game'
import { playFail, playSuccess } from '../utils/sound'

/** 对战页共用的错词闪烁 + 音效。 */
export interface BattleFeedbackOptions {
  clearFeedback?: boolean
}

export function useBattleFeedback(options: BattleFeedbackOptions = {}) {
  const manageFeedback = options.clearFeedback !== false
  const store = useGameStore()
  const failFlash = ref(false)
  const floatVisible = ref(false)
  const floatScore = ref<number | null>(null)
  let failTimer: ReturnType<typeof setTimeout> | null = null
  let feedbackTimer: ReturnType<typeof setTimeout> | null = null
  let floatTimer: ReturnType<typeof setTimeout> | null = null

  /** 新一轮反馈开始前取消旧计时，避免旧状态把新反馈提前清掉。 */
  function clearTimers() {
    if (failTimer) {
      clearTimeout(failTimer)
      failTimer = null
    }
    if (feedbackTimer) {
      clearTimeout(feedbackTimer)
      feedbackTimer = null
    }
    if (floatTimer) {
      clearTimeout(floatTimer)
      floatTimer = null
    }
  }

  watch(
    () => store.lastFeedback,
    (feedback) => {
      if (!feedback) return
      clearTimers()
      failFlash.value = false
      floatVisible.value = false
      if (feedback === 'success') {
        if (manageFeedback) {
          // Game 页自行播放成功音效并接管反馈清理（clearFeedback=false）
          playSuccess()
          floatScore.value = store.lastFloatScore
          if (floatScore.value !== null) {
            floatVisible.value = true
            floatTimer = setTimeout(() => {
              floatTimer = null
              floatVisible.value = false
            }, 800)
          }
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
        failTimer = setTimeout(() => {
          failTimer = null
          failFlash.value = false
          store.clearFeedback()
        }, 350)
      } else if (feedback === 'duplicate') {
        if (manageFeedback) {
          feedbackTimer = setTimeout(() => {
            feedbackTimer = null
            store.clearFeedback()
          }, 600)
        }
      }
    },
  )

  onUnmounted(() => {
    if (failTimer) clearTimeout(failTimer)
    if (floatTimer) clearTimeout(floatTimer)
    const hadPending = Boolean(failTimer || feedbackTimer)
    if (feedbackTimer) clearTimeout(feedbackTimer)
    // 仅在本地还有未消费反馈时清理，避免误清其它页面刚产生的反馈。
    if (hadPending) store.clearFeedback()
  })

  return { failFlash, floatVisible, floatScore }
}
