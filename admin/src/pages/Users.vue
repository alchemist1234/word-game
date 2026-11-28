<template>
  <div>
    <PageHeader
      title="用户管理"
      description="查询玩家、查看资产与对局、封禁/限制登录、改名、强制下线与内部备注。手机号按脱敏展示。"
    >
      <template #actions>
        <el-button :loading="loading" @click="load">刷新</el-button>
      </template>
    </PageHeader>

    <div class="page-card">
      <div class="filter-bar">
        <el-input
          v-model="keyword"
          placeholder="用户 ID / 手机号（精确）/ 昵称"
          clearable
          style="width: 260px"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        />
        <el-select
          v-model="status"
          placeholder="账号状态"
          clearable
          style="width: 130px"
          @change="handleSearch"
        >
          <el-option label="正常" value="active" />
          <el-option label="受限" value="banned" />
        </el-select>
        <el-button type="primary" @click="handleSearch">查询</el-button>
        <el-button @click="resetFilters">重置</el-button>
      </div>

      <el-table v-loading="loading" :data="rows" size="small" empty-text="没有匹配的玩家">
        <el-table-column prop="id" label="ID" width="80" />
        <el-table-column prop="nickname" label="昵称" min-width="140">
          <template #default="{ row }">{{ row.nickname || '-' }}</template>
        </el-table-column>
        <el-table-column label="手机号" width="130">
          <template #default="{ row }">{{ row.phoneMasked || '-' }}</template>
        </el-table-column>
        <el-table-column label="等级/段位" width="110">
          <template #default="{ row }">Lv.{{ row.level }} · 段位 {{ row.rankTier }}</template>
        </el-table-column>
        <el-table-column label="金币/钻石" width="120">
          <template #default="{ row }">{{ row.coins }} / {{ row.diamonds }}</template>
        </el-table-column>
        <el-table-column label="体力" width="70">
          <template #default="{ row }">{{ row.stamina }}</template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="row.restricted ? 'danger' : 'success'">
              {{ row.restricted ? '受限' : '正常' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="注册时间" width="160">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="80" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row.id)">管理</el-button>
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

    <el-drawer v-model="detailVisible" title="玩家详情" size="640px">
      <template v-if="detail">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="ID">{{ detail.id }}</el-descriptions-item>
          <el-descriptions-item label="昵称">{{ detail.nickname || '-' }}</el-descriptions-item>
          <el-descriptions-item label="手机号">{{ detail.phoneMasked || '-' }}</el-descriptions-item>
          <el-descriptions-item label="状态">
            <el-tag size="small" :type="detail.restricted ? 'danger' : 'success'">
              {{ detail.restricted ? '受限' : '正常' }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="等级/经验">
            Lv.{{ detail.level }} · {{ detail.exp }} exp
          </el-descriptions-item>
          <el-descriptions-item label="段位/积分">
            {{ detail.rankTier }} / {{ detail.rankScore }}
          </el-descriptions-item>
          <el-descriptions-item label="金币/钻石">
            {{ detail.coins }} / {{ detail.diamonds }}
          </el-descriptions-item>
          <el-descriptions-item label="体力">{{ detail.stamina }}</el-descriptions-item>
          <el-descriptions-item label="章节">{{ detail.chapterCurrent }}</el-descriptions-item>
          <el-descriptions-item label="注册时间">
            {{ formatDateTime(detail.createdAt) }}
          </el-descriptions-item>
          <el-descriptions-item label="登录平台" :span="2">
            {{ detail.authPlatforms.length > 0 ? detail.authPlatforms.join('、') : '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="图鉴/通关">
            {{ detail.collectedWords }} 词 · {{ detail.levelsCleared }} 关
          </el-descriptions-item>
          <el-descriptions-item label="对局/每日">
            {{ detail.recentMatches.length }} 场 · {{ detail.recentDaily.length }} 次
          </el-descriptions-item>
        </el-descriptions>

        <div class="action-bar">
          <el-button v-if="canBan" type="danger" plain @click="openRestrict">封禁/限制</el-button>
          <el-button v-if="canRename" @click="openRename">改名</el-button>
          <el-button v-if="canForceLogout" type="warning" plain @click="forceLogout">
            强制下线
          </el-button>
        </div>

        <h4 class="section-title">
          经济流水
          <el-button v-if="canAdjust" link type="primary" @click="openAdjust">调整</el-button>
        </h4>
        <el-table
          v-if="canReadEconomy"
          v-loading="ledgerLoading"
          :data="ledgerRows"
          size="small"
          empty-text="暂无流水"
        >
          <el-table-column label="时间" width="150">
            <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
          </el-table-column>
          <el-table-column label="类型" width="110">
            <template #default="{ row }">{{ labelOf(LEDGER_CURRENCY_LABELS, row.currency) }}</template>
          </el-table-column>
          <el-table-column label="变动" width="90">
            <template #default="{ row }">
              <span :class="row.delta > 0 ? 'positive' : 'negative'">
                {{ row.delta > 0 ? '+' : '' }}{{ row.delta }}
              </span>
            </template>
          </el-table-column>
          <el-table-column label="余额" width="100">
            <template #default="{ row }">{{ row.balanceBefore }} → {{ row.balanceAfter }}</template>
          </el-table-column>
          <el-table-column label="来源" width="110">
            <template #default="{ row }">{{ labelOf(LEDGER_SOURCE_LABELS, row.source) }}</template>
          </el-table-column>
          <el-table-column prop="reason" label="原因" min-width="160" />
          <el-table-column label="状态" width="90">
            <template #default="{ row }">
              <el-tag size="small" :type="ledgerStatusTag(row.status)">
                {{ labelOf(LEDGER_STATUS_LABELS, row.status) }}
              </el-tag>
            </template>
          </el-table-column>
        </el-table>

        <h4 class="section-title">最近对局</h4>
        <el-table :data="detail.recentMatches" size="small" empty-text="暂无对局">
          <el-table-column label="时间" width="150">
            <template #default="{ row }">{{ formatDateTime(row.startedAt) }}</template>
          </el-table-column>
          <el-table-column prop="mode" label="模式" width="100" />
          <el-table-column prop="score" label="得分" width="70" />
          <el-table-column prop="rank" label="名次" width="70" />
          <el-table-column prop="maxCombo" label="连击" width="70" />
        </el-table>

        <h4 class="section-title">每日挑战</h4>
        <el-table :data="detail.recentDaily" size="small" empty-text="暂无记录">
          <el-table-column prop="date" label="日期" width="120" />
          <el-table-column prop="score" label="得分" width="80" />
          <el-table-column prop="maxCombo" label="连击" width="80" />
          <el-table-column prop="foundCount" label="找词" width="80" />
        </el-table>

        <h4 class="section-title">限制记录</h4>
        <el-empty v-if="detail.restrictions.length === 0" description="暂无限制" :image-size="60" />
        <div
          v-for="restriction in detail.restrictions"
          :key="restriction.id"
          class="restriction"
          :class="{ active: restriction.status === 'active' }"
        >
          <div class="restriction-head">
            <el-tag size="small" :type="restriction.type === 'ban' ? 'danger' : 'warning'">
              {{ labelOf(RESTRICTION_TYPE_LABELS, restriction.type) }}
            </el-tag>
            <el-tag size="small" :type="restriction.status === 'active' ? 'success' : 'info'">
              {{ labelOf(RESTRICTION_STATUS_LABELS, restriction.status) }}
            </el-tag>
            <span class="muted small">
              {{ formatDateTime(restriction.startsAt) }} →
              {{ restriction.endsAt ? formatDateTime(restriction.endsAt) : '永久' }}
            </span>
            <el-button
              v-if="canBan && restriction.status === 'active'"
              link
              type="primary"
              @click="revoke(restriction)"
            >
              解除
            </el-button>
          </div>
          <div class="restriction-body">{{ restriction.reason }}</div>
          <div class="muted small">
            操作人：{{ restriction.createdByName || '-' }}
            <template v-if="restriction.revokedAt">
              · 解除人：{{ restriction.revokedByName || '-' }}（{{ formatDateTime(restriction.revokedAt) }}）
            </template>
          </div>
        </div>

        <h4 class="section-title">管理员备注</h4>
        <div v-if="canNote" class="note-input">
          <el-input
            v-model="noteText"
            type="textarea"
            :rows="2"
            maxlength="1000"
            show-word-limit
            placeholder="仅管理端可见的备注"
          />
          <el-button
            type="primary"
            :loading="acting"
            :disabled="noteText.trim().length === 0"
            @click="submitNote"
          >
            添加备注
          </el-button>
        </div>
        <el-empty v-if="detail.notes.length === 0" description="暂无备注" :image-size="60" />
        <div v-for="note in detail.notes" :key="note.id" class="note">
          <div class="muted small">
            {{ note.adminName || '-' }} · {{ formatDateTime(note.createdAt) }}
          </div>
          <div class="note-body">{{ note.content }}</div>
        </div>
      </template>
    </el-drawer>

    <el-dialog v-model="restrictVisible" title="封禁 / 限制登录" width="480px">
      <el-form label-position="top">
        <el-form-item label="限制类型">
          <el-radio-group v-model="restrictForm.type">
            <el-radio value="ban">封禁（立即踢下线，禁止登录与接口）</el-radio>
            <el-radio value="login_block">仅禁止新登录</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="时长">
          <el-select v-model="restrictForm.durationHours" style="width: 100%">
            <el-option label="永久" :value="0" />
            <el-option label="1 天" :value="24" />
            <el-option label="3 天" :value="72" />
            <el-option label="7 天" :value="168" />
            <el-option label="30 天" :value="720" />
          </el-select>
        </el-form-item>
        <el-form-item label="原因（必填）">
          <el-input
            v-model="restrictForm.reason"
            type="textarea"
            :rows="3"
            maxlength="255"
            show-word-limit
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="restrictVisible = false">取消</el-button>
        <el-button
          type="danger"
          :loading="acting"
          :disabled="restrictForm.reason.trim().length === 0"
          @click="submitRestrict"
        >
          确认限制
        </el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="adjustVisible" title="调整货币 / 体力" width="460px">
      <el-form label-position="top">
        <el-form-item label="类型">
          <el-select v-model="adjustForm.currency" style="width: 100%">
            <el-option label="金币" value="coins" />
            <el-option label="钻石" value="diamonds" />
            <el-option label="体力（0-5）" value="stamina" />
          </el-select>
        </el-form-item>
        <el-form-item label="变动值（扣减填负数）">
          <el-input-number v-model="adjustForm.delta" :step="1" :precision="0" :controls="false" style="width: 100%" />
        </el-form-item>
        <el-form-item label="原因（必填，写入流水）">
          <el-input
            v-model="adjustForm.reason"
            type="textarea"
            :rows="3"
            maxlength="255"
            show-word-limit
          />
        </el-form-item>
        <el-alert
          type="info"
          :closable="false"
          show-icon
          title="超过阈值的调整会进入「经济审批」，需另一位管理员复核后才会入账。"
        />
      </el-form>
      <template #footer>
        <el-button @click="adjustVisible = false">取消</el-button>
        <el-button
          type="primary"
          :loading="adjusting"
          :disabled="adjustForm.reason.trim().length === 0 || adjustForm.delta === 0"
          @click="submitAdjust"
        >
          提交调整
        </el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="renameVisible" title="修改昵称" width="420px">
      <el-form label-position="top">
        <el-form-item label="新昵称">
          <el-input v-model="renameValue" maxlength="32" show-word-limit />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="renameVisible = false">取消</el-button>
        <el-button
          type="primary"
          :loading="acting"
          :disabled="renameValue.trim().length === 0"
          @click="submitRename"
        >
          保存
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import { economyApi, playerUserApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import {
  LEDGER_CURRENCY_LABELS,
  LEDGER_SOURCE_LABELS,
  LEDGER_STATUS_LABELS,
  RESTRICTION_STATUS_LABELS,
  RESTRICTION_TYPE_LABELS,
  formatDateTime,
  type TagType,
} from '@/utils/format'
import type {
  AdminPlayerDetail,
  AdminPlayerItem,
  AdminPlayerRestriction,
  LedgerItem,
} from '@/types/api'

const auth = useAuthStore()
const canBan = computed(() => auth.hasPermission('user.ban'))
const canRename = computed(() => auth.hasPermission('user.nickname'))
const canForceLogout = computed(() => auth.hasPermission('user.force_logout'))
const canNote = computed(() => auth.hasPermission('user.note'))
const canAdjust = computed(() => auth.hasPermission('economy.adjust'))
const canReadEconomy = computed(() => auth.hasPermission('economy.read'))

const keyword = ref('')
const status = ref('')
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const rows = ref<AdminPlayerItem[]>([])
const loading = ref(false)

const detailVisible = ref(false)
const detail = ref<AdminPlayerDetail | null>(null)
const acting = ref(false)
const noteText = ref('')

const restrictVisible = ref(false)
const restrictForm = reactive({
  type: 'ban' as 'ban' | 'login_block',
  durationHours: 0,
  reason: '',
})

const renameVisible = ref(false)
const renameValue = ref('')

const ledgerRows = ref<LedgerItem[]>([])
const ledgerLoading = ref(false)
const adjustVisible = ref(false)
const adjusting = ref(false)
const adjustForm = reactive({
  currency: 'coins' as 'coins' | 'diamonds' | 'stamina',
  delta: 0,
  reason: '',
})

function labelOf(labels: Record<string, string>, value: string): string {
  return labels[value] ?? value
}

function ledgerStatusTag(status: string): TagType {
  if (status === 'applied') return 'success'
  if (status === 'pending_approval') return 'warning'
  return 'info'
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await playerUserApi.list({
      q: keyword.value.trim() || undefined,
      status: status.value || undefined,
      page: page.value,
      pageSize: pageSize.value,
    })
    rows.value = result.list
    total.value = result.total
  } catch (error) {
    ElMessage.error(errorText(error, '用户列表加载失败'))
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
  status.value = ''
  page.value = 1
  void load()
}

async function loadLedger(id: number): Promise<void> {
  if (!canReadEconomy.value) return
  ledgerLoading.value = true
  try {
    const result = await economyApi.userLedger(id, { page: 1, pageSize: 10 })
    ledgerRows.value = result.list
  } catch (error) {
    ElMessage.error(errorText(error, '经济流水加载失败'))
  } finally {
    ledgerLoading.value = false
  }
}

async function openDetail(id: number): Promise<void> {
  try {
    detail.value = await playerUserApi.detail(id)
    noteText.value = ''
    ledgerRows.value = []
    detailVisible.value = true
    await loadLedger(id)
  } catch (error) {
    ElMessage.error(errorText(error, '用户详情加载失败'))
  }
}

function applyDetail(next: AdminPlayerDetail): void {
  detail.value = next
  void load()
  void loadLedger(next.id)
}

function openAdjust(): void {
  adjustForm.currency = 'coins'
  adjustForm.delta = 0
  adjustForm.reason = ''
  adjustVisible.value = true
}

async function submitAdjust(): Promise<void> {
  if (!detail.value) return
  if (adjustForm.delta === 0) {
    ElMessage.warning('变动值不能为 0')
    return
  }
  adjusting.value = true
  try {
    const entry = await economyApi.adjust(detail.value.id, {
      currency: adjustForm.currency,
      delta: adjustForm.delta,
      reason: adjustForm.reason.trim(),
      idempotencyKey: crypto.randomUUID(),
    })
    adjustVisible.value = false
    ElMessage.success(
      entry.status === 'pending_approval'
        ? '已提交经济审批，需另一位管理员复核后入账'
        : `已调整，余额变为 ${entry.balanceAfter}`,
    )
    detail.value = await playerUserApi.detail(detail.value.id)
    await loadLedger(detail.value.id)
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '调整失败'))
  } finally {
    adjusting.value = false
  }
}

function openRestrict(): void {
  restrictForm.type = 'ban'
  restrictForm.durationHours = 0
  restrictForm.reason = ''
  restrictVisible.value = true
}

async function submitRestrict(): Promise<void> {
  if (!detail.value) return
  acting.value = true
  try {
    const next = await playerUserApi.restrict(detail.value.id, {
      type: restrictForm.type,
      reason: restrictForm.reason.trim(),
      durationHours: restrictForm.durationHours || undefined,
    })
    restrictVisible.value = false
    applyDetail(next)
    ElMessage.success('限制已生效')
  } catch (error) {
    ElMessage.error(errorText(error, '限制失败'))
  } finally {
    acting.value = false
  }
}

async function revoke(restriction: AdminPlayerRestriction): Promise<void> {
  if (!detail.value) return
  try {
    await ElMessageBox.confirm(
      `确认解除该${labelOf(RESTRICTION_TYPE_LABELS, restriction.type)}？`,
      '解除限制',
      { type: 'warning', confirmButtonText: '确认解除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  acting.value = true
  try {
    const next = await playerUserApi.revokeRestriction(detail.value.id, restriction.id)
    applyDetail(next)
    ElMessage.success('已解除')
  } catch (error) {
    ElMessage.error(errorText(error, '解除失败'))
  } finally {
    acting.value = false
  }
}

function openRename(): void {
  renameValue.value = detail.value?.nickname ?? ''
  renameVisible.value = true
}

async function submitRename(): Promise<void> {
  if (!detail.value) return
  acting.value = true
  try {
    const next = await playerUserApi.rename(detail.value.id, renameValue.value.trim())
    renameVisible.value = false
    applyDetail(next)
    ElMessage.success('昵称已更新')
  } catch (error) {
    ElMessage.error(errorText(error, '改名失败'))
  } finally {
    acting.value = false
  }
}

async function forceLogout(): Promise<void> {
  if (!detail.value) return
  try {
    await ElMessageBox.confirm(
      '确认强制下线？该玩家当前登录状态会立即失效，需要重新登录。',
      '强制下线',
      { type: 'warning', confirmButtonText: '确认下线', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  acting.value = true
  try {
    const next = await playerUserApi.forceLogout(detail.value.id)
    applyDetail(next)
    ElMessage.success('已强制下线')
  } catch (error) {
    ElMessage.error(errorText(error, '强制下线失败'))
  } finally {
    acting.value = false
  }
}

async function submitNote(): Promise<void> {
  if (!detail.value) return
  const content = noteText.value.trim()
  if (!content) return
  acting.value = true
  try {
    const next = await playerUserApi.addNote(detail.value.id, content)
    noteText.value = ''
    applyDetail(next)
    ElMessage.success('备注已添加')
  } catch (error) {
    ElMessage.error(errorText(error, '添加备注失败'))
  } finally {
    acting.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<style scoped>
.action-bar {
  display: flex;
  gap: 10px;
  margin-top: 16px;
  flex-wrap: wrap;
}

.section-title {
  margin: 18px 0 8px;
  font-size: 14px;
}

.small {
  font-size: 12px;
}

.restriction {
  border: 1px solid #e4e7ed;
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 8px;
}

.restriction.active {
  border-color: #f56c6c;
  background: #fef0f0;
}

.restriction-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.restriction-body,
.note-body {
  margin: 6px 0;
  white-space: pre-wrap;
  line-height: 1.6;
}

.note-input {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 12px;
}

.positive {
  color: #67c23a;
  font-weight: 600;
}

.negative {
  color: #f56c6c;
  font-weight: 600;
}

.note {
  border-left: 3px solid #dcdfe6;
  padding: 4px 10px;
  margin-bottom: 10px;
}
</style>
