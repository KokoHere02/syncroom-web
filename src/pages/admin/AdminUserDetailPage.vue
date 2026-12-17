<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import AdminPageHeader from '../../features/admin/AdminPageHeader.vue'
import AdminStatePanel from '../../features/admin/AdminStatePanel.vue'
import AdminStatusPill from '../../features/admin/AdminStatusPill.vue'
import AdminUserActionDialog, { type AdminUserDialogAction } from '../../features/admin/AdminUserActionDialog.vue'
import {
  adminErrorMessage,
  fetchUserDetail,
  isRequestAborted,
  type AdminUserDetail,
} from '../../features/admin/api'
import {
  auditActionLabel,
  auditResultLabel,
  auditResultTone,
  formatDateTime,
  roleLabel,
  roleTone,
  userStatusLabel,
  userStatusTone,
} from '../../features/admin/format'
import { userPermissions, type AdminActor } from '../../features/admin/permissions'
import { useAccountStore } from '../../features/auth/account'
import '../../styles/admin.css'

const route = useRoute()
const account = useAccountStore()

function routeId(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    const first = value.find(item => typeof item === 'string')
    return typeof first === 'string' ? first : ''
  }
  return ''
}

const userId = computed(() => routeId(route.params.id))
const detail = ref<AdminUserDetail>()
const loading = ref(false)
const error = ref('')
const notice = ref('')
const warning = ref('')
const dialogAction = ref<AdminUserDialogAction | ''>('')
let activeController: AbortController | undefined
let requestSequence = 0

const actor = computed<AdminActor | null>(() => account.user
  ? { id: account.user.id, role: account.user.role }
  : null)

const permissions = computed(() => detail.value
  ? userPermissions(detail.value.user, actor.value)
  : {
      isSelf: false,
      isAdmin: false,
      canDisable: false,
      canRestore: false,
      canChangeRole: false,
      reason: '',
    })

const dialogOpen = computed(() => dialogAction.value !== '' && detail.value !== undefined)

const initial = computed(() => {
  const name = detail.value?.user.nickname.trim() ?? ''
  return name ? Array.from(name)[0] ?? '用' : '用'
})

const contactText = computed(() => {
  const user = detail.value?.user
  if (!user) return '—'
  return user.contact || [user.phoneMasked, user.emailMasked].filter(Boolean).join(' · ') || '未提供'
})

const countCards = computed(() => {
  const data = detail.value
  if (!data) return []
  const auditCount = data.counts.audit ?? (data.auditAvailable ? data.audit.length : undefined)
  const cards: { key: string; label: string; value: number | undefined; hint: string }[] = [
    { key: 'rooms', label: '归属房间', value: data.counts.rooms ?? data.counts.activeRooms, hint: '由该账号创建的房间' },
    { key: 'assets', label: '自有内容', value: data.counts.videos, hint: '未删除的私有与公开作品' },
    { key: 'sessions', label: '活跃设备', value: data.counts.sessions, hint: '当前有效登录设备' },
    { key: 'reports', label: '提交举报', value: data.counts.reports, hint: '该账号提交的举报总数' },
  ]
  if (auditCount !== undefined) {
    cards.push({ key: 'audit', label: '审计记录', value: auditCount, hint: '关联的治理操作数' })
  }
  return cards
})

const recentAudit = computed(() => detail.value?.audit.slice(0, 6) ?? [])

const auditLink = computed(() => {
  const id = detail.value?.user.id
  if (!id) return '/admin/audit'
  return '/admin/audit?target_type=user&target_id=' + encodeURIComponent(id)
})

function lastSeenText(ms?: number): string {
  return ms && ms > 0 ? formatDateTime(ms) : '暂无活跃记录'
}

async function load(): Promise<boolean> {
  if (!userId.value) {
    detail.value = undefined
    loading.value = false
    error.value = '缺少用户 ID，无法读取用户详情。'
    return false
  }
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  const sequence = ++requestSequence
  loading.value = true
  error.value = ''
  warning.value = ''
  try {
    const result = await fetchUserDetail(userId.value, controller.signal)
    if (controller.signal.aborted || sequence !== requestSequence) return false
    detail.value = result
    return true
  } catch (cause) {
    if (controller.signal.aborted || sequence !== requestSequence || isRequestAborted(cause)) return false
    error.value = adminErrorMessage(cause)
    return false
  } finally {
    if (sequence === requestSequence) {
      loading.value = false
      if (activeController === controller) activeController = undefined
    }
  }
}

function openAction(value: AdminUserDialogAction) {
  warning.value = ''
  dialogAction.value = value
}

function handleDialogOpen(open: boolean) {
  if (!open) dialogAction.value = ''
}

async function handleUpdated(payload: { message: string }) {
  dialogAction.value = ''
  notice.value = payload.message
  warning.value = ''
  await load()
}

async function handleStale(_payload: { message: string }) {
  notice.value = ''
  dialogAction.value = ''
  const refreshed = await load()
  warning.value = refreshed ? '账号资料已更新，请核对最新状态后重新操作。' : ''
}

async function handleForbidden(_payload: { message: string }) {
  dialogAction.value = ''
  const refreshed = await load()
  warning.value = refreshed ? '权限或账号状态已变化，已刷新当前资料。' : ''
}

watch(userId, () => {
  detail.value = undefined
  notice.value = ''
  warning.value = ''
  dialogAction.value = ''
  void load()
}, { immediate: true })

onUnmounted(() => activeController?.abort())
</script>

<template>
  <main class="admin-page admin-user-detail-page" :aria-busy="loading">
    <AdminPageHeader
      eyebrow="平台治理 · 用户管理"
      :title="detail?.user.nickname || (loading && !error ? '正在读取用户详情' : '用户详情')"
      lead="核验账号状态；高风险处置需确认后果并写入审计。"
    >
      <template #actions>
        <div class="admin-toolbar">
          <RouterLink to="/admin/users" class="admin-link-button is-plain">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M19 12H5m5-5-5 5 5 5" />
            </svg>
            返回用户列表
          </RouterLink>
          <AppButton variant="plain" :busy="loading" @click="load">刷新</AppButton>
        </div>
      </template>
    </AdminPageHeader>

    <p v-if="notice" class="admin-notice" role="status">{{ notice }}</p>
    <div v-if="warning" class="admin-inline-banner is-warning" role="alert">
      <span>{{ warning }}</span>
    </div>
    <div v-if="detail && error" class="admin-inline-banner is-error" role="alert">
      <span>刷新失败：{{ error }}。当前展示上一次成功读取的数据。</span>
      <AppButton variant="plain" :busy="loading" @click="load">重试</AppButton>
    </div>

    <AdminStatePanel
      v-if="!detail && loading"
      state="loading"
      title="正在读取用户详情…"
      description="正在核验账号状态、角色、脱敏联系方式与关联统计。"
    />
    <AdminStatePanel
      v-else-if="!detail && error"
      state="error"
      title="无法读取用户详情"
      :description="error"
      retry-label="重新加载"
      @retry="load"
    />

    <template v-if="detail">
      <section class="admin-panel admin-profile-panel" aria-labelledby="admin-profile-title">
        <div class="admin-profile-head">
          <div class="admin-profile-identity">
            <span class="admin-avatar admin-avatar--large" aria-hidden="true">{{ initial }}</span>
            <div class="admin-cell-stack">
              <div class="admin-profile-name-row">
                <h2 id="admin-profile-title">{{ detail.user.nickname || '未设置昵称' }}</h2>
                <AdminStatusPill :label="userStatusLabel(detail.user.status)" :tone="userStatusTone(detail.user.status)" />
                <AdminStatusPill :label="roleLabel(detail.user.role)" :tone="roleTone(detail.user.role)" />
                <span v-if="permissions.isSelf" class="admin-self-badge">当前账号</span>
              </div>
              <p class="admin-cell-meta">账号 <code>{{ detail.user.id }}</code></p>
            </div>
          </div>

          <div class="admin-profile-actions" role="group" aria-label="账号处置">
            <AppButton
              variant="danger"
              :disabled="!permissions.canDisable"
              @click="openAction('disable')"
            >停用账号</AppButton>
            <AppButton
              variant="allow"
              :disabled="!permissions.canRestore"
              @click="openAction('restore')"
            >恢复账号</AppButton>
            <AppButton
              variant="plain"
              :disabled="!permissions.canChangeRole"
              @click="openAction('role')"
            >调整角色</AppButton>
          </div>
        </div>

        <p v-if="permissions.reason" class="admin-profile-note">{{ permissions.reason }}</p>
        <p v-else class="admin-profile-note">停用会立即撤销会话；调整角色需复验当前管理员密码。</p>

        <div v-if="detail.user.status === 'deleted'" class="admin-inline-banner is-warning">
          <span>该账号已注销，仅保留脱敏记录，不能恢复或调整角色。</span>
        </div>
      </section>

      <div class="admin-detail-layout">
        <section class="admin-panel" aria-labelledby="admin-basic-heading">
          <header class="admin-panel-head">
            <div>
              <h2 id="admin-basic-heading">基本资料</h2>
            </div>
          </header>
          <dl class="admin-info-grid">
            <div class="admin-info-item is-wide">
              <dt>脱敏联系方式</dt>
              <dd>
                <strong class="admin-contact-value">{{ contactText }}</strong>
                <span>不提供明文查看</span>
              </dd>
            </div>
            <div class="admin-info-item">
              <dt>账号状态</dt>
              <dd><AdminStatusPill :label="userStatusLabel(detail.user.status)" :tone="userStatusTone(detail.user.status)" /></dd>
            </div>
            <div class="admin-info-item">
              <dt>当前角色</dt>
              <dd><AdminStatusPill :label="roleLabel(detail.user.role)" :tone="roleTone(detail.user.role)" /></dd>
            </div>
            <div class="admin-info-item">
              <dt>资料修订号</dt>
              <dd><span class="admin-mono">#{{ detail.user.revision }}</span></dd>
            </div>
            <div class="admin-info-item">
              <dt>注册时间</dt>
              <dd>{{ formatDateTime(detail.user.createdAtMs) }}</dd>
            </div>
            <div class="admin-info-item">
              <dt>资料更新时间</dt>
              <dd>{{ formatDateTime(detail.user.updatedAtMs) }}</dd>
            </div>
            <div class="admin-info-item">
              <dt>最近活跃</dt>
              <dd>{{ lastSeenText(detail.user.lastSeenAtMs) }}</dd>
            </div>
          </dl>
        </section>

        <section class="admin-panel" aria-labelledby="admin-count-heading">
          <header class="admin-panel-head">
            <div>
              <h2 id="admin-count-heading">关联概况</h2>
              <p>仅聚合计数，不展开私人内容</p>
            </div>
          </header>
          <div class="admin-count-grid">
            <article v-for="card in countCards" :key="card.key" class="admin-count-card">
              <span>{{ card.label }}</span>
              <strong>{{ card.value === undefined ? '—' : card.value }}</strong>
              <small>{{ card.hint }}</small>
            </article>
          </div>
        </section>
      </div>

      <section class="admin-panel" aria-labelledby="admin-user-audit-heading">
        <header class="admin-panel-head">
          <div>
            <h2 id="admin-user-audit-heading">关联操作审计</h2>
            <p>最近 6 条关联操作</p>
          </div>
          <RouterLink :to="auditLink" class="admin-link-button is-plain">
            查看全部
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 12h14m-5-5 5 5-5 5" />
            </svg>
          </RouterLink>
        </header>

        <ol v-if="recentAudit.length" class="admin-timeline">
          <li v-for="entry in recentAudit" :key="entry.id">
            <span class="admin-timeline__dot" aria-hidden="true" />
            <div class="admin-timeline__copy">
              <div class="admin-timeline__title">
                <strong>{{ auditActionLabel(entry.action) }}</strong>
                <code>{{ entry.action }}</code>
                <AdminStatusPill :label="auditResultLabel(entry.result)" :tone="auditResultTone(entry.result)" />
              </div>
              <p>{{ formatDateTime(entry.atMs) }} · {{ entry.actorName || entry.actorId || '系统' }}{{ entry.actorRole ? '（' + roleLabel(entry.actorRole) + '）' : '' }}</p>
              <p v-if="entry.reason">原因：{{ entry.reason }}</p>
            </div>
          </li>
        </ol>
        <div v-else class="admin-empty-inline">
          <p>{{ detail.auditAvailable ? '暂无关联审计记录。' : '可在操作审计中按该用户筛选查询。' }}</p>
          <RouterLink :to="auditLink" class="admin-link-button">前往操作审计</RouterLink>
        </div>
      </section>
    </template>

    <AdminUserActionDialog
      :open="dialogOpen"
      :user="detail?.user ?? null"
      :action="dialogAction"
      :actor="actor"
      @update:open="handleDialogOpen"
      @updated="handleUpdated"
      @stale="handleStale"
      @forbidden="handleForbidden"
    />
  </main>
</template>
