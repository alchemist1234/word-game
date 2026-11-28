<template>
  <div>
    <PageHeader title="词库查询" description="P0 词库只读；修正词条需走导入脚本/数据变更流程。">
      <template #actions>
        <el-button
          v-if="auth.hasPermission('dictionary.refresh')"
          type="warning"
          plain
          :loading="refreshing"
          @click="refreshCache"
        >
          重建词库并刷新网格池
        </el-button>
        <el-button :loading="loading" @click="load">刷新</el-button>
      </template>
    </PageHeader>

    <div class="page-card">
      <div class="filter-bar">
        <el-input
          v-model="keyword"
          placeholder="搜索词"
          clearable
          style="width: 200px"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        />
        <el-select
          v-model="rarity"
          placeholder="稀有度"
          clearable
          style="width: 140px"
          @change="handleSearch"
        >
          <el-option
            v-for="(label, value) in RARITY_LABELS"
            :key="value"
            :label="label"
            :value="value"
          />
        </el-select>
        <el-input
          v-model="tag"
          placeholder="标签（如 player-suggest）"
          clearable
          style="width: 220px"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        />
        <el-button type="primary" @click="handleSearch">查询</el-button>
        <el-button @click="resetFilters">重置</el-button>
      </div>

      <el-table v-loading="loading" :data="rows" size="small" empty-text="没有匹配的词条">
        <el-table-column prop="word" label="词" width="130">
          <template #default="{ row }">
            <span class="word-cell">{{ row.word }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="length" label="字数" width="70" align="right" />
        <el-table-column label="稀有度" width="100">
          <template #default="{ row }">{{ rarityLabel(row.rarity) }}</template>
        </el-table-column>
        <el-table-column label="标签" min-width="160">
          <template #default="{ row }">
            <el-tag
              v-for="item in row.tags"
              :key="item"
              size="small"
              effect="plain"
              class="tag-gap"
            >
              {{ item }}
            </el-tag>
            <span v-if="row.tags.length === 0" class="muted">-</span>
          </template>
        </el-table-column>
        <el-table-column label="词频" width="110" align="right">
          <template #default="{ row }">{{ formatFrequency(row.frequency) }}</template>
        </el-table-column>
        <el-table-column label="释义" min-width="200">
          <template #default="{ row }">
            <span class="meaning-cell">{{ row.meaning || '暂无释义' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="80" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row)">详情</el-button>
          </template>
        </el-table-column>
      </el-table>

      <div class="table-footer">
        <el-pagination
          v-model:current-page="page"
          v-model:page-size="pageSize"
          :total="total"
          :page-sizes="[20, 50, 100]"
          layout="total, sizes, prev, pager, next"
          @current-change="load"
          @size-change="handleSizeChange"
        />
      </div>
    </div>

    <el-drawer v-model="drawerVisible" title="词条详情" size="420px">
      <el-descriptions v-if="current" :column="1" border size="small">
        <el-descriptions-item label="词">{{ current.word }}</el-descriptions-item>
        <el-descriptions-item label="字数">{{ current.length }}</el-descriptions-item>
        <el-descriptions-item label="稀有度">{{ rarityLabel(current.rarity) }}</el-descriptions-item>
        <el-descriptions-item label="词频">{{ formatFrequency(current.frequency) }}</el-descriptions-item>
        <el-descriptions-item label="标签">
          <el-tag
            v-for="item in current.tags"
            :key="item"
            size="small"
            effect="plain"
            class="tag-gap"
          >
            {{ item }}
          </el-tag>
          <span v-if="current.tags.length === 0" class="muted">无</span>
        </el-descriptions-item>
        <el-descriptions-item label="释义">{{ current.meaning || '暂无释义' }}</el-descriptions-item>
      </el-descriptions>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import { dictionaryApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import { RARITY_LABELS, formatFrequency } from '@/utils/format'
import type { DictionaryItem } from '@/types/api'

const auth = useAuthStore()

const keyword = ref('')
const rarity = ref('')
const tag = ref('')
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const rows = ref<DictionaryItem[]>([])
const loading = ref(false)
const refreshing = ref(false)
const drawerVisible = ref(false)
const current = ref<DictionaryItem | null>(null)

function rarityLabel(value: string): string {
  return RARITY_LABELS[value] ?? value
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await dictionaryApi.list({
      q: keyword.value.trim() || undefined,
      rarity: rarity.value || undefined,
      tag: tag.value.trim() || undefined,
      page: page.value,
      pageSize: pageSize.value,
    })
    rows.value = result.list
    total.value = result.total
  } catch (error) {
    ElMessage.error(errorText(error, '词库加载失败'))
  } finally {
    loading.value = false
  }
}

function handleSearch(): void {
  page.value = 1
  void load()
}

function handleSizeChange(): void {
  page.value = 1
  void load()
}

function resetFilters(): void {
  keyword.value = ''
  rarity.value = ''
  tag.value = ''
  page.value = 1
  void load()
}

function openDetail(row: DictionaryItem): void {
  current.value = row
  drawerVisible.value = true
}

async function refreshCache(): Promise<void> {
  try {
    await ElMessageBox.confirm(
      '将重建所有实例的内存词库索引并重建网格池；进行中的对局不受影响。确认继续？',
      '重建词库并刷新网格池',
      { type: 'warning', confirmButtonText: '确认重建', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  refreshing.value = true
  try {
    const result = await dictionaryApi.refresh()
    const versionText = result.version ? `（版本 ${result.version}）` : ''
    ElMessage.success(
      `词库缓存已重建${versionText}，共 ${result.words} 条；网格池正在后台重建`,
    )
  } catch (error) {
    ElMessage.error(errorText(error, '重建词库缓存失败'))
  } finally {
    refreshing.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<style scoped>
.tag-gap {
  margin-right: 6px;
}

.meaning-cell {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
