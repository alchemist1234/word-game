<template>
  <div>
    <PageHeader
      :title="word ? `收词详情 · ${word}` : '收词详情'"
      description="审核依据：网格快照 + 申请路径 + 申请人信息"
      back
    >
      <template #actions>
        <el-button :loading="loading" @click="load">刷新</el-button>
      </template>
    </PageHeader>

    <el-skeleton v-if="loading && !detail" :rows="6" animated />

    <template v-else-if="detail">
      <div class="page-card summary-card">
        <div class="summary-word">{{ detail.word }}</div>
        <el-tag :type="statusTag(detail.status)" effect="light">
          {{ statusLabel(detail.status) }}
        </el-tag>
        <div class="summary-meta">
          <span>申请人数：<strong>{{ detail.supporters }}</strong></span>
          <span>申请条数：<strong>{{ detail.applicationCount }}</strong></span>
          <span>
            词库状态：
            <strong v-if="detail.dictionary">已入库（{{ rarityLabel(detail.dictionary.rarity) }}）</strong>
            <strong v-else>未入库</strong>
          </span>
        </div>
      </div>

      <div class="page-card">
        <h3 class="section-title">申请证据</h3>
        <div v-for="(application, index) in detail.applications" :key="application.id" class="application">
          <div class="application-head">
            <div>
              <strong>#{{ index + 1 }}</strong>
              <span class="application-user">
                {{ application.nickname || '未知玩家' }}（ID {{ application.userId }}）
              </span>
              <el-tag size="small" effect="plain" type="info">
                {{ sourceLabel(application.source) }}
              </el-tag>
            </div>
            <span class="muted">{{ formatDateTime(application.createdAt) }}</span>
          </div>
          <div class="application-body">
            <EvidenceGrid :grid="application.gridSnapshot" :cells="application.cells" />
            <div class="application-info">
              <p><span class="muted">路径字数：</span>{{ application.cells?.length ?? 0 }}</p>
              <p><span class="muted">对局会话：</span><span class="mono">{{ application.matchSessionId || '-' }}</span></p>
              <p><span class="muted">网格种子：</span><span class="mono">{{ application.gridSeed || '-' }}</span></p>
              <p v-if="application.cells && application.cells.length > 0">
                <span class="muted">坐标：</span>
                <span class="mono">
                  {{ application.cells.map((cell) => `(${cell.row},${cell.col})`).join(' → ') }}
                </span>
              </p>
            </div>
          </div>
        </div>
      </div>

      <div v-if="detail.dictionary" class="page-card">
        <h3 class="section-title">词库条目</h3>
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="词">{{ detail.dictionary.word }}</el-descriptions-item>
          <el-descriptions-item label="字数">{{ detail.dictionary.length }}</el-descriptions-item>
          <el-descriptions-item label="稀有度">{{ rarityLabel(detail.dictionary.rarity) }}</el-descriptions-item>
          <el-descriptions-item label="词频">{{ formatFrequency(detail.dictionary.frequency) }}</el-descriptions-item>
          <el-descriptions-item label="标签">
            <el-tag
              v-for="tag in detail.dictionary.tags"
              :key="tag"
              size="small"
              effect="plain"
              class="tag-gap"
            >
              {{ tag }}
            </el-tag>
            <span v-if="detail.dictionary.tags.length === 0" class="muted">无</span>
          </el-descriptions-item>
          <el-descriptions-item label="释义">
            {{ detail.dictionary.meaning || '暂无释义' }}
          </el-descriptions-item>
        </el-descriptions>
      </div>

      <div class="page-card">
        <h3 class="section-title">审核</h3>
        <template v-if="detail.reviewedAt">
          <el-alert type="success" :closable="false" show-icon>
            <template #title>
              已由管理员 #{{ detail.reviewedBy ?? '-' }} 于
              {{ formatDateTime(detail.reviewedAt) }} 审核为「{{ statusLabel(detail.status) }}」
            </template>
            <p v-if="detail.reviewNote" class="review-note">备注：{{ detail.reviewNote }}</p>
          </el-alert>
        </template>
        <template v-else-if="canReview && isReviewable(detail.status)">
          <el-input
            v-model="note"
            type="textarea"
            :rows="3"
            maxlength="255"
            show-word-limit
            placeholder="审核备注：通过时可选，驳回时必填"
          />
          <div class="review-actions">
            <el-button type="success" :loading="submitting" @click="submit('approve')">
              通过并写入词库
            </el-button>
            <el-button type="danger" :loading="submitting" @click="submit('reject')">
              驳回
            </el-button>
          </div>
        </template>
        <el-alert
          v-else
          type="info"
          :closable="false"
          show-icon
          title="当前状态不可审核，或当前账号无审核权限"
        />
      </div>
    </template>

    <el-empty v-else description="未找到该词的申请" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import EvidenceGrid from '@/components/EvidenceGrid.vue'
import { wordApplyApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import {
  RARITY_LABELS,
  SOURCE_LABELS,
  WORD_APPLY_STATUS_LABELS,
  WORD_APPLY_STATUS_TAGS,
  formatDateTime,
  formatFrequency,
  type TagType,
} from '@/utils/format'
import type { WordApplyDetail } from '@/types/api'

const route = useRoute()
const auth = useAuthStore()

const detail = ref<WordApplyDetail | null>(null)
const loading = ref(false)
const submitting = ref(false)
const note = ref('')

const word = computed(() => {
  const param = route.params.word
  return Array.isArray(param) ? (param[0] ?? '') : (param ?? '')
})
const canReview = computed(() => auth.hasPermission('word_apply.review'))

function statusLabel(value: string): string {
  return WORD_APPLY_STATUS_LABELS[value] ?? value
}

function statusTag(value: string): TagType {
  return WORD_APPLY_STATUS_TAGS[value] ?? 'info'
}

function rarityLabel(value: string): string {
  return RARITY_LABELS[value] ?? value
}

function sourceLabel(value: string): string {
  return SOURCE_LABELS[value] ?? value
}

function isReviewable(value: string): boolean {
  return value === 'pending' || value === 'auto_merged'
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function load(): Promise<void> {
  if (!word.value) return
  loading.value = true
  try {
    detail.value = await wordApplyApi.detail(word.value)
  } catch (error) {
    detail.value = null
    ElMessage.error(errorText(error, '加载收词详情失败'))
  } finally {
    loading.value = false
  }
}

async function submit(action: 'approve' | 'reject'): Promise<void> {
  const current = detail.value
  if (!current) return
  const trimmed = note.value.trim()
  if (action === 'reject' && trimmed.length === 0) {
    ElMessage.warning('驳回必须填写原因')
    return
  }
  try {
    await ElMessageBox.confirm(
      action === 'approve'
        ? `确认通过「${current.word}」并写入正式词库？`
        : `确认驳回「${current.word}」？该操作不会写入词库。`,
      action === 'approve' ? '确认通过' : '确认驳回',
      {
        type: 'warning',
        confirmButtonText: action === 'approve' ? '确认通过' : '确认驳回',
        cancelButtonText: '取消',
      },
    )
  } catch {
    return
  }

  submitting.value = true
  try {
    const result =
      action === 'approve'
        ? await wordApplyApi.approve(current.word, trimmed || undefined)
        : await wordApplyApi.reject(current.word, trimmed)
    if (result.idempotent) {
      ElMessage.info('该状态已处理，无需重复操作')
    } else if (action === 'approve') {
      ElMessage.success(
        result.dictionaryCreated ? '已通过并写入词库' : '已通过（词库已存在该词，保留原词条）',
      )
    } else {
      ElMessage.success(result.dictionaryDeleted ? '已驳回并移除玩家推荐词条' : '已驳回')
    }
    if (result.refreshWarning) {
      ElMessage.warning('状态已保存，但词库缓存刷新失败，请在词库页手动重建缓存')
    }
    note.value = ''
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '审核失败'))
  } finally {
    submitting.value = false
  }
}

watch(word, () => {
  void load()
})

onMounted(() => {
  void load()
})
</script>

<style scoped>
.summary-card {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.summary-word {
  font-size: 30px;
  font-weight: 700;
  letter-spacing: 3px;
}

.summary-meta {
  display: flex;
  gap: 20px;
  flex-wrap: wrap;
  color: #606266;
}

.section-title {
  margin: 0 0 12px;
  font-size: 15px;
}

.application + .application {
  border-top: 1px dashed #e4e7ed;
  margin-top: 16px;
  padding-top: 16px;
}

.application-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.application-user {
  margin: 0 8px;
  font-weight: 500;
}

.application-body {
  display: flex;
  gap: 24px;
  flex-wrap: wrap;
}

.application-info {
  min-width: 220px;
  font-size: 13px;
}

.application-info p {
  margin: 0 0 6px;
  word-break: break-all;
}

.review-actions {
  display: flex;
  gap: 12px;
  margin-top: 12px;
}

.review-note {
  margin: 8px 0 0;
}

.tag-gap {
  margin-right: 6px;
}
</style>
