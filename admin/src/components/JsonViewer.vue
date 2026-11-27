<template>
  <pre class="json-viewer">{{ pretty }}</pre>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  value: unknown
}>()

const pretty = computed(() => {
  if (props.value === null || props.value === undefined) return '-'
  try {
    return JSON.stringify(props.value, null, 2)
  } catch {
    return String(props.value)
  }
})
</script>

<style scoped>
.json-viewer {
  margin: 0;
  padding: 12px;
  background: #f6f8fa;
  border-radius: 6px;
  font-family: 'JetBrains Mono', Consolas, Menlo, monospace;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 320px;
  overflow: auto;
}
</style>
