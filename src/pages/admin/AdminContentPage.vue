<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'
import { catalog, duration, reviewSummary, type CatalogItem } from '../../features/media/library'
import { message } from '../../features/media/api'
import { bytes, date } from '../../features/operations/api'
import {
  contentTypeLabel,
  pendingVersions,
  publicationLabel,
  type PendingVersion,
} from '../../features/admin-content/content'
import '../../styles/admin-aux.css'

type Scope = 'pending' | 'published' | 'rejected' | 'offline' | 'failed'
type KindFilter = 'all' | 'asset' | 'version'

interface ContentRow {
  key: string
  kind: 'asset' | 'version'
  assetId: string
  versionId: string
  title: string
  provider: string
  status: string
  failed: boolean
  createdAtMs: number
  durationMs: number
  sizeBytes: number
  note: string
  versionNo: number
}

const route = useRoute()
const router = useRouter()
const scopes: readonly { value: Scope; label: string }[] = [
  { value: 'pending', label: '待审核' },
  { value: 'published', label: '已发布' },
  { value: 'rejected', label: '已退回' },
  { value: 'offline', label: '已下架' },
  { value: 'failed', label: '上传失败' },
]
function queryText(value: unknown) {
  return typeof value === 'string' ? value : ''
}

const scope = computed<Scope>(() => {
  const value = queryText(route.query.status)
  return scopes.some(item => item.value === value) ? value as Scope : 'pending'
})
const rawKind = computed<KindFilter>(() => {
  const value = queryText(route.query.kind) || queryText(route.query.type)
  return ['all', 'asset', 'version'].includes(value) ? value as KindFilter : 'all'
})
const kind = computed<KindFilter>(() => {
  if (scope.value === 'failed') return 'all'
  return scope.value !== 'pending' && rawKind.value === 'version' ? 'all' : rawKind.value
})
const kindOptions = computed(() => {
  if (scope.value === 'pending') {
    return [
      { value: 'all', label: '全部类型' },
      { value: 'asset', label: '首次投稿' },
      { value: 'version', label: '替换版本' },
    ]
  }
  if (scope.value === 'failed') return [{ value: 'all', label: '全部类型' }]
  return [
    { value: 'all', label: '全部类型' },
    { value: 'asset', label: '首次投稿' },
  ]
})
const appliedKeyword = computed(() => queryText(route.query.q).trim())
const keyword = ref(appliedKeyword.value)

const assetRows = ref<ContentRow[]>([])
const pending = ref<PendingVersion[]>([])
const summaryCounts = ref<Partial<Record<Scope, number>>>({})
const loading = ref(false)
const loadingMore = ref(false)
const error = ref('')
const loadMoreError = ref('')
const hasMore = ref(false)
const page = ref(1)
const retry = ref(0)
let loadMoreController: AbortController | undefined
let requestSequence = 0

watch(appliedKeyword, value => { keyword.value = value })

function updateQuery(patch: Record<string, string | undefined>) {
  const next: Record<string, string | undefined> = {}
  for (const [key, value] of Object.entries(route.query)) {
    if (typeof value === 'string') next[key] = value
  }
  next.type = undefined
  Object.assign(next, patch)
  for (const key of Object.keys(next)) if (!next[key]) delete next[key]
  void router.replace({ path: '/admin/content', query: next })
}

function changeScope(value: string) {
  if (!scopes.some(item => item.value === value)) return
  updateQuery({ status: value === 'pending' ? undefined : value, kind: undefined, type: undefined, q: appliedKeyword.value || undefined })
}

function search() {
  updateQuery({
    status: scope.value === 'pending' ? undefined : scope.value,
    kind: kind.value === 'all' ? undefined : kind.value,
    q: keyword.value.trim() || undefined,
  })
}

function rowLink(row: ContentRow) {
  if (row.failed || row.kind === 'version') {
    return '/admin/content/assets/' + encodeURIComponent(row.assetId) + '/versions/' + encodeURIComponent(row.versionId)
  }
  return '/admin/content/assets/' + encodeURIComponent(row.assetId)
}

function fromCatalog(item: CatalogItem): ContentRow {
  const failed = item.status === 'failed'
  return {
    key: failed ? 'failed:' + item.id + ':' + item.version_id : 'asset:' + item.id,
    kind: 'asset',
    assetId: item.id,
    versionId: item.version_id,
    title: item.title,
    provider: item.provider,
    status: failed ? 'failed' : item.publication_status,
    failed,
    createdAtMs: item.created_at_ms ?? 0,
    durationMs: item.duration_ms,
    sizeBytes: item.size_bytes,
    note: item.rights_source ?? '',
    versionNo: 1,
  }
}

function fromVersion(item: PendingVersion): ContentRow {
  return {
    key: 'version:' + item.assetId + ':' + item.versionId,
    kind: 'version',
    assetId: item.assetId,
    versionId: item.versionId,
    title: item.title,
    provider: item.provider,
    status: 'pending',
    failed: false,
    createdAtMs: item.submittedAtMs,
    durationMs: item.durationMs,
    sizeBytes: item.sizeBytes,
    note: item.rightsSource || item.note,
    versionNo: item.versionNo,
  }
}

const rows = computed<ContentRow[]>(() => {
  const needle = appliedKeyword.value.toLocaleLowerCase()
  const versionRows = scope.value === 'pending' && kind.value !== 'asset'
    ? pending.value
        .filter(item => !needle
          || item.title.toLocaleLowerCase().includes(needle)
          || item.provider.toLocaleLowerCase().includes(needle))
        .map(fromVersion)
    : []
  const contentRows = kind.value === 'version' ? [] : assetRows.value
  return [...versionRows, ...contentRows].sort((left, right) => {
    if (left.createdAtMs !== right.createdAtMs) return right.createdAtMs - left.createdAtMs
    return left.key.localeCompare(right.key)
  })
})

function catalogParams(pageNumber: number) {
  return new URLSearchParams({
    scope: scope.value,
    q: appliedKeyword.value,
    page: String(pageNumber),
    review: '1',
  })
}

watch([scope, kind, appliedKeyword, retry], async (_, __, cleanup) => {
  const controller = new AbortController()
  loadMoreController?.abort()
  loadMoreController = undefined
  const sequence = ++requestSequence
  cleanup(() => {
    controller.abort()
    loadMoreController?.abort()
  })
  page.value = 1
  loading.value = true
  loadingMore.value = false
  error.value = ''
  loadMoreError.value = ''
  hasMore.value = false
  try {
    const shouldLoadVersions = scope.value === 'pending'
    const tasks: Promise<void>[] = []
    let nextAssets: ContentRow[] = []
    let nextHasMore = false
    let nextPending: PendingVersion[] = []

    if (!(scope.value === 'pending' && kind.value === 'version')) {
      tasks.push((async () => {
        const result = await catalog(catalogParams(1), controller.signal)
        nextAssets = result.items.map(fromCatalog)
        nextHasMore = result.more
      })())
    }
    if (shouldLoadVersions) {
      tasks.push((async () => {
        nextPending = await pendingVersions(controller.signal)
      })())
    }
    const [settled] = await Promise.all([
      Promise.allSettled(tasks),
      reviewSummary(controller.signal).then(summary => {
        if (!controller.signal.aborted) summaryCounts.value = { ...summary.counts }
      }).catch(() => undefined),
    ])
    if (controller.signal.aborted || sequence !== requestSequence) return
    const rejected = settled.find(result => result.status === 'rejected')
    if (rejected?.status === 'rejected') throw rejected.reason

    pending.value = nextPending
    assetRows.value = nextAssets
    hasMore.value = nextHasMore && kind.value !== 'version'
  } catch (cause) {
    if (!controller.signal.aborted && sequence === requestSequence) error.value = message(cause)
  } finally {
    if (sequence === requestSequence) loading.value = false
  }
}, { immediate: true })

async function loadMore() {
  if (loading.value || loadingMore.value || !hasMore.value) return
  const sequence = requestSequence
  const nextPage = page.value + 1
  const controller = new AbortController()
  loadMoreController?.abort()
  loadMoreController = controller
  loadingMore.value = true
  loadMoreError.value = ''
  try {
    const result = await catalog(catalogParams(nextPage), controller.signal)
    if (controller.signal.aborted || sequence !== requestSequence) return
    const additions = result.items.map(fromCatalog)
    const known = new Set(assetRows.value.map(row => row.key))
    assetRows.value = [...assetRows.value, ...additions.filter(row => !known.has(row.key))]
    page.value = nextPage
    hasMore.value = result.more
  } catch (cause) {
    if (!controller.signal.aborted && sequence === requestSequence) loadMoreError.value = message(cause)
  } finally {
    if (sequence === requestSequence && loadMoreController === controller) {
      loadingMore.value = false
      loadMoreController = undefined
    }
  }
}

function statusLabel(value: string) {
  if (value === 'failed') return '上传失败'
  return publicationLabel(value)
}

function statusTone(value: string) {
  if (value === 'failed') return 'ax-pill--danger'
  if (value === 'pending') return 'ax-pill--warn'
  if (value === 'published') return 'ax-pill--green'
  return 'ax-pill--danger'
}

function rowIconTone(row: ContentRow) {
  if (row.failed) return 'is-danger'
  if (row.kind === 'version') return 'is-violet'
  return statusTone(row.status) === 'ax-pill--warn' ? 'is-warn' : ''
}

const summaryText = computed(() => {
  const base = summaryCounts.value.pending
  if (base === undefined) return ''
  const pendingCount = base + pending.value.length
  return '待审核 ' + pendingCount + ' 项'
})
</script>

<template>
  <main class="ax-page">
    <header class="ax-head">
      <div class="ax-head-copy">
        <h1>公共内容</h1>
        <p v-if="summaryText">{{ summaryText }}</p>
      </div>
      <div class="ax-toolbar">
        <SlidingSegmented
          :model-value="scope"
          :options="scopes"
          label="内容状态"
          @update:model-value="changeScope"
        />
        <AppButton variant="plain" :busy="loading" @click="retry++">刷新</AppButton>
      </div>
    </header>

    <section class="ax-filter-panel" aria-label="内容筛选">
      <div class="ax-filter-row">
        <form class="ax-search" role="search" @submit.prevent="search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
          <input v-model="keyword" type="search" maxlength="120" enterkeyhint="search" aria-label="搜索内容" placeholder="搜索标题或提供者">
        </form>
        <AppButton variant="plain" @click="search">搜索</AppButton>
        <div class="ax-kind-select">
          <AppSelect
            label="内容类型"
            :value="kind"
            :options="kindOptions"
            @select="value => updateQuery({ kind: value === 'all' ? undefined : value, type: undefined, status: scope === 'pending' ? undefined : scope, q: appliedKeyword || undefined })"
          />
        </div>
      </div>
    </section>

    <section class="ax-panel" aria-label="内容处理队列">
      <div class="ax-panel-head">
        <h2>处理队列</h2>
        <span v-if="!loading && !error" class="ax-count">{{ rows.length }} 项</span>
      </div>

      <div v-if="loading" class="ax-state ax-state--center" role="status">正在读取内容队列…</div>
      <div v-else-if="error" class="ax-state ax-state--error" role="alert">
        <span>{{ error }}</span>
        <AppButton variant="plain" @click="retry++">重试</AppButton>
      </div>
      <div v-else-if="!rows.length" class="ax-state ax-state--center">
        <strong>当前队列为空</strong>
        <span>调整筛选后再试</span>
      </div>
      <ul v-else class="ax-list ax-stagger">
        <li v-for="(item, index) in rows" :key="item.key" :style="{ '--ax-index': index }">
          <article class="ax-row">
            <div class="ax-row-main">
              <span class="ax-row-icon" :class="rowIconTone(item)" aria-hidden="true">
                {{ item.failed ? '!' : item.kind === 'version' ? 'V' + (item.versionNo || '') : '稿' }}
              </span>
              <div class="ax-row-copy">
                <RouterLink class="ax-row-title" :to="rowLink(item)">{{ item.title || '未命名内容' }}</RouterLink>
                <div class="ax-row-meta">
                  <span>{{ item.failed ? '失败上传' : contentTypeLabel(item.kind) }}</span>
                  <span aria-hidden="true">·</span>
                  <span>{{ item.provider || '未知提供者' }}</span>
                  <template v-if="item.versionNo > 1">
                    <span aria-hidden="true">·</span>
                    <span>V{{ item.versionNo }}</span>
                  </template>
                  <template v-if="item.durationMs > 0">
                    <span aria-hidden="true">·</span>
                    <span>{{ duration(item.durationMs) }}</span>
                  </template>
                  <template v-if="item.sizeBytes > 0">
                    <span aria-hidden="true">·</span>
                    <span>{{ bytes(item.sizeBytes) }}</span>
                  </template>
                  <template v-if="item.createdAtMs > 0">
                    <span aria-hidden="true">·</span>
                    <span>{{ date(item.createdAtMs) }}</span>
                  </template>
                </div>
                <p v-if="item.note" class="ax-row-note">{{ item.note }}</p>
              </div>
            </div>
            <div class="ax-row-actions">
              <span class="ax-pill" :class="statusTone(item.status)">{{ statusLabel(item.status) }}</span>
              <AppButton
                :variant="item.status === 'pending' || item.failed ? 'primary' : 'plain'"
                @click="router.push(rowLink(item))"
              >{{ item.failed ? '处理' : item.status === 'pending' ? '审核' : '查看' }}</AppButton>
            </div>
          </article>
        </li>
      </ul>
      <p v-if="loadMoreError" class="content-load-error" role="alert">{{ loadMoreError }}</p>
      <div v-if="!loading && !error && (hasMore || loadingMore)" class="ax-pager content-pager">
        <AppButton variant="plain" :busy="loadingMore" @click="loadMore">加载更多</AppButton>
      </div>
    </section>
  </main>
</template>

<style scoped>
.ax-count {
  color: var(--text-muted);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

.ax-kind-select {
  min-width: 132px;
}

.ax-row-note {
  margin: 2px 0 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.content-pager {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--divider);
}

.content-load-error {
  margin: 10px 0 0;
  color: var(--error);
  font-size: 12px;
  text-align: center;
}

@media (max-width: 640px) {
  .ax-toolbar :deep(.sliding-segments) {
    display: flex;
    flex-wrap: wrap;
    width: 100%;
    border-radius: 16px;
  }

  .ax-toolbar :deep(.segment-button) {
    flex: 1 1 72px;
  }

  .ax-kind-select {
    flex: 1 1 140px;
  }

  .ax-kind-select :deep(.select-control) {
    width: 100%;
  }
}
</style>
