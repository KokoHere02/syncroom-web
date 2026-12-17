<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import AdminPageHeader from '../../features/admin/AdminPageHeader.vue'
import AdminPagination from '../../features/admin/AdminPagination.vue'
import AdminStatePanel from '../../features/admin/AdminStatePanel.vue'
import AdminStatusPill from '../../features/admin/AdminStatusPill.vue'
import {
  adminErrorMessage,
  fetchUsers,
  isRequestAborted,
  type AdminUser,
} from '../../features/admin/api'
import {
  formatDateTime,
  roleLabel,
  roleTone,
  userStatusLabel,
  userStatusTone,
} from '../../features/admin/format'
import '../../styles/admin.css'

const route = useRoute()

function queryText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function initialStatus(value: string): string {
  return ['active', 'disabled', 'deleted'].includes(value) ? value : 'all'
}

function initialRole(value: string): string {
  return ['user', 'operator', 'admin'].includes(value) ? value : 'all'
}

const q = ref(queryText(route.query.q).trim())
const status = ref(initialStatus(queryText(route.query.status)))
const role = ref(initialRole(queryText(route.query.role)))
const users = ref<AdminUser[]>([])
const nextCursor = ref('')
const loading = ref(false)
const loadingMore = ref(false)
const error = ref('')
const loadMoreError = ref('')
const hasPendingSearch = ref(false)
let searchTimer: ReturnType<typeof setTimeout> | undefined
let activeController: AbortController | undefined
let requestSequence = 0

const statusOptions = [
  { value: 'all', label: '全部状态' },
  { value: 'active', label: '正常' },
  { value: 'disabled', label: '已停用' },
  { value: 'deleted', label: '已注销' },
]

const roleOptions = [
  { value: 'all', label: '全部角色' },
  { value: 'user', label: '普通用户' },
  { value: 'operator', label: '运营人员' },
  { value: 'admin', label: '平台管理员' },
]

const hasActiveFilters = computed(() =>
  q.value.trim() !== '' || status.value !== 'all' || role.value !== 'all',
)

function initial(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '用'
  return Array.from(trimmed)[0] ?? '用'
}

function contactText(user: AdminUser): string {
  return user.contact || [user.phoneMasked, user.emailMasked].filter(Boolean).join(' · ') || '未提供'
}

function lastSeenText(user: AdminUser): string {
  return user.lastSeenAtMs && user.lastSeenAtMs > 0
    ? formatDateTime(user.lastSeenAtMs)
    : '暂无活跃记录'
}

function clearSearchTimer() {
  if (searchTimer !== undefined) {
    clearTimeout(searchTimer)
    searchTimer = undefined
  }
}

function scheduleSearch() {
  clearSearchTimer()
  hasPendingSearch.value = true
  searchTimer = setTimeout(() => {
    searchTimer = undefined
    void loadFirst()
  }, 280)
}

function submitSearch() {
  clearSearchTimer()
  void loadFirst()
}

async function loadFirst() {
  clearSearchTimer()
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  const sequence = ++requestSequence
  users.value = []
  nextCursor.value = ''
  error.value = ''
  loadMoreError.value = ''
  hasPendingSearch.value = false
  loading.value = true
  loadingMore.value = false
  try {
    const page = await fetchUsers({
      q: q.value.trim(),
      status: status.value === 'all' ? '' : status.value,
      role: role.value === 'all' ? '' : role.value,
      cursor: '',
    }, controller.signal)
    if (controller.signal.aborted || sequence !== requestSequence) return
    users.value = page.items
    nextCursor.value = page.nextCursor
  } catch (cause) {
    if (controller.signal.aborted || sequence !== requestSequence || isRequestAborted(cause)) return
    error.value = adminErrorMessage(cause)
  } finally {
    if (sequence === requestSequence) {
      loading.value = false
      if (activeController === controller) activeController = undefined
    }
  }
}

function changeStatus(value: string) {
  if (!statusOptions.some(option => option.value === value)) return
  status.value = value
  clearSearchTimer()
  void loadFirst()
}

function changeRole(value: string) {
  if (!roleOptions.some(option => option.value === value)) return
  role.value = value
  clearSearchTimer()
  void loadFirst()
}

function resetFilters() {
  clearSearchTimer()
  q.value = ''
  status.value = 'all'
  role.value = 'all'
  void loadFirst()
}

function refresh() {
  if (!loading.value) void loadFirst()
}

async function loadMore() {
  if (loading.value || loadingMore.value || !nextCursor.value) return
  if (hasPendingSearch.value) {
    await loadFirst()
    return
  }
  const sequence = requestSequence
  const cursor = nextCursor.value
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  loadingMore.value = true
  loadMoreError.value = ''
  try {
    const page = await fetchUsers({
      q: q.value.trim(),
      status: status.value === 'all' ? '' : status.value,
      role: role.value === 'all' ? '' : role.value,
      cursor,
    }, controller.signal)
    if (controller.signal.aborted || sequence !== requestSequence) return
    const knownIds = new Set(users.value.map(user => user.id))
    users.value = [...users.value, ...page.items.filter(user => !knownIds.has(user.id))]
    nextCursor.value = page.nextCursor
  } catch (cause) {
    if (controller.signal.aborted || sequence !== requestSequence || isRequestAborted(cause)) return
    loadMoreError.value = adminErrorMessage(cause)
  } finally {
    if (sequence === requestSequence) {
      loadingMore.value = false
      if (activeController === controller) activeController = undefined
    }
  }
}

onMounted(() => {
  void loadFirst()
})

onUnmounted(() => {
  clearSearchTimer()
  activeController?.abort()
})
</script>

<template>
  <main class="admin-page admin-users-page" :aria-busy="loading || loadingMore">
    <AdminPageHeader
      eyebrow="平台治理"
      title="用户管理"
      lead="检索账号、核验状态与角色，并追踪高风险治理动作。"
    >
      <template #actions>
        <div class="admin-toolbar">
          <AppButton variant="plain" :busy="loading" @click="refresh">
            <svg class="admin-button-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20 6v5h-5M4 18v-5h5" />
              <path d="M18.5 9A7.5 7.5 0 0 0 5.7 6.2L4 11m16 2-1.7 4.8A7.5 7.5 0 0 1 5.5 15" />
            </svg>
            刷新
          </AppButton>
        </div>
      </template>
    </AdminPageHeader>

    <form class="admin-filter-bar" aria-label="筛选用户" @submit.prevent="submitSearch">
      <label class="admin-field admin-field--grow">
        <span>搜索用户</span>
        <input
          v-model="q"
          class="admin-input"
          type="search"
          enterkeyhint="search"
          autocomplete="off"
          placeholder="昵称、账号 ID、完整手机号或邮箱"
          maxlength="254"
          @input="scheduleSearch"
        >
      </label>
      <label class="admin-field admin-field--select">
        <span>账号状态</span>
        <AppSelect
          :value="status"
          :options="statusOptions"
          label="筛选账号状态"
          @select="changeStatus"
        />
      </label>
      <label class="admin-field admin-field--select">
        <span>账号角色</span>
        <AppSelect
          :value="role"
          :options="roleOptions"
          label="筛选账号角色"
          @select="changeRole"
        />
      </label>
      <div class="admin-filter-actions">
        <AppButton type="submit" variant="primary" :busy="loading">查询</AppButton>
        <AppButton variant="plain" :disabled="!hasActiveFilters || loading" @click="resetFilters">重置</AppButton>
      </div>
      <p class="admin-filter-note">账号 ID、完整手机号或邮箱精确匹配；昵称与用户名支持模糊搜索；联系方式仅显示脱敏结果。</p>
    </form>

    <section class="admin-panel admin-list-panel" aria-label="用户列表">
      <AdminStatePanel
        v-if="loading"
        state="loading"
        title="正在读取用户列表…"
        description="正在按筛选条件查询账号记录。"
      />
      <AdminStatePanel
        v-else-if="error"
        state="error"
        title="暂时无法读取用户列表"
        :description="error"
        retry-label="重新加载"
        @retry="refresh"
      />
      <AdminStatePanel
        v-else-if="users.length === 0"
        state="empty"
        :title="hasActiveFilters ? '没有符合条件的账号' : '暂无用户记录'"
        :description="hasActiveFilters ? '请核对手机号、邮箱或用户 ID，或调整状态与角色筛选。' : '用户完成注册后会显示在此处。'"
      >
        <p v-if="hasActiveFilters" class="admin-empty-hint">重置筛选后可查看全部用户。</p>
      </AdminStatePanel>

      <template v-else>
        <div class="admin-table-wrap">
          <table class="admin-table admin-table--users admin-table--cards">
            <caption class="admin-sr-only">后台用户列表，按注册时间倒序排列</caption>
            <thead>
              <tr>
                <th scope="col">用户</th>
                <th scope="col">联系方式</th>
                <th scope="col">角色</th>
                <th scope="col">状态</th>
                <th scope="col">注册与活跃</th>
                <th scope="col"><span class="admin-sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="user in users" :key="user.id">
                <td data-label="" class="admin-cell-primary">
                  <div class="admin-identity">
                    <span class="admin-avatar" aria-hidden="true">{{ initial(user.nickname) }}</span>
                    <div class="admin-cell-stack">
                      <strong class="admin-primary-text">{{ user.nickname || '未设置昵称' }}</strong>
                      <span class="admin-cell-meta">账号 <code>{{ user.id }}</code> · 修订 #{{ user.revision }}</span>
                    </div>
                  </div>
                </td>
                <td data-label="联系方式">
                  <div class="admin-cell-stack">
                    <span>{{ contactText(user) }}</span>
                    <span class="admin-cell-meta">服务端脱敏</span>
                  </div>
                </td>
                <td data-label="角色">
                  <AdminStatusPill :label="roleLabel(user.role)" :tone="roleTone(user.role)" />
                </td>
                <td data-label="状态">
                  <AdminStatusPill :label="userStatusLabel(user.status)" :tone="userStatusTone(user.status)" />
                </td>
                <td data-label="注册与活跃">
                  <div class="admin-cell-stack">
                    <span>注册 {{ formatDateTime(user.createdAtMs) }}</span>
                    <span class="admin-cell-meta">最近活跃 {{ lastSeenText(user) }}</span>
                  </div>
                </td>
                <td data-label="" class="admin-cell-actions">
                  <RouterLink
                    :to="'/admin/users/' + encodeURIComponent(user.id)"
                    class="admin-link-button"
                    :aria-label="'查看用户 ' + (user.nickname || user.id) + ' 的详情'"
                  >
                    查看详情
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M5 12h14m-5-5 5 5-5 5" />
                    </svg>
                  </RouterLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>

    <AdminPagination
      v-if="!hasPendingSearch"
      :has-more="!!nextCursor"
      :busy="loadingMore"
      :loaded-count="users.length"
      :error="loadMoreError"
      noun="位用户"
      @load-more="loadMore"
    />
  </main>
</template>
