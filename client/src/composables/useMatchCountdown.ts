import { onUnmounted, ref, watch, type Ref } from 'vue'

type MatchPhase = 'idle' | 'queuing' | 'countdown' | 'playing' | 'finished'

const COUNTDOWN_SECONDS = 3

/** 服务端 3 秒倒计时的本地展示。 */
export function useMatchCountdown(phase: Ref<MatchPhase>) {
  const countdown = ref(0)
  let timer: ReturnType<typeof setInterval> | null = null

  function clear(): void {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }

  watch(
    phase,
    (next) => {
      clear()
      if (next !== 'countdown') {
        countdown.value = 0
        return
      }
      countdown.value = COUNTDOWN_SECONDS
      timer = setInterval(() => {
        countdown.value -= 1
        if (countdown.value <= 0) clear()
      }, 1000)
    },
    { immediate: true },
  )

  onUnmounted(clear)
  return countdown
}
