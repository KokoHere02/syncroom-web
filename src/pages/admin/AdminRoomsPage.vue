<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import AdminForceEndDialog from '../../features/admin/AdminForceEndDialog.vue'
import AdminPageHeader from '../../features/admin/AdminPageHeader.vue'
import AdminPagination from '../../features/admin/AdminPagination.vue'
import AdminStatePanel from '../../features/admin/AdminStatePanel.vue'
import AdminStatusPill from '../../features/admin/AdminStatusPill.vue'
import {
  adminErrorMessage,
  fetchRooms,
  isRequestAborted,
  type AdminRoomSummary,
} from '../../features/admin/api'
import {
  formatDateTime,
  roomStatusLabel,
  roomStatusTone,
} from '../../features/admin/format'
import { canForceEndRoom, type AdminActor } from '../../features/admin/permissions'
import { useAccountStore } from '../../features/auth/account'
import '../../styles/admin.css'

const route = useRoute()
const account = useAccountStore()

function queryText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function initialStatus(value: string): string {
  return value === 'active' || value === 'ended' ? value : 'all'
}

const q = ref(queryText(route.query.q).trim())
const status = ref(initialStatus(queryText(route.query.status)))
const rooms = ref<AdminRoomSummary[]>([])
const nextCursor = ref('')
const loading = ref(false)
const loadingMore = ref(false)
const error = ref('')
const loadMoreError = ref('')
const notice = ref('')
const forceTarget = ref<AdminRoomSummary>()
const hasPendingSearch = ref(false)
let searchTimer: ReturnType<typeof setTimeout> | undefined
let activeController: AbortController | undefined
let requestSequence = 0

const statusOptions = [
  { value: 'all', label: '全部状态' },
  { value: 'active', label: '进行中' },
  { value: 'ended', label: '已结束' },
]

const actor = computed<AdminActor | null>(() => account.user
  ? { id: account.user.id, role: account.user.role }
  : null)

const hasActiveFilters = computed(() => q.value.trim() !== '' || status.value !== 'all')

function initial(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '房'
  return Array.from(trimmed)[0] ?? '房'
}

function memberText(room: AdminRoomSummary): string {
  if (room.memberCount === undefined) return '人数未提供'
  if (room.capacity !== undefined && room.capacity > 0) {
    return `${room.memberCount} / ${room.capacity} 人`
  }
  return `${room.memberCount} 人`
}

function forceEndRecord(room: AdminRoomSummary): string {
  if (room.reason) return room.reason
  if (room.status === 'ended' || room.status === 'closed') return '无强制结束记录'
  return '尚未处置'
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

function changeStatus(value: string) {
  if (!statusOptions.some(option => option.value === value)) return
  status.value = value
  clearSearchTimer()
  void loadFirst()
}

function resetFilters() {
  clearSearchTimer()
  q.value = ''
  status.value = 'all'
  void loadFirst()
}

async function loadFirst() {
  clearSearchTimer()
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  const sequence = ++requestSequence
  rooms.value = []
  nextCursor.value = ''
  error.value = ''
  loadMoreError.value = ''
  hasPendingSearch.value = false
  loading.value = true
  loadingMore.value = false
  try {
    const page = await fetchRooms({
      q: q.value.trim(),
      status: status.value === 'all' ? '' : status.value,
      cursor: '',
    }, controller.signal)
    if (controller.signal.aborted || sequence !== requestSequence) return
    rooms.value = page.items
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
    const page = await fetchRooms({
      q: q.value.trim(),
      status: status.value === 'all' ? '' : status.value,
      cursor,
    }, controller.signal)
    if (controller.signal.aborted || sequence !== requestSequence) return
    const knownIds = new Set(rooms.value.map(room => room.id))
    rooms.value = [...rooms.value, ...page.items.filter(room => !knownIds.has(room.id))]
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

function refresh() {
  if (!loading.value) void loadFirst()
}

function chooseForceEnd(room: AdminRoomSummary) {
  notice.value = ''
  forceTarget.value = room
}

function handleForceDialog(open: boolean) {
  if (!open) forceTarget.value = undefined
}

async function handleForceEnded(payload: { message: string }) {
  forceTarget.value = undefined
  notice.value = payload.message
  await loadFirst()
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
  <main class="admin-page admin-rooms-page" :aria-busy="loading || loadingMore">
    <AdminPageHeader
      eyebrow="平台治理"
      title="房间管理"
      lead="检索进行中与已结束房间，核对房主、成员和强制结束记录。"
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

    <p v-if="notice" class="admin-notice" role="status">{{ notice }}</p>

    <form class="admin-filter-bar" aria-label="筛选房间" @submit.prevent="submitSearch">
      <label class="admin-field admin-field--grow">
        <span>搜索房间</span>
        <input
          v-model="q"
          class="admin-input"
          type="search"
          enterkeyhint="search"
          autocomplete="off"
          maxlength="254"
          placeholder="输入房间名或完整房间 ID"
          @input="scheduleSearch"
        >
      </label>
      <label class="admin-field admin-field--select">
        <span>房间状态</span>
        <AppSelect
          :value="status"
          :options="statusOptions"
          label="筛选房间状态"
          @select="changeStatus"
        />
      </label>
      <div class="admin-filter-actions">
        <AppButton type="submit" variant="primary" :busy="loading">查询</AppButton>
        <AppButton variant="plain" :disabled="!hasActiveFilters || loading" @click="resetFilters">重置</AppButton>
      </div>
      <p class="admin-filter-note">房间搜索支持名称包含匹配与完整房间 ID；强制结束仅管理员可执行。</p>
    </form>

    <section class="admin-panel admin-list-panel" aria-label="房间列表">
      <AdminStatePanel
        v-if="loading"
        state="loading"
        title="正在读取房间列表…"
        description="正在核对房间状态、房主、成员数与处置记录。"
      />
      <AdminStatePanel
        v-else-if="error"
        state="error"
        title="暂时无法读取房间列表"
        :description="error"
        retry-label="重新加载"
        @retry="refresh"
      />
      <AdminStatePanel
        v-else-if="rooms.length === 0"
        state="empty"
        :title="hasActiveFilters ? '没有符合条件的房间' : '暂无房间记录'"
        :description="hasActiveFilters ? '请尝试完整房间 ID，或切换房间状态后重新查询。' : '用户创建共学房间后，会在这里显示运行状态与结束记录。'"
      />

      <div v-else class="admin-table-wrap">
        <table class="admin-table admin-table--rooms admin-table--cards">
          <caption class="admin-sr-only">后台房间列表</caption>
          <thead>
            <tr>
              <th scope="col">房间</th>
              <th scope="col">房主</th>
              <th scope="col">状态与人数</th>
              <th scope="col">创建与结束</th>
              <th scope="col">结束处置</th>
              <th scope="col"><span class="admin-sr-only">操作</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="room in rooms" :key="room.id">
              <td data-label="" class="admin-cell-primary">
                <div class="admin-cell-stack">
                  <RouterLink
                    :to="'/admin/rooms/' + encodeURIComponent(room.id)"
                    class="admin-primary-text admin-item-link"
                  >
                    {{ room.name || '未命名房间' }}
                  </RouterLink>
                  <span class="admin-cell-meta">房间 <code>{{ room.id }}</code></span>
                  <span v-if="room.mediaTitle" class="admin-cell-meta">当前媒体：{{ room.mediaTitle }}</span>
                </div>
              </td>
              <td data-label="房主">
                <div class="admin-identity admin-identity--compact">
                  <span class="admin-avatar admin-avatar--small" aria-hidden="true">{{ initial(room.ownerName) }}</span>
                  <div class="admin-cell-stack">
                    <span class="admin-primary-text">{{ room.ownerName || '未记录房主' }}</span>
                    <span v-if="room.ownerId" class="admin-cell-meta">ID <code>{{ room.ownerId.slice(0, 8) }}</code></span>
                  </div>
                </div>
              </td>
              <td data-label="状态与人数">
                <div class="admin-cell-stack">
                  <AdminStatusPill :label="roomStatusLabel(room.status)" :tone="roomStatusTone(room.status)" />
                  <span class="admin-cell-meta">{{ memberText(room) }}</span>
                </div>
              </td>
              <td data-label="创建与结束">
                <div class="admin-cell-stack">
                  <span>创建 {{ formatDateTime(room.createdAtMs) }}</span>
                  <span class="admin-cell-meta">{{ room.endedAtMs ? '结束 ' + formatDateTime(room.endedAtMs) : '尚未结束' }}</span>
                </div>
              </td>
              <td data-label="结束处置" class="admin-cell-reason">
                <div class="admin-cell-stack">
                  <span :class="{ 'admin-muted-dash': !room.reason }" :title="room.reason">{{ forceEndRecord(room) }}</span>
                  <span v-if="room.reason" class="admin-cell-meta">
                    操作人 {{ room.operatorName || room.operatorId || '未记录' }}
                    <template v-if="room.endedAtMs"> · {{ formatDateTime(room.endedAtMs) }}</template>
                  </span>
                </div>
              </td>
              <td data-label="" class="admin-cell-actions">
                <div class="admin-actions">
                  <RouterLink
                    :to="'/admin/rooms/' + encodeURIComponent(room.id)"
                    class="admin-link-button is-plain"
                  >
                    查看详情
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M5 12h14m-5-5 5 5-5 5" />
                    </svg>
                  </RouterLink>
                  <AppButton
                    v-if="canForceEndRoom(room.status, actor)"
                    variant="danger"
                    class="admin-compact-button"
                    @click="chooseForceEnd(room)"
                  >
                    强制结束
                  </AppButton>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <AdminPagination
      v-if="!hasPendingSearch"
      :has-more="!!nextCursor"
      :busy="loadingMore"
      :loaded-count="rooms.length"
      :error="loadMoreError"
      noun="个房间"
      @load-more="loadMore"
    />

    <AdminForceEndDialog
      :open="forceTarget !== undefined"
      :room-id="forceTarget?.id ?? ''"
      :room-name="forceTarget?.name ?? ''"
      @update:open="handleForceDialog"
      @ended="handleForceEnded"
    />
  </main>
</template>
