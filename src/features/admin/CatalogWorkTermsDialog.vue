<script setup lang="ts">
import { computed, onUnmounted, ref, useId, watch } from 'vue'
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxPortal,
  ComboboxRoot,
} from 'reka-ui'
import AppSelect from '../../components/ui/AppSelect.vue'
import FormDialog from '../../components/ui/FormDialog.vue'
import { message } from '../media/api'
import { spaceRequest } from '../operations/api'
import {
  MAX_BINDING_TERMS,
  type CatalogAsset,
  type CatalogTerm,
} from './catalogTerms'

const props = defineProps<{
  open: boolean
  asset: CatalogAsset | null
  terms: readonly CatalogTerm[]
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  saved: [payload: { message: string }]
}>()

const tagInputId = useId()
const binding = ref<number[]>([])
const tagQuery = ref('')
const tagMenuOpen = ref(false)
const busy = ref(false)
const actionError = ref('')
let activeController: AbortController | undefined

const termMap = computed(() => new Map(props.terms.map(term => [term.id, term])))
const activeCategories = computed(() => props.terms.filter(term => term.kind === 'category' && term.active))
const activeTags = computed(() => props.terms.filter(term => term.kind === 'tag' && term.active))
const activeTagIds = computed(() => new Set(activeTags.value.map(term => term.id)))

const selectedCategoryId = computed(() => {
  const categoryId = binding.value.find(termId => termMap.value.get(termId)?.kind === 'category')
  return categoryId ?? 0
})
const selectedTagIds = computed(() => binding.value.filter(termId => termMap.value.get(termId)?.kind === 'tag'))
const selectedTagTerms = computed(() => selectedTagIds.value.flatMap((termId) => {
  const term = termMap.value.get(termId)
  return term ? [term] : []
}))
const selectedTermCount = computed(() => (selectedCategoryId.value ? 1 : 0) + selectedTagIds.value.length)
const maxTagSelections = computed(() => selectedCategoryId.value
  ? MAX_BINDING_TERMS - 1
  : MAX_BINDING_TERMS)

const categoryOptions = computed(() => [
  { value: '0', label: '暂不分类' },
  ...activeCategories.value.map(term => ({ value: String(term.id), label: term.name })),
])

const filteredTags = computed(() => {
  const needle = tagQuery.value.trim().toLocaleLowerCase()
  return activeTags.value.filter(term => !needle || term.name.toLocaleLowerCase().includes(needle))
})

const originalActiveIds = computed(() => props.asset?.terms.filter(isTermActive) ?? [])
const bindingDirty = computed(() => normalizedIds(originalActiveIds.value) !== normalizedIds(binding.value))
const inactiveBindingNames = computed(() => {
  const asset = props.asset
  if (!asset) return []
  return asset.terms
    .filter(termId => !isTermActive(termId))
    .map(termId => termMap.value.get(termId)?.name ?? `词条 ${termId}`)
})

const tagPlaceholder = computed(() => {
  if (!activeTags.value.length) return '暂无可用标签'
  if (selectedTermCount.value >= MAX_BINDING_TERMS) return `已达 ${MAX_BINDING_TERMS} 个上限`
  return '搜索并添加标签'
})

function isTermActive(termId: number) {
  return termMap.value.get(termId)?.active === true
}

function normalizedIds(ids: readonly number[]) {
  return [...new Set(ids)].sort((left, right) => left - right).join(',')
}

function orderedBinding() {
  const categoryId = selectedCategoryId.value
  const tagIds = selectedTagIds.value.slice().sort((left, right) => left - right)
  return categoryId ? [categoryId, ...tagIds] : tagIds
}

function resetForm() {
  activeController?.abort()
  activeController = undefined
  busy.value = false
  actionError.value = ''
  tagQuery.value = ''
  tagMenuOpen.value = false
  binding.value = props.asset ? props.asset.terms.filter(isTermActive) : []
}

function updateOpen(value: boolean) {
  if (busy.value) return
  emit('update:open', value)
}

function selectCategory(value: string) {
  if (busy.value) return
  const nextId = value && value !== '0' ? Number(value) : 0
  if (nextId && !activeCategories.value.some(term => term.id === nextId)) return
  const tagIds = selectedTagIds.value
  if (nextId && tagIds.length >= MAX_BINDING_TERMS) {
    actionError.value = `分类与标签合计最多选择 ${MAX_BINDING_TERMS} 个词条`
    return
  }
  binding.value = nextId ? [nextId, ...tagIds] : [...tagIds]
  actionError.value = ''
}

function updateTags(values: unknown) {
  if (busy.value || !Array.isArray(values)) return
  const nextTagIds: number[] = []
  for (const value of values) {
    if (typeof value === 'number' && activeTagIds.value.has(value) && !nextTagIds.includes(value)) {
      nextTagIds.push(value)
    }
  }
  const categoryId = selectedCategoryId.value
  binding.value = categoryId ? [categoryId, ...nextTagIds] : nextTagIds
  tagQuery.value = ''
  actionError.value = ''
}

function removeTag(termId: number) {
  if (busy.value) return
  binding.value = binding.value.filter(id => id !== termId)
  actionError.value = ''
}

function handleTagInvalid() {
  actionError.value = `分类与标签合计最多选择 ${MAX_BINDING_TERMS} 个词条`
}

function clearTagInput() {
  return ''
}

watch(
  () => [props.open, props.asset?.id] as const,
  ([open]) => {
    if (open) resetForm()
    else tagMenuOpen.value = false
  },
)

watch(() => tagQuery.value, () => {
  if (actionError.value) actionError.value = ''
})

onUnmounted(() => activeController?.abort())

async function submit() {
  const asset = props.asset
  if (!asset || busy.value || !bindingDirty.value) return
  tagMenuOpen.value = false
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  busy.value = true
  actionError.value = ''
  try {
    await spaceRequest(
      '/admin/catalog-assets/' + encodeURIComponent(asset.id) + '/terms',
      'PUT',
      {
        revision: asset.revision,
        terms: orderedBinding(),
      },
      controller.signal,
    )
    if (controller.signal.aborted) return
    emit('update:open', false)
    emit('saved', { message: '作品归类已保存' })
  } catch (cause) {
    if (!controller.signal.aborted) actionError.value = message(cause)
  } finally {
    if (activeController === controller) {
      busy.value = false
      activeController = undefined
    }
  }
}
</script>

<template>
  <FormDialog
    :open="open"
    title="编辑归类"
    :description="asset?.title ?? ''"
    size="wide"
    :busy="busy"
    :can-submit="bindingDirty"
    submit-label="保存"
    @update:open="updateOpen"
    @submit="submit"
  >
    <div class="work-terms-form">
      <p v-if="inactiveBindingNames.length" class="inactive-note" role="status">
        保存后将移除已停用词条：{{ inactiveBindingNames.join('、') }}
      </p>

      <div class="form-field">
        <span class="field-label">分类</span>
        <AppSelect
          label="分类"
          :value="String(selectedCategoryId)"
          :options="categoryOptions"
          :disabled="busy"
          @select="selectCategory"
        />
      </div>

      <div class="form-field">
        <div class="field-label-row">
          <label :for="tagInputId" class="field-label">标签</label>
          <span class="field-count">{{ selectedTermCount }} / {{ MAX_BINDING_TERMS }}</span>
        </div>
        <ComboboxRoot
          :model-value="selectedTagIds"
          :open="tagMenuOpen"
          :max="maxTagSelections"
          multiple
          ignore-filter
          open-on-click
          :disabled="busy || !activeTags.length"
          @update:model-value="updateTags"
          @update:open="tagMenuOpen = $event"
          @invalid="handleTagInvalid"
        >
          <ComboboxAnchor as-child>
            <div class="tag-field" :class="{ 'is-disabled': busy || !activeTags.length }">
              <span v-for="term in selectedTagTerms" :key="term.id" class="tag-chip">
                <span class="tag-chip-text"># {{ term.name }}</span>
                <button
                  type="button"
                  class="tag-remove"
                  :aria-label="'移除标签 ' + term.name"
                  :disabled="busy"
                  @click="removeTag(term.id)"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m7 7 10 10M17 7 7 17" />
                  </svg>
                </button>
              </span>
              <ComboboxInput
                :id="tagInputId"
                v-model="tagQuery"
                class="tag-input"
                :display-value="clearTagInput"
                :placeholder="tagPlaceholder"
                :disabled="busy || !activeTags.length"
                autocomplete="off"
              />
            </div>
          </ComboboxAnchor>
          <ComboboxPortal>
            <ComboboxContent
              class="work-tag-options"
              position="popper"
              align="start"
              :side-offset="6"
              :collision-padding="8"
              hide-when-detached
            >
              <ComboboxItem
                v-for="term in filteredTags"
                :key="term.id"
                :value="term.id"
                class="tag-option"
              >
                <span class="tag-option-label"># {{ term.name }}</span>
                <span class="tag-option-check" aria-hidden="true">
                  <ComboboxItemIndicator>
                    <svg viewBox="0 0 24 24">
                      <path d="m5 12 4 4L19 6" />
                    </svg>
                  </ComboboxItemIndicator>
                </span>
              </ComboboxItem>
              <p v-if="!filteredTags.length" class="tag-options-empty" role="status">
                {{ activeTags.length ? '没有匹配的标签' : '暂无标签词条' }}
              </p>
            </ComboboxContent>
          </ComboboxPortal>
        </ComboboxRoot>
      </div>

      <p v-if="actionError" class="form-alert" role="alert">{{ actionError }}</p>
    </div>
  </FormDialog>
</template>

<style scoped>
.work-terms-form {
  display: grid;
  gap: 14px;
  min-width: 0;
}

.form-field {
  display: grid;
  gap: 6px;
  min-width: 0;
  color: var(--text-soft);
  font-size: 12px;
  font-weight: 650;
}

.field-label-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.field-label {
  line-height: 1.45;
}

.field-count {
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}

.work-terms-form :deep(.select-control) {
  width: 100%;
  min-width: 0;
  min-height: 38px;
  padding: 0 11px;
  border-radius: 12px;
  background: var(--input-bg);
  font-size: 13px;
}

.inactive-note {
  margin: 0;
  padding: 9px 11px;
  border: 1px solid color-mix(in srgb, var(--warn) 28%, var(--divider));
  border-radius: 10px;
  background: color-mix(in srgb, var(--warn-bg) 52%, var(--surface));
  color: var(--warn);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.tag-field {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  width: 100%;
  min-width: 0;
  min-height: 42px;
  padding: 5px 8px;
  border: 1px solid var(--divider);
  border-radius: 12px;
  background: var(--input-bg);
  transition: border-color 180ms ease, box-shadow 180ms ease;
}

.tag-field:focus-within {
  border-color: var(--link);
  outline: 2px solid color-mix(in srgb, var(--link) 20%, transparent);
  outline-offset: 1px;
}

.tag-field.is-disabled {
  opacity: .62;
}

.tag-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  max-width: 100%;
  min-height: 28px;
  padding: 2px 4px 2px 9px;
  border-radius: 999px;
  background: var(--violet-bg);
  color: var(--violet);
  font-size: 12px;
  font-weight: 620;
  line-height: 1.4;
}

.tag-chip-text {
  min-width: 0;
  overflow-wrap: anywhere;
}

.tag-remove {
  display: inline-grid;
  flex: none;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  color: currentColor;
  transition: background-color 140ms ease;
}

.tag-remove svg {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
}

.tag-remove:disabled {
  opacity: .5;
}

.tag-input {
  flex: 1 1 132px;
  min-width: 96px;
  min-height: 32px;
  padding: 0 3px;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  font-weight: 400;
}

.tag-input::placeholder {
  color: var(--text-muted);
  opacity: .9;
}

.tag-input:disabled {
  cursor: default;
}

:global(.work-tag-options) {
  z-index: 22;
  width: var(--reka-combobox-trigger-width);
  max-width: var(--reka-combobox-content-available-width);
  max-height: min(220px, var(--reka-combobox-content-available-height, 220px));
  padding: 6px;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--divider);
  border-radius: 13px;
  background: var(--surface);
  box-shadow:
    inset 0 1px 0 var(--button-highlight),
    0 12px 28px light-dark(rgb(15 23 42 / .2), rgb(0 0 0 / .5));
}

.tag-option {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 16px;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 7px 9px;
  border-radius: 8px;
  color: var(--text);
  font-size: 13px;
  line-height: 1.4;
  cursor: pointer;
}

.tag-option[data-highlighted] {
  background: var(--selection);
}

.tag-option[data-state="checked"] {
  color: var(--violet);
  font-weight: 620;
}

.tag-option-label {
  min-width: 0;
  overflow-wrap: anywhere;
}

.tag-option-check {
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  color: var(--violet);
}

.tag-option-check svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.tag-options-empty {
  margin: 0;
  padding: 10px 9px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.5;
  text-align: center;
}

.form-alert {
  margin: 0;
  padding: 9px 11px;
  border: 1px solid color-mix(in srgb, var(--danger) 32%, var(--divider));
  border-radius: 10px;
  background: color-mix(in srgb, var(--danger-bg) 54%, var(--surface));
  color: var(--danger);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

@media (hover: hover) {
  .tag-remove:hover:enabled {
    background: color-mix(in srgb, var(--violet) 16%, transparent);
  }

  .tag-option:hover {
    background: color-mix(in srgb, var(--selection) 68%, transparent);
  }
}

@media (max-width: 420px) {
  .work-terms-form :deep(.select-control),
  .tag-input {
    font-size: 16px;
  }
}

@media (pointer: coarse) {
  .work-terms-form :deep(.select-control) {
    min-height: 44px;
  }

  .tag-field {
    min-height: 44px;
  }

  .tag-chip {
    min-height: 32px;
  }

  .tag-remove {
    width: 28px;
    height: 28px;
  }

  .tag-option {
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .tag-field,
  .tag-remove {
    transition: none;
  }
}
</style>
