<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { message } from '../../features/media/api'
import { rows, spaceRequest, str, num, object } from '../../features/operations/api'
import '../../styles/admin-aux.css'

interface AssetOption {
  id: string
  title: string
}

interface Draft {
  revision: number
  publicRevision: number
  title: string
  description: string
  items: string[]
}

const route = useRoute()
const router = useRouter()
const collectionId = computed(() => typeof route.params.id === 'string' ? route.params.id : 'new')
const isNew = computed(() => collectionId.value === 'new')

const assets = ref<AssetOption[]>([])
const draft = ref<Draft>()
const publishedTitles = ref<string[]>([])
const title = ref('')
const description = ref('')
const items = ref<string[]>([])
const toAdd = ref('')
const loading = ref(true)
const busy = ref(false)
const publishing = ref(false)
const publishOpen = ref(false)
const error = ref('')
const notice = ref('')
const retry = ref(0)

const assetOptions = computed(() => assets.value.map(asset => ({ value: asset.id, label: asset.title })))
const addableOptions = computed(() => assetOptions.value.filter(option => !items.value.includes(option.value)))
const dirty = computed(() => {
  if (isNew.value) return !!title.value.trim() || !!description.value.trim() || items.value.length > 0
  return title.value !== draft.value?.title
    || description.value !== draft.value?.description
    || items.value.join(',') !== draft.value?.items.join(',')
})
const canSave = computed(() => !!title.value.trim() && !busy.value && (isNew.value || !!draft.value))
const canPublish = computed(() => !!draft.value && !isNew.value && !dirty.value && items.value.length > 0 && !busy.value)
const orderedTitles = computed(() => items.value.map(assetName))

function assetName(id: string) {
  return assets.value.find(asset => asset.id === id)?.title || '已不可用的条目'
}

async function load() {
  loading.value = true
  error.value = ''
  publishedTitles.value = []
  try {
    const assetData = await spaceRequest('/admin/catalog-assets', 'GET')
    assets.value = rows(assetData).map(item => ({ id: str(item, 'id'), title: str(item, 'title') }))
    if (isNew.value) {
      draft.value = { revision: 0, publicRevision: 0, title: '', description: '', items: [] }
      title.value = ''
      description.value = ''
      items.value = []
      return
    }
    const data = await spaceRequest('/admin/collections/' + encodeURIComponent(collectionId.value), 'GET')
    const parsed = object(data)
    const next: Draft = {
      revision: num(parsed, 'revision'),
      publicRevision: num(parsed, 'public_revision'),
      title: str(parsed, 'title'),
      description: str(parsed, 'description'),
      items: rows(parsed.items).map(item => str(item, 'asset_id')),
    }
    draft.value = next
    title.value = next.title
    description.value = next.description
    items.value = [...next.items]
    if (next.publicRevision > 0) {
      try {
        const publicData = await spaceRequest(
          '/collections/' + encodeURIComponent(collectionId.value) + '?r=' + next.publicRevision,
          'GET',
        )
        const publicObject = object(publicData)
        publishedTitles.value = rows(publicObject.items).map((item) => {
          const publicTitle = item.title
          return typeof publicTitle === 'string' && publicTitle ? publicTitle : '已不可用的条目'
        })
      } catch {
        publishedTitles.value = []
      }
    }
  } catch (cause) {
    error.value = message(cause)
  } finally {
    loading.value = false
  }
}

function addItem() {
  if (!toAdd.value || items.value.includes(toAdd.value)) return
  items.value.push(toAdd.value)
  toAdd.value = ''
}

function move(index: number, offset: number) {
  const next = index + offset
  if (next < 0 || next >= items.value.length) return
  const copy = [...items.value]
  const [entry] = copy.splice(index, 1)
  if (entry !== undefined) copy.splice(next, 0, entry)
  items.value = copy
}

async function saveDraft() {
  if (!canSave.value || busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    const result = object(await spaceRequest('/admin/collections', 'POST', {
      id: isNew.value ? '' : collectionId.value,
      title: title.value.trim(),
      description: description.value.trim(),
      revision: draft.value?.revision ?? 0,
      items: items.value,
    }))
    const savedId = str(result, 'id')
    notice.value = '草稿已保存'
    if (isNew.value) {
      await router.replace('/admin/catalog/collections/' + encodeURIComponent(savedId))
    } else {
      retry.value++
    }
  } catch (cause) {
    error.value = message(cause)
  } finally {
    busy.value = false
  }
}

function openPublish() {
  if (canPublish.value) publishOpen.value = true
}

async function publish() {
  if (!draft.value || !canPublish.value || publishing.value) return
  publishing.value = true
  error.value = ''
  notice.value = ''
  try {
    await spaceRequest('/admin/collections/' + encodeURIComponent(collectionId.value) + '/publish', 'POST', {
      revision: draft.value.revision,
    })
    publishOpen.value = false
    notice.value = '合集已发布'
    retry.value++
  } catch (cause) {
    error.value = message(cause)
  } finally {
    publishing.value = false
  }
}

watch([collectionId, retry], load, { immediate: true })
</script>

<template>
  <main class="ax-page">
    <header class="ax-head">
      <div class="ax-head-copy">
        <div class="editor-back-row">
          <AppButton variant="plain" class="editor-back" @click="router.push('/admin/catalog/collections')">返回合集列表</AppButton>
          <span aria-hidden="true">/</span>
          <span>{{ isNew ? '新建合集' : '编辑合集' }}</span>
        </div>
        <h1>{{ title || (isNew ? '新建合集' : '合集编辑') }}</h1>
      </div>
      <div class="ax-toolbar" v-if="!loading && !error">
        <span v-if="draft" class="ax-pill" :class="draft.publicRevision > 0 ? 'ax-pill--green' : ''">
          {{ draft.publicRevision > 0 ? '已发布' : '草稿' }}
        </span>
        <AppButton variant="plain" :busy="loading" @click="retry++">刷新</AppButton>
      </div>
    </header>

    <p v-if="notice" class="ax-notice" role="status">{{ notice }}</p>
    <div v-if="loading" class="ax-state ax-state--center" role="status">正在读取合集…</div>
    <div v-else-if="error && !draft" class="ax-state ax-state--error" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="retry++">重试</AppButton>
    </div>
    <template v-else-if="draft">
      <div class="editor-layout">
        <section class="ax-panel">
          <div class="ax-panel-head">
            <h2>合集信息</h2>
          </div>
          <div class="ax-form-grid">
            <label class="ax-field is-wide">
              标题
              <input v-model="title" maxlength="120" :disabled="busy || publishing" placeholder="填写合集标题">
            </label>
            <label class="ax-field is-wide">
              简介
              <textarea v-model="description" maxlength="1000" :disabled="busy || publishing" placeholder="选填" />
            </label>
          </div>
          <div class="editor-actions">
            <AppButton :busy="busy" :disabled="!canSave" @click="saveDraft">保存草稿</AppButton>
            <AppButton variant="plain" :disabled="!canPublish || dirty" @click="openPublish">发布</AppButton>
          </div>
          <p v-if="dirty" class="editor-dirty-hint">保存草稿后可发布。</p>
          <p v-if="error" class="editor-error" role="alert">{{ error }}</p>
        </section>

        <section class="ax-panel">
          <div class="ax-panel-head">
            <h2>当前公开顺序</h2>
          </div>
          <ol v-if="publishedTitles.length" class="published-order">
            <li v-for="(name, index) in publishedTitles" :key="name + index">{{ name }}</li>
          </ol>
          <p v-else class="editor-empty">尚未发布</p>
        </section>
      </div>

      <section class="ax-panel">
        <div class="ax-panel-head">
          <h2>合集条目</h2>
          <span class="editor-count">{{ items.length }} 集</span>
        </div>
        <div class="item-add-row">
          <div class="item-add-select">
            <AppSelect
              label="选择要添加的作品"
              :value="toAdd"
              :options="addableOptions"
              :disabled="busy || publishing || !addableOptions.length"
              @select="toAdd = $event"
            />
          </div>
          <AppButton variant="plain" :disabled="!toAdd || items.includes(toAdd) || busy" @click="addItem">加入集序</AppButton>
        </div>
        <div v-if="!items.length" class="ax-state ax-state--center">暂无条目</div>
        <ol v-else class="collection-items ax-stagger">
          <li v-for="(id, index) in items" :key="id" :style="{ '--ax-index': index }">
            <article class="collection-item">
              <span class="collection-index">{{ String(index + 1).padStart(2, '0') }}</span>
              <div class="collection-item-copy">
                <strong>{{ assetName(id) }}</strong>
                <code>{{ id }}</code>
              </div>
              <div class="collection-item-actions">
                <AppButton variant="plain" :disabled="index === 0 || busy" aria-label="上移" @click="move(index, -1)">上移</AppButton>
                <AppButton variant="plain" :disabled="index === items.length - 1 || busy" aria-label="下移" @click="move(index, 1)">下移</AppButton>
                <AppButton variant="plain" :disabled="busy" @click="items.splice(index, 1)">移除</AppButton>
              </div>
            </article>
          </li>
        </ol>
      </section>
    </template>

    <ConfirmDialog
      v-model:open="publishOpen"
      title="发布合集"
      :description="'将发布当前 ' + items.length + ' 集顺序。发布后用户端立即生效。'"
      :busy="publishing"
      confirm-label="确认发布"
      @confirm="publish"
    >
      <div class="publish-review">
        <span>本次发布顺序</span>
        <ol>
          <li v-for="name in orderedTitles" :key="name">{{ name }}</li>
        </ol>
      </div>
    </ConfirmDialog>
  </main>
</template>

<style scoped>
.editor-back-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  margin-bottom: 3px;
  color: var(--text-muted);
  font-size: 11.5px;
}

.editor-back {
  min-height: 28px;
  padding: 2px 0;
  color: var(--text-muted);
}

.editor-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(260px, .75fr);
  align-items: start;
  gap: 16px;
}

.editor-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
  padding-top: 13px;
  border-top: 1px solid var(--divider);
}

.editor-dirty-hint,
.editor-empty,
.editor-error {
  margin: 9px 0 0;
  color: var(--text-muted);
  font-size: 11.5px;
}

.editor-error {
  color: var(--error);
}

.published-order {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0 0 0 20px;
  color: var(--text);
  font-size: 12px;
  line-height: 1.55;
}

.editor-count {
  color: var(--text-muted);
  font-size: 11.5px;
}

.item-add-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.item-add-select {
  flex: 1 1 280px;
  max-width: 420px;
}

.item-add-select :deep(.select-control) {
  width: 100%;
}

.collection-items {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.collection-item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 11px;
  padding: 10px 12px;
  border: 1px solid var(--divider);
  border-radius: 12px;
  background: var(--surface);
}

.collection-index {
  color: var(--link);
  font: 600 12px/1 ui-monospace, SFMono-Regular, Consolas, monospace;
}

.collection-item-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.collection-item-copy strong {
  font-size: 12.5px;
  overflow-wrap: anywhere;
}

.collection-item-copy code {
  color: var(--text-muted);
  font: 10px/1.45 ui-monospace, SFMono-Regular, Consolas, monospace;
  overflow-wrap: anywhere;
}

.collection-item-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.collection-item-actions :deep(.app-button) {
  min-height: 30px;
  padding: 3px 8px;
  font-size: 11px;
}

.publish-review {
  display: grid;
  gap: 7px;
}

.publish-review > span {
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 650;
}

.publish-review ol {
  display: grid;
  gap: 5px;
  max-height: 220px;
  overflow: auto;
  margin: 0;
  padding-left: 20px;
  color: var(--text);
  font-size: 12px;
  line-height: 1.55;
}

@media (max-width: 820px) {
  .editor-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 600px) {
  .collection-item {
    grid-template-columns: auto minmax(0, 1fr);
  }

  .collection-item-actions {
    grid-column: 1 / -1;
    padding-left: 23px;
  }

  .item-add-select {
    max-width: none;
  }
}
</style>
