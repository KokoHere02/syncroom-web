<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import RoomPlayer from '../../features/media/RoomPlayer.vue'
import { detail, duration, management, type CatalogItem, type Management } from '../../features/media/library'
import { message } from '../../features/media/api'
import { bytes, date, spaceRequest } from '../../features/operations/api'
import {
  assetVersions,
  versionStageLabel,
  type AssetVersion,
} from '../../features/admin-content/content'
import '../../styles/admin-aux.css'

type VersionAction = 'publish' | 'reject' | 'block' | 'cancel' | 'delete'

const route = useRoute()
const router = useRouter()
const item = ref<CatalogItem>()
const info = ref<Management>()
const versions = ref<AssetVersion[]>([])
const loading = ref(true)
const error = ref('')
const notice = ref('')
const retry = ref(0)
const previewing = ref(false)
const action = ref<VersionAction | ''>('')
const note = ref('')
const busy = ref(false)
const actionError = ref('')

const assetId = computed(() => typeof route.params.assetId === 'string' ? route.params.assetId : '')
const versionId = computed(() => typeof route.params.versionId === 'string' ? route.params.versionId : '')
const selected = computed(() => versions.value.find(version => version.versionId === versionId.value))

const actionLabels: Record<VersionAction, string> = {
  publish: '发布为新版',
  reject: '退回替换版本',
  block: '禁播此版本',
  cancel: '清理失败版本',
  delete: '删除失败视频',
}

const canReview = computed(() => selected.value?.lifecycle === 'pending' && selected.value.status === 'ready' && !selected.value.blocked)
const canBlock = computed(() => {
  const version = selected.value
  if (!version || version.blocked || version.status !== 'ready') return false
  return version.wasPublic || (version.lifecycle === 'pending' && item.value?.publication_status === 'published')
})
const canCleanFailed = computed(() => selected.value?.status === 'failed'
  && ['candidate', 'pending', 'rejected'].includes(selected.value.lifecycle))
const canDeleteFailed = computed(() => selected.value?.status === 'failed'
  && selected.value.lifecycle === 'active' && item.value?.status === 'failed')
const actionDescription = computed(() => {
  switch (action.value) {
    case 'cancel':
      return '清理后该失败版本会从列表隐藏，已上传的临时文件将在后台删除；当前可用版本不受影响，后台清理完成前仍会占用存储额度。'
    case 'delete':
      return '删除后这条失败视频记录会从用户端和后台队列移除，并清理已上传的临时文件；后台清理完成前仍会占用存储额度。'
    case 'publish':
      return '通过后，新打开的访问将使用该版本；历史房间与记录继续引用原版本。'
    case 'reject':
      return '退回后不会影响当前公开版本，投稿人可修改后重新提交。'
    case 'block':
      return '禁播后该版本不可再播放或签发新的播放地址。'
    default:
      return ''
  }
})
const confirmVariant = computed(() => {
  if (['block', 'cancel', 'delete'].includes(action.value)) return 'danger'
  if (action.value === 'reject') return 'caution'
  return 'primary'
})

function stageTone(version: AssetVersion) {
  if (version.status === 'failed' || version.blocked || version.lifecycle === 'rejected') return 'ax-pill--danger'
  if (version.lifecycle === 'pending') return 'ax-pill--warn'
  if (version.lifecycle === 'active') return 'ax-pill--green'
  if (version.lifecycle === 'history') return 'ax-pill--blue'
  return ''
}

function statusLabel(version: AssetVersion) {
  const status: Record<string, string> = {
    ready: '媒体就绪',
    uploading: '待完成上传',
    processing: '校验中',
    failed: '上传失败',
  }
  return status[version.status] ?? version.status
}

function displayVersionLabel(version: AssetVersion) {
  if (version.status === 'failed') return '上传失败'
  return versionStageLabel(version.lifecycle, version.blocked)
}

function openVersion(id: string) {
  previewing.value = false
  void router.replace('/admin/content/assets/' + encodeURIComponent(assetId.value) + '/versions/' + encodeURIComponent(id))
}

function ask(next: VersionAction) {
  actionError.value = ''
  note.value = next === 'cancel'
    ? '清理上传失败版本'
    : next === 'delete'
      ? '清理上传失败视频'
      : ''
  action.value = next
}

async function submitAction() {
  if (!action.value || !selected.value || !item.value || busy.value) return
  if (!note.value.trim()) {
    actionError.value = '请填写处理说明'
    return
  }
  busy.value = true
  actionError.value = ''
  const currentAction = action.value
  try {
    const path = currentAction === 'delete'
      ? '/media/' + encodeURIComponent(item.value.id) + '/actions/delete'
      : '/media/' + encodeURIComponent(item.value.id) + '/versions/' + encodeURIComponent(selected.value.versionId) + '/' + currentAction
    await spaceRequest(
      path,
      'POST',
      { revision: item.value.revision, note: note.value.trim() },
    )
    action.value = ''
    if (currentAction === 'delete') {
      await router.push({ path: '/admin/content', query: { status: 'failed' } })
      return
    }
    if (currentAction === 'cancel') {
      await router.replace('/admin/content/assets/' + encodeURIComponent(assetId.value))
      return
    }
    notice.value = actionLabels[currentAction] + '成功'
    retry.value++
  } catch (cause) {
    actionError.value = message(cause)
  } finally {
    busy.value = false
  }
}

watch([assetId, versionId, retry], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  loading.value = true
  error.value = ''
  previewing.value = false
  try {
    if (!assetId.value) throw new Error('内容编号无效')
    const [video, data, list] = await Promise.all([
      detail(assetId.value, true, controller.signal),
      management(assetId.value, true, controller.signal),
      assetVersions(assetId.value, controller.signal),
    ])
    if (controller.signal.aborted) return
    item.value = video
    info.value = data
    versions.value = list
    if (!list.some(version => version.versionId === versionId.value)) {
      error.value = '未找到该版本，可能已发生变更'
    }
  } catch (cause) {
    if (!controller.signal.aborted) error.value = message(cause)
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}, { immediate: true })
</script>

<template>
  <main class="ax-page">
    <header class="ax-head">
      <div class="ax-head-copy">
        <div class="ax-back-row">
          <AppButton variant="plain" class="ax-back" @click="router.push('/admin/content')">返回内容队列</AppButton>
          <span aria-hidden="true">/</span>
          <AppButton variant="plain" class="ax-back" @click="router.push('/admin/content/assets/' + encodeURIComponent(assetId))">
            内容详情
          </AppButton>
        </div>
        <h1>{{ item?.title || '版本审核' }}</h1>
      </div>
      <div class="ax-toolbar" v-if="selected">
        <span class="ax-pill" :class="stageTone(selected)">{{ displayVersionLabel(selected) }}</span>
        <AppButton v-if="selected.status === 'ready'" variant="plain" @click="previewing = !previewing">
          {{ previewing ? '收起预览' : '预览该版本' }}
        </AppButton>
      </div>
    </header>

    <p v-if="notice" class="ax-notice" role="status">{{ notice }}</p>

    <div v-if="loading" class="ax-state ax-state--center" role="status">正在读取版本信息…</div>
    <div v-else-if="error && !selected" class="ax-state ax-state--error" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="retry++">重试</AppButton>
    </div>
    <template v-else-if="item && info && selected">
      <section v-if="previewing" class="ax-panel">
        <RoomPlayer
          :key="selected.playbackResourceId || selected.versionId"
          :video="{ title: item.title, playback_resource_id: selected.playbackResourceId }"
          review
          @close="previewing = false"
        />
      </section>

      <div class="version-layout">
        <section class="ax-panel version-detail">
          <div class="ax-panel-head">
            <h2>V{{ selected.versionNo }} 版本信息</h2>
            <span class="ax-pill">{{ statusLabel(selected) }}</span>
          </div>
          <dl class="version-meta">
            <div>
              <dt>版本状态</dt>
              <dd>{{ versionStageLabel(selected.lifecycle, selected.blocked) }} · {{ statusLabel(selected) }}</dd>
            </div>
            <div>
              <dt>文件大小</dt>
              <dd>{{ selected.sizeBytes > 0 ? bytes(selected.sizeBytes) : '—' }}</dd>
            </div>
            <div>
              <dt>视频时长</dt>
              <dd>{{ selected.durationMs > 0 ? duration(selected.durationMs) : '—' }}</dd>
            </div>
            <div>
              <dt>提交时间</dt>
              <dd>{{ selected.createdAtMs > 0 ? date(selected.createdAtMs) : '—' }}</dd>
            </div>
            <div class="is-wide">
              <dt>版本编号</dt>
              <dd class="version-id">{{ selected.versionId }}</dd>
            </div>
            <div class="is-wide">
              <dt>播放资源</dt>
              <dd class="version-id">{{ selected.playbackResourceId || '—' }}</dd>
            </div>
            <div class="is-wide">
              <dt>文件校验值</dt>
              <dd class="version-id">{{ selected.hash || '—' }}</dd>
            </div>
            <div v-if="selected.note" class="is-wide">
              <dt>审核说明</dt>
              <dd>{{ selected.note }}</dd>
            </div>
          </dl>

          <p v-if="selected.status === 'failed'" class="version-failed-note">
            {{
              selected.lifecycle === 'active'
                ? '首次上传失败，可删除整条失败视频记录并清理临时文件。'
                : '替换版本上传失败，可清理该失败版本，当前可用版本不受影响。'
            }}
          </p>
          <div class="version-actions">
            <template v-if="canReview">
              <AppButton variant="allow" @click="ask('publish')">发布为新版</AppButton>
              <AppButton variant="caution" @click="ask('reject')">退回版本</AppButton>
            </template>
            <AppButton v-if="canBlock" variant="danger" @click="ask('block')">禁播此版本</AppButton>
            <AppButton v-if="canCleanFailed" variant="danger" @click="ask('cancel')">清理失败版本</AppButton>
            <AppButton v-if="canDeleteFailed" variant="danger" @click="ask('delete')">删除失败视频</AppButton>
            <AppButton v-if="selected.blocked" disabled>已禁播</AppButton>
          </div>
          <p v-if="error" role="alert">{{ error }}</p>
        </section>

        <section class="ax-panel version-list-panel">
          <div class="ax-panel-head">
            <h2>版本列表</h2>
            <span class="ax-count">{{ versions.length }} 个</span>
          </div>
          <ul class="ax-list">
            <li v-for="version in versions" :key="version.versionId">
              <button
                type="button"
                class="version-item"
                :class="{ 'is-active': version.versionId === selected.versionId }"
                :aria-current="version.versionId === selected.versionId ? 'true' : undefined"
                @click="openVersion(version.versionId)"
              >
                <span class="version-number">V{{ version.versionNo }}</span>
                <span class="version-copy">
                  <strong>{{ displayVersionLabel(version) }}</strong>
                  <small>{{ statusLabel(version) }} · {{ version.durationMs > 0 ? duration(version.durationMs) : '时长未知' }}</small>
                </span>
                <span class="version-dot" aria-hidden="true"></span>
              </button>
            </li>
          </ul>
        </section>
      </div>
    </template>

    <ConfirmDialog
      :open="!!action"
      :title="action ? actionLabels[action] : '版本操作'"
      :description="actionDescription"
      :busy="busy"
      :disabled="!note.trim()"
      :confirm-label="action ? actionLabels[action] : '确认'"
      :variant="confirmVariant"
      @update:open="value => { if (!value && !busy) action = '' }"
      @confirm="submitAction"
    >
      <div class="version-confirm-field">
        <label class="ax-field">
          处理说明
          <textarea
            v-model="note"
            maxlength="500"
            rows="3"
            :disabled="busy"
            :placeholder="action === 'delete' ? '说明清理失败记录的原因' : action === 'cancel' ? '说明清理失败版本的原因' : '填写授权核对结论或处理原因'"
          />
        </label>
        <p v-if="actionError" class="version-confirm-error" role="alert">{{ actionError }}</p>
      </div>
    </ConfirmDialog>
  </main>
</template>

<style scoped>
.ax-back-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  margin-bottom: 3px;
  color: var(--text-muted);
  font-size: 11.5px;
}

.ax-back {
  min-height: 28px;
  padding: 2px 0;
  color: var(--text-muted);
}

.version-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.45fr) minmax(260px, .85fr);
  align-items: start;
  gap: 16px;
}

.version-meta {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 16px;
  margin: 0;
}

.version-meta div {
  min-width: 0;
  padding: 11px 12px;
  border: 1px solid var(--divider);
  border-radius: 11px;
  background: var(--input-bg);
}

.version-meta .is-wide {
  grid-column: 1 / -1;
}

.version-meta dt {
  color: var(--text-muted);
  font-size: 10.5px;
}

.version-meta dd {
  margin: 4px 0 0;
  color: var(--text);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.version-id {
  font: 500 11px/1.6 ui-monospace, SFMono-Regular, Consolas, monospace;
}

.version-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 15px;
  padding-top: 13px;
  border-top: 1px solid var(--divider);
}

.version-failed-note {
  margin: 14px 0 0;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--error) 26%, var(--divider));
  border-radius: 11px;
  background: color-mix(in srgb, var(--error) 7%, var(--surface));
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.ax-count {
  color: var(--text-muted);
  font-size: 11.5px;
}

.version-item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px;
  border: 1px solid var(--divider);
  border-radius: 11px;
  background: var(--surface);
  color: var(--text);
  text-align: left;
  transition: border-color 180ms ease, background-color 180ms ease;
}

.version-item:hover {
  border-color: var(--ax-border-strong, var(--divider));
}

.version-item.is-active {
  border-color: color-mix(in srgb, var(--link) 38%, var(--divider));
  background: var(--selection);
}

.version-number {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: var(--ax-surface-2, var(--selection));
  color: var(--link);
  font-size: 11px;
  font-weight: 700;
}

.version-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.version-copy strong {
  font-size: 12px;
  overflow-wrap: anywhere;
}

.version-copy small {
  color: var(--text-muted);
  font-size: 10.5px;
  overflow-wrap: anywhere;
}

.version-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: transparent;
}

.version-item.is-active .version-dot {
  background: var(--link);
}

.version-confirm-field {
  display: grid;
  gap: 8px;
}

.version-confirm-error {
  margin: 0;
  color: var(--error);
  font-size: 12px;
}

@media (max-width: 900px) {
  .version-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 560px) {
  .version-meta {
    grid-template-columns: minmax(0, 1fr);
  }

  .version-actions :deep(.app-button) {
    flex: 1 1 130px;
  }
}
</style>
