import { onUnmounted, ref } from 'vue'
import {
  cancelMatchQueue,
  matchQueueStatus,
  queueMatch,
  type MatchQueueResponse,
} from '../api'

export interface MatchQueueOptions {
  size?: 2 | 4
  mode?: string
  onMatched: (response: MatchQueueResponse) => boolean
  timeoutMessage?: string
}

/** 对战页共用的入队、轮询、取消与超时状态。 */
export function useMatchQueue(options: MatchQueueOptions) {
  const size = options.size ?? 2
  const queueSize = size === 4 ? 4 : undefined
  const queuing = ref(false)
  const queueError = ref('')
  const queueProgress = ref<NonNullable<MatchQueueResponse['progress']> | null>(null)
  let queueTimer: ReturnType<typeof setInterval> | null = null
  let polling = false
  let matchedMisses = 0
  let queueSeq = 0

  function stopQueue(): void {
    queueSeq += 1
    polling = false
    if (queueTimer) {
      clearInterval(queueTimer)
      queueTimer = null
    }
    queuing.value = false
    queueProgress.value = null
  }

  async function startQueue(): Promise<void> {
    stopQueue()
    const seq = queueSeq
    matchedMisses = 0
    queuing.value = true
    queueError.value = ''
    queueProgress.value = null
    try {
      let payload: { size?: number; mode?: string } = {}
      if (size === 4) payload = { size: 4 }
      else if (options.mode) payload = { mode: options.mode }
      await queueMatch(payload)
      if (seq !== queueSeq) return
    } catch {
      queueError.value = '匹配入队失败，请稍后重试'
      queuing.value = false
      return
    }
    queueTimer = setInterval(async () => {
      if (polling || !queueTimer) return
      polling = true
      try {
        const response = await matchQueueStatus(queueSize)
        if (!queueTimer || seq !== queueSeq) return
        if (response.status === 'timeout') {
          stopQueue()
          // 保留排队区块以展示错误和返回按钮，但不再轮询。
          queuing.value = true
          queueError.value =
            options.timeoutMessage ?? '未匹配到对手，请重试'
          return
        }
        queueProgress.value = response.progress ?? null
        if (response.status === 'matched') {
          let applied = false
          try {
            applied = options.onMatched(response)
          } catch (error) {
            console.error('[match] apply matched data failed', error)
          }
          if (applied) {
            matchedMisses = 0
            stopQueue()
          } else {
            matchedMisses += 1
            if (matchedMisses >= 3) {
              stopQueue()
              queuing.value = true
              queueError.value = '对局数据同步失败，请返回重试'
            }
          }
        }
      } catch {
        // 瞬时错误忽略，继续轮询
      } finally {
        polling = false
      }
    }, 1000)
  }

  async function cancelQueue(): Promise<void> {
    stopQueue()
    try {
      await cancelMatchQueue(queueSize)
    } catch {
      // 取消失败不阻塞离开页面
    }
  }

  onUnmounted(stopQueue)

  return { queuing, queueError, queueProgress, startQueue, stopQueue, cancelQueue }
}
