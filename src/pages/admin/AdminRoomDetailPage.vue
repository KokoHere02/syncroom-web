<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import AdminForceEndDialog from '../../features/admin/AdminForceEndDialog.vue'
import AdminPageHeader from '../../features/admin/AdminPageHeader.vue'
import AdminStatePanel from '../../features/admin/AdminStatePanel.vue'
import AdminStatusPill from '../../features/admin/AdminStatusPill.vue'
import {
  AdminApiError,
  adminErrorMessage,
  fetchRoomDetail,
  fetchRooms,
  isRequestAborted,
  type AdminRoomDetail,
  type AdminRoomSummary,
} from '../../features/admin/api'
import {
  formatDateTime,
  formatDurationMs,
  joinPolicyLabel,
  playbackStatusLabel,
  roomStatusLabel,
  roomStatusTone,
} from '../../features/admin/format'
import { canForceEndRoom, type AdminActor } from '../../features/admin/permissions'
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

function fromSummary(room: AdminRoomSummary): AdminRoomDetail {
  const isEnded = room.status === 'ended' || room.status === 'closed'
  const hasForceRecord = Boolean(room.reason || room.operatorId || room.operatorName)
  return {
    ...room,
    playbackStatus: '',
    archive: isEnded || hasForceRecord
      ? {
          endedAtMs: room.endedAtMs,
          endKind: hasForceRecord ? 'admin' : '',
          segmentTitles: [],
          wasForced: hasForceRecord,
        }
      : undefined,
    forceEnd: hasForceRecord
      ? {
          reason: room.reason,
          operatorId: room.operatorId,
          operatorName: room.operatorName,
          atMs: room.endedAtMs,
          commandId: '',
        }
      : undefined,
  }
}

function endKindLabel(kind: string, wasForced: boolean): string {
  if (kind === 'admin' || kind === 'forced') return '管理员强制结束'
  if (kind === 'owner' || kind === 'natural') return '房主结束'
  return wasForced ? '管理员强制结束' : (kind || '未记录')
}

const roomId = computed(() => routeId(route.params.id))
const detail = ref<AdminRoomDetail>()
const loading = ref(false)
const error = ref('')
const notice = ref('')
const forceOpen = ref(false)
const usedListFallback = ref(false)
let activeController: AbortController | undefined
let requestSequence = 0

const actor = computed<AdminActor | null>(() => account.user
  ? { id: account.user.id, role: account.user.role }
  : null)

const canForceEnd = computed(() => detail.value
  ? canForceEndRoom(detail.value.status, actor.value)
  : false)

const initial = computed(() => {
  const name = detail.value?.name.trim() ?? ''
  return name ? Array.from(name)[0] ?? '房' : '房'
})

const memberSummary = computed(() => {
  const room = detail.value
  if (!room) return '—'
  if (room.memberCount === undefined) return '—'
  if (room.capacity !== undefined && room.capacity > 0) {
    return `${room.memberCount} / ${room.capacity} 人`
  }
  return `${room.memberCount} 人`
})

const progressSummary = computed(() => {
  const room = detail.value
  if (!room) return '—'
  if (room.positionMs === undefined && room.durationMs === undefined) return '—'
  const position = formatDurationMs(room.positionMs)
  const duration = formatDurationMs(room.durationMs)
  return room.durationMs === undefined ? position : `${position} / ${duration}`
})

const endLabel = computed(() => {
  const room = detail.value
  if (!room) return '—'
  return room.endedAtMs !== undefined ? formatDateTime(room.endedAtMs) : '尚未结束'
})

const archiveEndedAt = computed(() => {
  const room = detail.value
  if (!room) return '—'
  return formatDateTime(room.archive?.endedAtMs ?? room.endedAtMs)
})

async function fallbackFromList(id: string, signal: AbortSignal): Promise<AdminRoomDetail | undefined> {
  const page = await fetchRooms({ q: id, cursor: '' }, signal)
  const found = page.items.find(room => room.id === id)
  return found ? fromSummary(found) : undefined
}

async function load() {
  if (!roomId.value) {
    detail.value = undefined
    error.value = '缺少房间 ID，无法读取房间详情。'
    loading.value = false
    return
  }
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  const sequence = ++requestSequence
  loading.value = true
  error.value = ''
  usedListFallback.value = false
  try {
    const result = await fetchRoomDetail(roomId.value, controller.signal)
    if (controller.signal.aborted || sequence !== requestSequence) return
    detail.value = result
  } catch (cause) {
    if (controller.signal.aborted || sequence !== requestSequence || isRequestAborted(cause)) return
    if (cause instanceof AdminApiError && (cause.status === 404 || cause.status === 405)) {
      try {
        const fallback = await fallbackFromList(roomId.value, controller.signal)
        if (controller.signal.aborted || sequence !== requestSequence) return
        if (fallback) {
          detail.value = fallback
          usedListFallback.value = true
          return
        }
      } catch (fallbackCause) {
        if (controller.signal.aborted || sequence !== requestSequence || isRequestAborted(fallbackCause)) return
      }
    }
    error.value = adminErrorMessage(cause)
  } finally {
    if (sequence === requestSequence) {
      loading.value = false
      if (activeController === controller) activeController = undefined
    }
  }
}

function refresh() {
  if (!loading.value) void load()
}

function requestForceEnd() {
  if (canForceEnd.value) forceOpen.value = true
}

function handleForceDialog(open: boolean) {
  forceOpen.value = open
}

async function handleForceEnded(payload: { message: string }) {
  forceOpen.value = false
  notice.value = payload.message
  await load()
}

watch(roomId, () => {
  detail.value = undefined
  notice.value = ''
  forceOpen.value = false
  void load()
}, { immediate: true })

onUnmounted(() => activeController?.abort())
</script>

<template>
  <main class="admin-page admin-room-detail-page" :aria-busy="loading">
    <AdminPageHeader
      eyebrow="平台治理 · 房间管理"
      :title="detail?.name || (loading && !error ? '正在读取房间详情' : '房间详情')"
      lead="查看房间概况、播放与归档摘要，以及管理员强制结束留痕。"
    >
      <template #actions>
        <div class="admin-toolbar">
          <RouterLink to="/admin/rooms" class="admin-link-button is-plain">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M19 12H5m5-5-5 5 5 5" />
            </svg>
            返回房间列表
          </RouterLink>
          <AppButton variant="plain" :busy="loading" @click="refresh">刷新</AppButton>
        </div>
      </template>
    </AdminPageHeader>

    <p v-if="notice" class="admin-notice" role="status">{{ notice }}</p>
    <div v-if="detail && error" class="admin-inline-banner is-error" role="alert">
      <span>刷新失败：{{ error }}。当前展示上一次成功读取的数据。</span>
      <AppButton variant="plain" :busy="loading" @click="refresh">重试</AppButton>
    </div>
    <div v-if="usedListFallback" class="admin-inline-banner is-warning">
      <span>暂未读取到完整详情，当前展示列表摘要。</span>
    </div>

    <AdminStatePanel
      v-if="!detail && loading"
      state="loading"
      title="正在读取房间详情…"
      description="正在核对房间概况、成员、播放与结束处置信息。"
    />
    <AdminStatePanel
      v-else-if="!detail && error"
      state="error"
      title="无法读取房间详情"
      :description="error"
      retry-label="重新加载"
      @retry="refresh"
    />

    <template v-if="detail">
      <section class="admin-panel admin-profile-panel" aria-labelledby="admin-room-profile-title">
        <div class="admin-profile-head">
          <div class="admin-profile-identity">
            <span class="admin-avatar admin-avatar--large" aria-hidden="true">{{ initial }}</span>
            <div class="admin-cell-stack">
              <div class="admin-profile-name-row">
                <h2 id="admin-room-profile-title">{{ detail.name || '未命名房间' }}</h2>
                <AdminStatusPill :label="roomStatusLabel(detail.status)" :tone="roomStatusTone(detail.status)" />
                <span v-if="detail.archive?.wasForced || detail.forceEnd" class="admin-self-badge is-danger">强制结束</span>
              </div>
              <p class="admin-cell-meta">房间 <code>{{ detail.id }}</code></p>
            </div>
          </div>
          <div class="admin-profile-actions">
            <AppButton
              v-if="canForceEnd"
              variant="danger"
              @click="requestForceEnd"
            >强制结束房间</AppButton>
          </div>
        </div>
        <p class="admin-profile-note">
          强制结束会立即结束房间并将所有成员转入只读回顾；操作会进入房间归档与操作审计。
        </p>
        <div v-if="detail.status !== 'active'" class="admin-inline-banner is-warning">
          <span>房间已结束，不再提供强制结束操作；下方保留结束处置与归档摘要。</span>
        </div>
        <div v-else-if="!canForceEnd" class="admin-inline-banner is-warning">
          <span>当前账号无权强制结束该房间。</span>
        </div>
      </section>

      <div class="admin-detail-layout">
        <section class="admin-panel" aria-labelledby="admin-room-basic-heading">
          <header class="admin-panel-head">
            <div>
              <h2 id="admin-room-basic-heading">房间概况</h2>
              <p>只展示运营治理所需的概况字段</p>
            </div>
          </header>
          <dl class="admin-info-grid">
            <div class="admin-info-item">
              <dt>房主</dt>
              <dd>
                <strong>{{ detail.ownerName || '未记录房主' }}</strong>
                <span v-if="detail.ownerId">ID <code>{{ detail.ownerId }}</code></span>
              </dd>
            </div>
            <div class="admin-info-item">
              <dt>成员人数</dt>
              <dd>{{ memberSummary }}</dd>
            </div>
            <div class="admin-info-item">
              <dt>加入策略</dt>
              <dd>{{ joinPolicyLabel(detail.joinPolicy) }}</dd>
            </div>
            <div class="admin-info-item">
              <dt>创建时间</dt>
              <dd>{{ formatDateTime(detail.createdAtMs) }}</dd>
            </div>
            <div class="admin-info-item">
              <dt>结束时间</dt>
              <dd>{{ endLabel }}</dd>
            </div>
            <div class="admin-info-item">
              <dt>当前媒体</dt>
              <dd>{{ detail.mediaTitle || '未记录' }}</dd>
            </div>
            <div class="admin-info-item">
              <dt>播放状态</dt>
              <dd>{{ playbackStatusLabel(detail.playbackStatus) }}</dd>
            </div>
            <div class="admin-info-item">
              <dt>播放进度</dt>
              <dd>{{ progressSummary }}</dd>
            </div>
            <div v-if="detail.mediaEpoch !== undefined" class="admin-info-item">
              <dt>媒体纪元</dt>
              <dd><span class="admin-mono">#{{ detail.mediaEpoch }}</span></dd>
            </div>
            <div v-if="detail.playbackResourceId" class="admin-info-item is-wide">
              <dt>播放资源</dt>
              <dd><code>{{ detail.playbackResourceId }}</code></dd>
            </div>
          </dl>
        </section>

        <section class="admin-panel" aria-labelledby="admin-room-archive-heading">
          <header class="admin-panel-head">
            <div>
              <h2 id="admin-room-archive-heading">归档摘要</h2>
              <p>不包含私人笔记、聊天正文或媒体签名地址</p>
            </div>
          </header>
          <dl v-if="detail.archive" class="admin-kv-list">
            <div>
              <dt>归档时间</dt>
              <dd>{{ archiveEndedAt }}</dd>
            </div>
            <div>
              <dt>结束方式</dt>
              <dd>{{ endKindLabel(detail.archive.endKind, detail.archive.wasForced) }}</dd>
            </div>
            <div>
              <dt>最终媒体纪元</dt>
              <dd>{{ detail.archive.finalEpoch === undefined ? '—' : '#' + detail.archive.finalEpoch }}</dd>
            </div>
            <div>
              <dt>最终事件序号</dt>
              <dd>{{ detail.archive.finalSeq === undefined ? '—' : '#' + detail.archive.finalSeq }}</dd>
            </div>
            <div>
              <dt>结束时进度</dt>
              <dd>{{ formatDurationMs(detail.archive.positionMs) }}</dd>
            </div>
            <div class="is-wide">
              <dt>片段摘要</dt>
              <dd>
                <ul v-if="detail.archive.segmentTitles.length" class="admin-segment-list">
                  <li v-for="(segment, index) in detail.archive.segmentTitles" :key="index + ':' + segment">
                    {{ segment }}
                  </li>
                </ul>
                <span v-else>暂无片段摘要</span>
              </dd>
            </div>
          </dl>
          <div v-else class="admin-empty-inline">
            <p>{{ detail.status === 'active' ? '房间仍在进行中，尚未生成归档摘要。' : '暂无归档摘要。' }}</p>
          </div>
        </section>
      </div>

      <section class="admin-panel" aria-labelledby="admin-room-disposition-heading">
        <header class="admin-panel-head">
          <div>
            <h2 id="admin-room-disposition-heading">结束处置记录</h2>
            <p>强制结束原因与操作人来自房间服务留痕</p>
          </div>
          <AdminStatusPill
            :label="detail.forceEnd ? '存在强制结束记录' : '无强制结束记录'"
            :tone="detail.forceEnd ? 'danger' : 'muted'"
          />
        </header>
        <dl v-if="detail.forceEnd" class="admin-kv-list">
          <div class="is-wide">
            <dt>结束原因</dt>
            <dd class="admin-reason-block">{{ detail.forceEnd.reason || '未记录原因' }}</dd>
          </div>
          <div>
            <dt>操作人</dt>
            <dd>{{ detail.forceEnd.operatorName || detail.forceEnd.operatorId || '未记录' }}</dd>
          </div>
          <div>
            <dt>处置时间</dt>
            <dd>{{ formatDateTime(detail.forceEnd.atMs ?? detail.endedAtMs) }}</dd>
          </div>
          <div v-if="detail.forceEnd.commandId" class="is-wide">
            <dt>命令编号</dt>
            <dd><code>{{ detail.forceEnd.commandId }}</code></dd>
          </div>
        </dl>
        <div v-else class="admin-empty-inline">
          <p>{{ detail.status === 'active' ? '房间仍在进行中，尚无强制结束记录。' : '该房间没有强制结束记录，可能由房主结束或自然结束。' }}</p>
        </div>
      </section>
    </template>

    <AdminForceEndDialog
      :open="forceOpen && detail !== undefined"
      :room-id="detail?.id ?? roomId"
      :room-name="detail?.name ?? ''"
      @update:open="handleForceDialog"
      @ended="handleForceEnded"
    />
  </main>
</template>
