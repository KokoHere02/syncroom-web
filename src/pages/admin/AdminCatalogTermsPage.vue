<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import { message } from '../../features/media/api'
import { rows, spaceRequest, str, num } from '../../features/operations/api'
import '../../styles/admin-aux.css'

interface Term {
  id: number
  kind: 'category' | 'tag'
  name: string
  active: boolean
  sortOrder: number
  revision: number
}

interface Asset {
  id: string
  title: string
  revision: number
  terms: number[]
}

interface TermDraft {
  id: number
  kind: 'category' | 'tag'
  name: string
  active: boolean
  sortOrder: number
  revision: number
}

const terms = ref<Term[]>([])
const assets = ref<Asset[]>([])
const loading = ref(true)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const retry = ref(0)
const replacement = ref('none')
const assetId = ref('')
const binding = ref<number[]>([])

function blankTerm(): TermDraft {
  return { id: 0, kind: 'category', name: '', active: true, sortOrder: 0, revision: 0 }
}

const draft = ref<TermDraft>(blankTerm())
const kindOptions = [
  { value: 'category', label: '分类' },
  { value: 'tag', label: '标签' },
]
const assetOptions = computed(() => assets.value.map(asset => ({ value: asset.id, label: asset.title })))
const selectedAsset = computed(() => assets.value.find(asset => asset.id === assetId.value))
const activeTerms = computed(() => terms.value.filter(term => term.active))
const replacementOptions = computed(() => [
  { value: 'none', label: '保留原绑定' },
  ...terms.value
    .filter(term => term.active && term.kind === draft.value.kind && term.id !== draft.value.id)
    .map(term => ({ value: String(term.id), label: term.name })),
])
const canSaveTerm = computed(() => draft.value.name.trim().length > 0 && !busy.value)

function isTermKind(value: string): value is 'category' | 'tag' {
  return value === 'category' || value === 'tag'
}

function chooseTerm(term: Term) {
  draft.value = {
    id: term.id,
    kind: term.kind,
    name: term.name,
    active: term.active,
    sortOrder: term.sortOrder,
    revision: term.revision,
  }
  replacement.value = 'none'
  notice.value = ''
}

function newTerm() {
  draft.value = blankTerm()
  replacement.value = 'none'
  notice.value = ''
}

function selectKind(value: string) {
  if (isTermKind(value)) draft.value.kind = value
}

watch(selectedAsset, (asset) => {
  binding.value = asset ? [...asset.terms] : []
})

async function load() {
  loading.value = true
  error.value = ''
  const controller = new AbortController()
  try {
    const [termData, assetData] = await Promise.all([
      spaceRequest('/admin/terms', 'GET', undefined, controller.signal),
      spaceRequest('/admin/catalog-assets', 'GET', undefined, controller.signal),
    ])
    terms.value = rows(termData).map((item) => ({
      id: num(item, 'id'),
      kind: str(item, 'kind') === 'tag' ? 'tag' : 'category',
      name: str(item, 'name'),
      active: item.active === true || (typeof item.active === 'number' && item.active === 1),
      sortOrder: num(item, 'sort_order'),
      revision: num(item, 'revision'),
    }))
    assets.value = rows(assetData).map((item) => ({
      id: str(item, 'id'),
      title: str(item, 'title'),
      revision: num(item, 'revision'),
      terms: str(item, 'term_ids').split(',').filter(Boolean).map(Number).filter(Number.isFinite),
    }))
    if (assetId.value && !assets.value.some(asset => asset.id === assetId.value)) assetId.value = ''
  } catch (cause) {
    error.value = message(cause)
  } finally {
    loading.value = false
  }
}

async function saveTerm() {
  if (!canSaveTerm.value || busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    const willDeactivate = !!draft.value.id && !draft.value.active
    const replacementId = willDeactivate && replacement.value !== 'none' ? Number(replacement.value) : 0
    await spaceRequest('/admin/terms', 'POST', {
      id: draft.value.id,
      kind: draft.value.kind,
      name: draft.value.name.trim(),
      active: draft.value.active,
      revision: draft.value.revision,
      sort_order: draft.value.sortOrder,
      replacement_id: replacementId,
    })
    notice.value = draft.value.id ? '词条已保存' : '词条已创建'
    draft.value = blankTerm()
    replacement.value = 'none'
    retry.value++
  } catch (cause) {
    error.value = message(cause)
  } finally {
    busy.value = false
  }
}

async function saveBinding() {
  const asset = selectedAsset.value
  if (!asset || busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await spaceRequest('/admin/catalog-assets/' + encodeURIComponent(asset.id) + '/terms', 'PUT', {
      revision: asset.revision,
      terms: binding.value,
    })
    notice.value = '作品归类已保存'
    retry.value++
  } catch (cause) {
    error.value = message(cause)
  } finally {
    busy.value = false
  }
}

watch(retry, load, { immediate: true })
</script>

<template>
  <main class="ax-page">
    <header class="ax-head">
      <div class="ax-head-copy">
        <h1>分类与标签</h1>
      </div>
      <div class="ax-toolbar">
        <AppButton variant="plain" :busy="loading" @click="retry++">刷新</AppButton>
      </div>
    </header>

    <p v-if="notice" class="ax-notice" role="status">{{ notice }}</p>
    <div v-if="error" class="ax-state ax-state--error" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="retry++">重试</AppButton>
    </div>

    <div class="terms-layout">
      <section class="ax-panel">
        <div class="ax-panel-head">
          <h2>词条</h2>
          <AppButton variant="plain" @click="newTerm">新建词条</AppButton>
        </div>
        <div v-if="loading && !terms.length" class="ax-state ax-state--center" role="status">正在读取词条…</div>
        <div v-else-if="!terms.length" class="ax-state ax-state--center">暂无词条</div>
        <ul v-else class="ax-list ax-stagger terms-list">
          <li v-for="(term, index) in terms" :key="term.id" :style="{ '--ax-index': index }">
            <button
              type="button"
              class="term-row"
              :class="{ 'is-active': draft.id === term.id }"
              :aria-current="draft.id === term.id ? 'true' : undefined"
              @click="chooseTerm(term)"
            >
              <span class="ax-pill" :class="term.kind === 'category' ? 'ax-pill--blue' : 'ax-pill--violet'">
                {{ term.kind === 'category' ? '分类' : '标签' }}
              </span>
              <strong>{{ term.name }}</strong>
              <span class="ax-pill" :class="term.active ? 'ax-pill--green' : ''">
                {{ term.active ? '启用' : '停用' }}
              </span>
            </button>
          </li>
        </ul>
      </section>

      <section class="ax-panel">
        <div class="ax-panel-head">
          <h2>{{ draft.id ? '编辑词条' : '新建词条' }}</h2>
        </div>
        <form class="ax-form-grid" @submit.prevent="saveTerm">
          <label class="ax-field">
            类型
            <AppSelect
              label="词条类型"
              :value="draft.kind"
              :disabled="!!draft.id"
              :options="kindOptions"
              @select="selectKind"
            />
          </label>
          <label class="ax-field">
            排序
            <input v-model.number="draft.sortOrder" type="number" step="1" :disabled="busy">
          </label>
          <label class="ax-field is-wide">
            名称
            <input v-model="draft.name" required maxlength="64" :disabled="busy" placeholder="填写名称">
          </label>
          <label class="term-toggle is-wide">
            <input v-model="draft.active" type="checkbox" :disabled="busy">
            <span>启用词条</span>
          </label>
          <label v-if="draft.id && !draft.active" class="ax-field is-wide">
            迁移已有引用
            <AppSelect
              label="迁移已有引用"
              :value="replacement"
              :options="replacementOptions"
              @select="replacement = $event"
            />
          </label>
          <div class="term-form-actions is-wide">
            <AppButton type="submit" :busy="busy" :disabled="!canSaveTerm">
              {{ draft.id ? '保存词条' : '创建词条' }}
            </AppButton>
            <AppButton v-if="draft.id" variant="plain" :disabled="busy" @click="newTerm">取消编辑</AppButton>
          </div>
        </form>
      </section>
    </div>

    <section class="ax-panel">
      <div class="ax-panel-head">
        <h2>作品归类</h2>
      </div>
      <div class="binding-layout">
        <div class="binding-select">
          <AppSelect
            label="选择公开作品"
            :value="assetId"
            :options="assetOptions"
            @select="assetId = $event"
          />
        </div>
        <div v-if="selectedAsset" class="binding-choices">
          <label v-for="term in activeTerms" :key="term.id" class="binding-choice">
            <input v-model="binding" type="checkbox" :value="term.id" :disabled="busy">
            <span>{{ term.name }}</span>
            <small>{{ term.kind === 'category' ? '分类' : '标签' }}</small>
          </label>
          <div class="binding-actions">
            <AppButton :busy="busy" @click="saveBinding">保存归类</AppButton>
          </div>
        </div>
        <p v-else class="binding-hint">选择一部作品以调整分类和标签。</p>
      </div>
    </section>
  </main>
</template>

<style scoped>
.terms-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(280px, .9fr);
  align-items: start;
  gap: 16px;
}

.terms-list {
  max-height: 520px;
  overflow: auto;
  padding-right: 2px;
}

.term-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 9px 10px;
  border: 1px solid var(--divider);
  border-radius: 11px;
  background: var(--surface);
  color: var(--text);
  text-align: left;
  transition: border-color 180ms ease, background-color 180ms ease;
}

.term-row strong {
  font-size: 12.5px;
  overflow-wrap: anywhere;
}

.term-row:hover {
  border-color: var(--ax-border-strong, var(--divider));
}

.term-row.is-active {
  border-color: color-mix(in srgb, var(--link) 38%, var(--divider));
  background: var(--selection);
}

.term-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
}

.term-toggle input {
  width: 16px;
  height: 16px;
  accent-color: var(--link);
}

.term-form-actions,
.binding-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.binding-layout {
  display: grid;
  gap: 11px;
}

.binding-select {
  max-width: 360px;
}

.binding-select :deep(.select-control) {
  width: 100%;
}

.binding-choices {
  display: grid;
  gap: 8px;
}

.binding-choice {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 6px 9px;
  border: 1px solid var(--divider);
  border-radius: 10px;
  background: var(--input-bg);
  color: var(--text);
  font-size: 12px;
}

.binding-choice input {
  width: 15px;
  height: 15px;
  accent-color: var(--link);
}

.binding-choice span {
  flex: 1;
  overflow-wrap: anywhere;
}

.binding-choice small {
  color: var(--text-muted);
  font-size: 10px;
}

.binding-hint {
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
}

.binding-actions {
  padding-top: 4px;
}

@media (max-width: 860px) {
  .terms-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 560px) {
  .binding-select {
    max-width: none;
  }
}
</style>
