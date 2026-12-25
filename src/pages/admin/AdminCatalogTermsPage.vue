<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'
import AdminPageHeader from '../../features/admin/AdminPageHeader.vue'
import AdminStatusPill from '../../features/admin/AdminStatusPill.vue'
import CatalogTermDialog from '../../features/admin/CatalogTermDialog.vue'
import CatalogWorkTermsDialog from '../../features/admin/CatalogWorkTermsDialog.vue'
import {
  type CatalogAsset,
  type CatalogTerm,
  type CatalogTermKind,
} from '../../features/admin/catalogTerms'
import { message } from '../../features/media/api'
import { num, rows, spaceRequest, str } from '../../features/operations/api'

const terms = ref<CatalogTerm[]>([])
const assets = ref<CatalogAsset[]>([])
const loading = ref(true)
const initialLoaded = ref(false)
const error = ref('')
const notice = ref('')
const retry = ref(0)

const kindFilter = ref<'all' | CatalogTermKind>('all')
const termQuery = ref('')
const workFilter = ref<'all' | 'unclassified'>('all')
const workQuery = ref('')

const termDialogOpen = ref(false)
const editingTerm = ref<CatalogTerm | null>(null)
const workDialogOpen = ref(false)
const editingAsset = ref<CatalogAsset | null>(null)

let loadController: AbortController | undefined

const termMap = computed(() => new Map(terms.value.map(term => [term.id, term])))
const categoryTerms = computed(() => terms.value.filter(term => term.kind === 'category'))
const tagTerms = computed(() => terms.value.filter(term => term.kind === 'tag'))

const kindFilterOptions = computed(() => [
  { value: 'all', label: `全部 ${terms.value.length}` },
  { value: 'category', label: `分类 ${categoryTerms.value.length}` },
  { value: 'tag', label: `标签 ${tagTerms.value.length}` },
])

const usageCounts = computed(() => {
  const counts = new Map<number, number>()
  for (const asset of assets.value) {
    for (const termId of new Set(asset.terms)) {
      counts.set(termId, (counts.get(termId) ?? 0) + 1)
    }
  }
  return counts
})

const filteredTerms = computed(() => {
  const needle = termQuery.value.trim().toLocaleLowerCase()
  return terms.value.filter(term => {
    const matchesKind = kindFilter.value === 'all' || term.kind === kindFilter.value
    const matchesQuery = !needle || term.name.toLocaleLowerCase().includes(needle)
    return matchesKind && matchesQuery
  })
})

const unclassifiedCount = computed(() => assets.value.filter(isUnclassified).length)

const workFilterOptions = computed(() => [
  { value: 'all', label: `全部 ${assets.value.length}` },
  { value: 'unclassified', label: `未归类 ${unclassifiedCount.value}` },
])

const filteredAssets = computed(() => {
  const needle = workQuery.value.trim().toLocaleLowerCase()
  return assets.value.filter(asset => {
    if (workFilter.value === 'unclassified' && !isUnclassified(asset)) return false
    if (!needle) return true
    const haystack = [asset.title, assetCategory(asset), ...assetTags(asset).map(term => term.name)]
      .join(' ')
      .toLocaleLowerCase()
    return haystack.includes(needle)
  })
})

const editingUsageCount = computed(() => {
  const term = editingTerm.value
  return term ? usageCounts.value.get(term.id) ?? 0 : 0
})

function isActiveValue(value: unknown) {
  return value === true || value === 1
}

function parseTermKind(value: string): CatalogTermKind {
  return value === 'tag' ? 'tag' : 'category'
}

function isTermActive(termId: number) {
  return termMap.value.get(termId)?.active === true
}

function usageCount(termId: number) {
  return usageCounts.value.get(termId) ?? 0
}

function isUnclassified(asset: CatalogAsset) {
  return !asset.terms.some(isTermActive)
}

function assetCategory(asset: CatalogAsset) {
  for (const termId of asset.terms) {
    const term = termMap.value.get(termId)
    if (term?.active && term.kind === 'category') return term.name
  }
  return ''
}

function assetTags(asset: CatalogAsset) {
  return asset.terms
    .map(termId => termMap.value.get(termId))
    .filter((term): term is CatalogTerm => term?.active === true && term.kind === 'tag')
    .sort((left, right) => left.sortOrder - right.sortOrder || left.id - right.id)
}

function setKindFilter(value: string) {
  if (value === 'all' || value === 'category' || value === 'tag') kindFilter.value = value
}

function setWorkFilter(value: string) {
  if (value === 'all' || value === 'unclassified') workFilter.value = value
}

function refresh() {
  notice.value = ''
  retry.value++
}

function openNewTerm() {
  notice.value = ''
  editingTerm.value = null
  termDialogOpen.value = true
}

function openEditTerm(term: CatalogTerm) {
  notice.value = ''
  editingTerm.value = term
  termDialogOpen.value = true
}

function openWorkTerms(asset: CatalogAsset) {
  notice.value = ''
  editingAsset.value = asset
  workDialogOpen.value = true
}

function handleTermSaved(payload: { message: string; created: boolean; kind: CatalogTermKind }) {
  notice.value = payload.message
  if (payload.created) {
    kindFilter.value = 'all'
    termQuery.value = ''
  }
  retry.value++
}

function handleWorkSaved(payload: { message: string }) {
  notice.value = payload.message
  retry.value++
}

async function load() {
  loadController?.abort()
  const controller = new AbortController()
  loadController = controller
  loading.value = true
  error.value = ''
  try {
    const [termData, assetData] = await Promise.all([
      spaceRequest('/admin/terms', 'GET', undefined, controller.signal),
      spaceRequest('/admin/catalog-assets', 'GET', undefined, controller.signal),
    ])
    if (controller.signal.aborted) return
    terms.value = rows(termData).map(item => ({
      id: num(item, 'id'),
      kind: parseTermKind(str(item, 'kind')),
      name: str(item, 'name'),
      active: isActiveValue(item.active),
      sortOrder: num(item, 'sort_order'),
      revision: num(item, 'revision'),
    }))
    assets.value = rows(assetData).map(item => ({
      id: str(item, 'id'),
      title: str(item, 'title'),
      revision: num(item, 'revision'),
      terms: str(item, 'term_ids')
        .split(',')
        .filter(Boolean)
        .map(Number)
        .filter(Number.isFinite),
    }))
    if (editingAsset.value && !assets.value.some(asset => asset.id === editingAsset.value?.id)) {
      editingAsset.value = null
    }
    if (editingTerm.value && !terms.value.some(term => term.id === editingTerm.value?.id)) {
      editingTerm.value = null
    }
    initialLoaded.value = true
  } catch (cause) {
    if (!controller.signal.aborted) error.value = message(cause)
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}

watch(retry, () => {
  void load()
}, { immediate: true })

onUnmounted(() => {
  loadController?.abort()
})
</script>

<template>
  <main class="admin-page catalog-terms">
    <AdminPageHeader title="分类与标签">
      <template #actions>
        <div class="admin-toolbar">
          <AppButton variant="plain" :busy="loading" @click="refresh">刷新</AppButton>
          <AppButton @click="openNewTerm">新增词条</AppButton>
        </div>
      </template>
    </AdminPageHeader>

    <div v-if="error && initialLoaded" class="page-alert" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" :busy="loading" @click="retry++">重试</AppButton>
    </div>
    <p v-if="notice" class="page-notice" role="status">{{ notice }}</p>

    <section v-if="!initialLoaded && loading && !error" class="admin-panel page-state" role="status">
      正在读取数据…
    </section>
    <section v-else-if="!initialLoaded && error" class="admin-panel page-state is-error" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" :busy="loading" @click="retry++">重试</AppButton>
    </section>

    <template v-else-if="initialLoaded">
      <section class="admin-panel taxonomy-panel" aria-labelledby="terms-heading">
        <header class="taxonomy-head">
          <h2 id="terms-heading">词条</h2>
        </header>
        <div class="taxonomy-tools">
          <SlidingSegmented
            :model-value="kindFilter"
            :options="kindFilterOptions"
            label="筛选词条类型"
            mode="toggle"
            @update:model-value="setKindFilter"
          />
          <label class="taxonomy-search">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m16 16 5 5" />
            </svg>
            <input
              v-model="termQuery"
              type="search"
              maxlength="64"
              placeholder="搜索词条"
              aria-label="搜索词条"
            />
          </label>
        </div>

        <div v-if="!terms.length" class="list-empty" role="status">暂无词条</div>
        <div v-else-if="!filteredTerms.length" class="list-empty" role="status">没有匹配的词条</div>
        <ul v-else class="taxonomy-list term-list">
          <li v-for="term in filteredTerms" :key="term.id" class="term-row">
            <span
              class="admin-kind-tag term-kind"
              :class="term.kind === 'category' ? 'is-blue' : 'is-violet'"
            >
              {{ term.kind === 'category' ? '分类' : '标签' }}
            </span>
            <span class="term-name">{{ term.name }}</span>
            <span class="term-meta">排序 {{ term.sortOrder }} · {{ usageCount(term.id) }} 部作品</span>
            <span class="term-status">
              <AdminStatusPill
                :label="term.active ? '启用' : '停用'"
                :tone="term.active ? 'green' : 'muted'"
              />
            </span>
            <AppButton
              variant="plain"
              class="row-action term-action"
              :disabled="loading"
              :aria-label="'编辑词条 ' + term.name"
              @click="openEditTerm(term)"
            >
              编辑
            </AppButton>
          </li>
        </ul>
      </section>

      <section class="admin-panel taxonomy-panel" aria-labelledby="works-heading">
        <header class="taxonomy-head">
          <h2 id="works-heading">作品归类</h2>
        </header>
        <div class="taxonomy-tools">
          <SlidingSegmented
            :model-value="workFilter"
            :options="workFilterOptions"
            label="筛选作品归类状态"
            mode="toggle"
            @update:model-value="setWorkFilter"
          />
          <label class="taxonomy-search">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m16 16 5 5" />
            </svg>
            <input
              v-model="workQuery"
              type="search"
              maxlength="120"
              placeholder="搜索作品、分类或标签"
              aria-label="搜索作品或已归类词条"
            />
          </label>
        </div>

        <div v-if="!assets.length" class="list-empty" role="status">暂无已发布作品</div>
        <div v-else-if="!filteredAssets.length" class="list-empty" role="status">没有匹配的作品</div>
        <ul v-else class="taxonomy-list work-list">
          <li v-for="asset in filteredAssets" :key="asset.id" class="work-row">
            <div class="work-main">
              <strong class="work-title">{{ asset.title }}</strong>
              <div class="work-terms">
                <template v-if="!isUnclassified(asset)">
                  <span v-if="assetCategory(asset)" class="work-category">{{ assetCategory(asset) }}</span>
                  <span v-for="term in assetTags(asset)" :key="term.id" class="work-tag">
                    # {{ term.name }}
                  </span>
                </template>
                <span v-else class="work-unclassified">未归类</span>
              </div>
            </div>
            <AppButton
              variant="plain"
              class="row-action work-action"
              :disabled="loading"
              :aria-label="'编辑作品归类 ' + asset.title"
              @click="openWorkTerms(asset)"
            >
              编辑归类
            </AppButton>
          </li>
        </ul>
      </section>
    </template>

    <CatalogTermDialog
      v-model:open="termDialogOpen"
      :term="editingTerm"
      :terms="terms"
      :usage-count="editingUsageCount"
      @saved="handleTermSaved"
    />
    <CatalogWorkTermsDialog
      v-model:open="workDialogOpen"
      :asset="editingAsset"
      :terms="terms"
      @saved="handleWorkSaved"
    />
  </main>
</template>

<style scoped>
.catalog-terms {
  min-width: 0;
}

.page-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 0;
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--danger) 32%, var(--divider));
  border-radius: 12px;
  background: color-mix(in srgb, var(--danger-bg) 54%, var(--surface));
  color: var(--danger);
  font-size: 12.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.page-notice {
  margin: 0;
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--green) 28%, var(--divider));
  border-radius: 12px;
  background: color-mix(in srgb, var(--green-bg) 56%, var(--surface));
  color: var(--green);
  font-size: 12.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.page-alert :deep(.app-button),
.page-state :deep(.app-button) {
  flex: none;
  min-height: 32px;
  padding: 4px 10px;
  font-size: 12px;
}

.page-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 160px;
  padding: 28px 18px;
  color: var(--text-muted);
  font-size: 13px;
  text-align: center;
}

.page-state.is-error {
  justify-content: space-between;
  border-color: color-mix(in srgb, var(--danger) 30%, var(--divider));
  color: var(--danger);
  text-align: left;
}

.taxonomy-panel {
  min-width: 0;
}

.taxonomy-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 18px 0;
}

.taxonomy-head h2 {
  margin: 0;
  color: var(--text);
  font-size: 15px;
  font-weight: 690;
  line-height: 1.4;
  letter-spacing: -.015em;
}

.taxonomy-tools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  min-width: 0;
  padding: 11px 18px 12px;
}

.taxonomy-tools :deep(.sliding-segments) {
  justify-self: start;
  max-width: 100%;
}

.taxonomy-search {
  display: flex;
  align-items: center;
  flex: 1 1 190px;
  gap: 7px;
  min-width: 0;
  max-width: 300px;
  min-height: 36px;
  margin-left: auto;
  padding: 0 10px;
  border: 1px solid var(--divider);
  border-radius: 12px;
  background: var(--input-bg);
  transition: border-color 180ms ease, box-shadow 180ms ease;
}

.taxonomy-search:focus-within {
  border-color: var(--link);
  outline: 2px solid color-mix(in srgb, var(--link) 20%, transparent);
  outline-offset: 1px;
}

.taxonomy-search svg {
  flex: none;
  width: 15px;
  height: 15px;
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1.8;
  stroke-linecap: round;
}

.taxonomy-search input {
  flex: 1;
  align-self: stretch;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13px;
}

.taxonomy-search input::placeholder {
  color: var(--text-muted);
  opacity: .86;
}

.list-empty {
  padding: 30px 18px 34px;
  border-top: 1px solid var(--divider);
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.55;
  text-align: center;
}

.taxonomy-list {
  margin: 0;
  padding: 0;
  border-top: 1px solid var(--divider);
  list-style: none;
}

.term-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto auto;
  align-items: center;
  gap: 10px 12px;
  min-width: 0;
  padding: 10px 18px;
  border-bottom: 1px solid color-mix(in srgb, var(--divider) 78%, transparent);
  transition: background-color 150ms ease;
}

.work-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 11px 18px;
  border-bottom: 1px solid color-mix(in srgb, var(--divider) 78%, transparent);
  transition: background-color 150ms ease;
}

.term-row:last-child,
.work-row:last-child {
  border-bottom: 0;
}

.term-kind {
  justify-self: start;
}

.term-name {
  min-width: 0;
  color: var(--text);
  font-size: 13px;
  font-weight: 620;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.term-meta {
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.5;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.term-status {
  justify-self: end;
}

.row-action.app-button {
  flex: none;
  min-height: 32px;
  padding: 4px 10px;
  border-radius: 8px;
  font-size: 12px;
  white-space: nowrap;
}

.work-main {
  display: grid;
  gap: 5px;
  min-width: 0;
}

.work-title {
  color: var(--text);
  font-size: 13px;
  font-weight: 620;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.work-terms {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 6px;
  min-width: 0;
}

.work-category {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--selection);
  color: var(--link);
  font-size: 10.5px;
  font-weight: 660;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.work-tag {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--violet-bg);
  color: var(--violet);
  font-size: 10.5px;
  font-weight: 620;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.work-unclassified {
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.5;
}

.work-action {
  align-self: center;
}

@media (hover: hover) {
  .term-row:hover,
  .work-row:hover {
    background: color-mix(in srgb, var(--selection) 40%, transparent);
  }
}

@media (min-width: 701px) {
  .term-list,
  .work-list {
    max-height: 528px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--divider-strong) transparent;
  }

  .term-list {
    max-height: 436px;
  }
}

@media (max-width: 720px) {
  .taxonomy-head {
    padding: 14px 14px 0;
  }

  .taxonomy-tools {
    padding: 10px 14px 12px;
  }

  .term-row,
  .work-row {
    padding-inline: 14px;
  }

  .list-empty {
    padding-inline: 14px;
  }
}

@media (max-width: 640px) {
  .taxonomy-search {
    flex-basis: 100%;
    width: 100%;
    max-width: none;
    min-height: 40px;
    margin-left: 0;
  }

  .taxonomy-search input {
    font-size: 16px;
  }

  .term-row {
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas:
      "kind name action"
      "meta meta status";
    row-gap: 6px;
  }

  .term-kind {
    grid-area: kind;
  }

  .term-name {
    grid-area: name;
  }

  .term-action {
    grid-area: action;
    justify-self: end;
  }

  .term-meta {
    grid-area: meta;
    white-space: normal;
  }

  .term-status {
    grid-area: status;
  }

  .work-row {
    align-items: start;
  }

  .work-action {
    align-self: start;
  }
}

@media (max-width: 380px) {
  .taxonomy-tools :deep(.segment-button) {
    padding-inline: 9px;
    font-size: 11.5px;
  }

  .work-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .work-action {
    justify-self: start;
  }
}

@media (pointer: coarse) {
  .row-action.app-button {
    min-height: 44px;
    padding-inline: 12px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .term-row,
  .work-row,
  .taxonomy-search {
    transition: none;
  }
}
</style>
