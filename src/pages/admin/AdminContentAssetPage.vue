<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import PublicationPanel from '../../features/media/PublicationPanel.vue'
import VersionPanel from '../../features/operations/VersionPanel.vue'
import { detail, duration, management, type CatalogItem, type Management } from '../../features/media/library'
import { message, publicationLabels } from '../../features/media/api'
import { bytes, date } from '../../features/operations/api'
import '../../styles/admin-aux.css'

const RoomPlayer = defineAsyncComponent(() => import('../../features/media/RoomPlayer.vue'))
const route = useRoute()
const router = useRouter()
const item = ref<CatalogItem>()
const info = ref<Management>()
const loading = ref(true)
const error = ref('')
const notice = ref('')
const retry = ref(0)
const previewing = ref(false)
const coverFailed = ref(false)

const assetId = computed(() => typeof route.params.assetId === 'string' ? route.params.assetId : '')
const coverUrl = computed(() => item.value?.has_cover && !coverFailed.value
  ? '/api/v1/media/' + encodeURIComponent(item.value.id) + '/cover?review=1'
  : '')
const canPreview = computed(() => !!item.value && item.value.status === 'ready' && !item.value.playback_blocked)
const displayStatus = computed(() => item.value?.status === 'failed' ? 'failed' : item.value?.publication_status ?? '')

function statusTone(status: string) {
  if (status === 'failed') return 'ax-pill--danger'
  if (status === 'pending') return 'ax-pill--warn'
  if (status === 'published') return 'ax-pill--green'
  if (status === 'rejected' || status === 'offline') return 'ax-pill--danger'
  return ''
}

function actionLabel(action: string) {
  const labels: Record<string, string> = {
    publish: '已通过并发布',
    reject: '已退回投稿',
    takedown: '已下架内容',
    delete: '已删除失败视频',
  }
  return labels[action] ?? '操作已完成'
}

function changed(action: string) {
  if (action === 'delete') {
    void router.push({ path: '/admin/content', query: { status: 'failed' } })
    return
  }
  notice.value = actionLabel(action)
  retry.value++
}

function versionsChanged(message?: string) {
  if (message) notice.value = message
  retry.value++
}

watch([assetId, retry], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  loading.value = true
  error.value = ''
  previewing.value = false
  coverFailed.value = false
  item.value = undefined
  info.value = undefined
  try {
    if (!assetId.value) throw new Error('内容编号无效')
    const [video, data] = await Promise.all([
      detail(assetId.value, true, controller.signal),
      management(assetId.value, true, controller.signal),
    ])
    if (data.revision !== video.revision) throw new Error('内容刚刚发生变化，请刷新详情')
    if (controller.signal.aborted) return
    item.value = video
    info.value = data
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
          <span>{{ item?.status === 'failed' ? '失败上传' : '首次投稿' }}</span>
        </div>
        <h1>{{ item?.title || '内容审核' }}</h1>
      </div>
      <div class="ax-toolbar" v-if="item">
        <span class="ax-pill" :class="statusTone(displayStatus)">
          {{ displayStatus === 'failed' ? '上传失败' : publicationLabels[item.publication_status] }}
        </span>
        <AppButton v-if="canPreview" variant="plain" @click="previewing = !previewing">
          {{ previewing ? '收起预览' : '预览视频' }}
        </AppButton>
      </div>
    </header>

    <p v-if="notice" class="ax-notice" role="status">{{ notice }}</p>

    <div v-if="loading" class="ax-state ax-state--center" role="status">正在读取审核详情…</div>
    <div v-else-if="error" class="ax-state ax-state--error" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="retry++">重试</AppButton>
    </div>
    <template v-else-if="item && info">
      <section class="content-hero">
        <div class="content-cover">
          <img v-if="coverUrl" :src="coverUrl" :alt="item.title" @error="coverFailed = true">
          <span v-else aria-hidden="true">▶</span>
          <span v-if="item.duration_ms > 0" class="content-duration">{{ duration(item.duration_ms) }}</span>
        </div>
        <dl class="content-meta">
          <div>
            <dt>提供者</dt>
            <dd>{{ item.provider || '—' }}</dd>
          </div>
          <div>
            <dt>授权来源</dt>
            <dd>{{ item.rights_source || '未填写' }}</dd>
          </div>
          <div>
            <dt>文件大小</dt>
            <dd>{{ item.size_bytes > 0 ? bytes(item.size_bytes) : '—' }}</dd>
          </div>
          <div>
            <dt>视频时长</dt>
            <dd>{{ item.duration_ms > 0 ? duration(item.duration_ms) : '—' }}</dd>
          </div>
          <div>
            <dt>提交时间</dt>
            <dd>{{ item.created_at_ms ? date(item.created_at_ms) : '—' }}</dd>
          </div>
          <div>
            <dt>当前版本</dt>
            <dd class="content-version-id">{{ item.version_id.slice(0, 8) }}</dd>
          </div>
        </dl>
      </section>

      <section v-if="item.description || item.category || item.tags" class="ax-panel content-info">
        <div v-if="item.category || item.tags" class="content-tags">
          <span v-if="item.category" class="ax-pill ax-pill--blue">{{ item.category }}</span>
          <span v-if="item.tags" class="content-tag-text">{{ item.tags }}</span>
        </div>
        <p v-if="item.description">{{ item.description }}</p>
      </section>

      <section v-if="previewing" class="ax-panel">
        <RoomPlayer
          :video="{ title: item.title, playback_resource_id: item.playback_resource_id }"
          review
          @close="previewing = false"
        />
      </section>

      <div class="content-review-grid">
        <PublicationPanel :item="item" :management="info" review @changed="changed" />
        <VersionPanel :item="item" :review="true" @changed="versionsChanged" />
      </div>
    </template>
  </main>
</template>

<style scoped>
.ax-back-row {
  display: flex;
  align-items: center;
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

.content-hero {
  display: grid;
  grid-template-columns: minmax(220px, 360px) minmax(0, 1fr);
  gap: 18px;
  padding: 16px;
  border: 1px solid var(--divider);
  border-radius: 16px;
  background: var(--surface);
  box-shadow: var(--ax-shadow, none);
}

.content-cover {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border-radius: 12px;
  background: var(--input-bg);
  color: var(--text-muted);
}

.content-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.content-duration {
  position: absolute;
  right: 8px;
  bottom: 8px;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgb(7 11 17 / .78);
  color: #fff;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.content-meta {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-content: center;
  gap: 12px 18px;
  margin: 0;
}

.content-meta dt {
  color: var(--text-muted);
  font-size: 11px;
}

.content-meta dd {
  margin: 4px 0 0;
  color: var(--text);
  font-size: 12.5px;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.content-version-id {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
}

.content-info {
  display: grid;
  gap: 8px;
}

.content-info p {
  margin: 0;
  color: var(--text);
  font-size: 12.5px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.content-tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.content-tag-text {
  color: var(--text-muted);
  font-size: 11.5px;
  word-spacing: 4px;
}

.content-review-grid {
  display: grid;
  gap: 16px;
}

.content-review-grid :deep(.panel),
.content-review-grid :deep(.ops-panel) {
  max-width: none;
  margin: 0;
  padding: 16px 18px;
  border: 1px solid var(--divider);
  border-radius: 16px;
  background: var(--surface);
}

.content-review-grid :deep(.ops-panel h2),
.content-review-grid :deep(.panel h2) {
  margin: 0 0 12px;
  font-size: 15px;
}

.content-review-grid :deep(.ops-row),
.content-review-grid :deep(.actions),
.content-review-grid :deep(.panel form) {
  gap: 8px;
}

@media (max-width: 860px) {
  .content-hero {
    grid-template-columns: minmax(0, 1fr);
  }

  .content-meta {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 420px) {
  .content-meta {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
