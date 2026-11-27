<template>
  <div class="page-header">
    <div class="page-header-main">
      <div class="page-header-title">
        <el-button v-if="back" link @click="goBack">← 返回</el-button>
        <h2>{{ title }}</h2>
      </div>
      <p v-if="description" class="page-header-desc">{{ description }}</p>
    </div>
    <div class="page-header-actions">
      <slot name="actions" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'

defineProps<{
  title: string
  description?: string
  back?: boolean
}>()

const router = useRouter()

function goBack(): void {
  router.back()
}
</script>

<style scoped>
.page-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}

.page-header-title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.page-header-title h2 {
  margin: 0;
  font-size: 20px;
  letter-spacing: 1px;
}

.page-header-desc {
  margin: 6px 0 0;
  color: var(--admin-text-muted);
  font-size: 13px;
}

.page-header-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
</style>
