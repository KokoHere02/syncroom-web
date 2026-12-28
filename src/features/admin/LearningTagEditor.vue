<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, useId, watch } from 'vue'
import { adminErrorMessage, isRequestAborted } from './api'
import {
  updateLearningCollectionTags,
  type LearningResourceGroup,
} from './learning'

const MAX_TAGS = 20
const MAX_TAG_LENGTH = 64
const FIELD_WIDTH = 216
const DROPDOWN_WIDTH = 276
const TOAST_DURATION_MS = 1800

type ToastTone = 'success' | 'error'

interface ToastState {
  tone: ToastTone
  message: string
  canRetry: boolean
}

const props = defineProps<{
  group: LearningResourceGroup
  options: readonly string[]
}>()

const emit = defineEmits<{
  saved: [payload: { collectionId: string; tags: string[]; revision: number }]
}>()

const uid = useId()
const listboxId = `learning-tag-options-${uid}`

const root = ref<HTMLDivElement | null>(null)
const field = ref<HTMLDivElement | null>(null)
const inputRef = ref<HTMLInputElement | null>(null)
const addButtonRef = ref<HTMLButtonElement | null>(null)

const isEditing = ref(false)
const query = ref('')
const activeIndex = ref(0)
const isComposing = ref(false)
const dropdownAlign = ref<'start' | 'end'>('start')
const dropdownPlacement = ref<'bottom' | 'top'>('bottom')
const dropdownMaxHeight = ref(244)
const dropdownReady = ref(false)

const tags = ref<string[]>([...props.group.tags])
const serverTags = ref<string[]>([...props.group.tags])
const revision = ref(props.group.revision)
const pendingTags = ref<string[] | null>(null)
const isSaving = ref(false)
const failedSnapshot = ref<string[] | null>(null)
const toast = ref<ToastState | null>(null)

let controller: AbortController | undefined
let toastTimer: ReturnType<typeof setTimeout> | undefined
let dropdownTimer: ReturnType<typeof setTimeout> | undefined
let disposed = false

const normalizedQuery = computed(() => query.value.trim().replace(/\s+/g, ' '))
const normalizedQueryKey = computed(() => normalizedQuery.value.toLocaleLowerCase())
const selectedKeys = computed(() => new Set(tags.value.map(name => name.toLocaleLowerCase())))
const limitReached = computed(() => tags.value.length >= MAX_TAGS)
const emptyLabel = computed(() => props.group.episodeCount > 1 ? '暂无统一标签' : '暂无标签')

const allTags = computed(() => {
  const seen = new Set<string>()
  const names: string[] = []
  const push = (raw: string) => {
    const name = raw.trim()
    const key = name.toLocaleLowerCase()
    if (!name || seen.has(key)) return
    seen.add(key)
    names.push(name)
  }
  for (const name of props.options) push(name)
  for (const name of props.group.tags) push(name)
  for (const name of serverTags.value) push(name)
  for (const name of tags.value) push(name)
  return names
})

const filteredTags = computed(() => {
  const needle = normalizedQueryKey.value
  if (!needle) return allTags.value
  return allTags.value.filter(name => name.toLocaleLowerCase().includes(needle))
})

const exactMatch = computed(() => allTags.value.find(name =>
  name.toLocaleLowerCase() === normalizedQueryKey.value) ?? '')

const canCreateCustom = computed(() =>
  normalizedQuery.value.length > 0 &&
  [...normalizedQuery.value].length <= MAX_TAG_LENGTH &&
  !exactMatch.value &&
  !limitReached.value,
)

const createOffset = computed(() => (canCreateCustom.value ? 1 : 0))
const optionCount = computed(() => filteredTags.value.length + createOffset.value)
const visibleActiveIndex = computed(() => {
  const count = optionCount.value
  if (!count) return -1
  return Math.min(Math.max(activeIndex.value, 0), count - 1)
})
const activeOptionId = computed(() => {
  if (!isEditing.value || visibleActiveIndex.value < 0) return undefined
  return `${listboxId}-option-${visibleActiveIndex.value}`
})
const emptyMessage = computed(() => {
  if (limitReached.value) return `最多可选择 ${MAX_TAGS} 个标签`
  if (normalizedQuery.value && [...normalizedQuery.value].length > MAX_TAG_LENGTH) {
    return `标签名称最多 ${MAX_TAG_LENGTH} 个字符`
  }
  if (normalizedQuery.value) return '没有匹配的标签'
  return '暂无可选标签，输入名称即可新建。'
})
const syncMessage = computed(() => props.group.episodeCount > 1
  ? `已同步至合集全部 ${props.group.episodeCount} 集`
  : '已同步至当前学习资源')

watch(query, () => {
  if (canCreateCustom.value || !normalizedQueryKey.value) {
    activeIndex.value = 0
    return
  }
  const exactIndex = filteredTags.value.findIndex(name =>
    name.toLocaleLowerCase() === normalizedQueryKey.value)
  activeIndex.value = exactIndex >= 0 ? exactIndex : 0
})

watch(() => props.group, (next) => {
  if (isSaving.value || pendingTags.value) return
  if (tagsUnchanged(next.tags, serverTags.value) && next.revision === revision.value) {
    if (tagsUnchanged(tags.value, next.tags)) tags.value = [...next.tags]
    return
  }
  serverTags.value = [...next.tags]
  tags.value = [...next.tags]
  revision.value = next.revision
})

onUnmounted(() => {
  disposed = true
  controller?.abort()
  removeGlobalListeners()
  if (toastTimer) clearTimeout(toastTimer)
  if (dropdownTimer) clearTimeout(dropdownTimer)
})

function cleanTagNames(input: readonly string[]) {
  const seen = new Set<string>()
  const names: string[] = []
  for (const raw of input) {
    const name = raw.trim()
    const key = name.toLocaleLowerCase()
    if (!name || seen.has(key)) continue
    seen.add(key)
    names.push(name)
  }
  return names
}

function tagsUnchanged(left: readonly string[], right: readonly string[]) {
  const a = cleanTagNames(left)
  const b = cleanTagNames(right)
  if (a.length !== b.length) return false
  const keys = new Set(a.map(name => name.toLocaleLowerCase()))
  return b.every(name => keys.has(name.toLocaleLowerCase()))
}

function isSelected(name: string) {
  return selectedKeys.value.has(name.toLocaleLowerCase())
}

function dismissToast() {
  if (toastTimer) {
    clearTimeout(toastTimer)
    toastTimer = undefined
  }
  toast.value = null
}

function showToast(tone: ToastTone, message: string, canRetry = false) {
  if (toastTimer) {
    clearTimeout(toastTimer)
    toastTimer = undefined
  }
  toast.value = { tone, message, canRetry }
  if (tone === 'success') {
    toastTimer = setTimeout(() => {
      toast.value = null
      toastTimer = undefined
    }, TOAST_DURATION_MS)
  }
}

function removeGlobalListeners() {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  window.removeEventListener('resize', updateDropdownPlacement)
  window.removeEventListener('scroll', updateDropdownPlacement, true)
}

function updateDropdownPlacement() {
  if (!isEditing.value || !field.value) return
  const rect = field.value.getBoundingClientRect()
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight
  const availableWidth = Math.max(0, viewportWidth - 24)
  const dropdownWidth = Math.min(DROPDOWN_WIDTH, availableWidth)
  const expectedWidth = Math.min(FIELD_WIDTH, availableWidth)
  const finalRight = rect.left + Math.max(rect.width, expectedWidth)
  const spaceRight = viewportWidth - 12 - finalRight
  const spaceLeft = rect.left - 12
  dropdownAlign.value = spaceRight >= dropdownWidth || spaceRight >= spaceLeft ? 'start' : 'end'
  const spaceBelow = viewportHeight - rect.bottom - 10
  const spaceAbove = rect.top - 10
  const preferredMaxHeight = 244
  if (spaceBelow >= preferredMaxHeight) dropdownPlacement.value = 'bottom'
  else if (spaceAbove >= preferredMaxHeight) dropdownPlacement.value = 'top'
  else dropdownPlacement.value = spaceBelow >= spaceAbove ? 'bottom' : 'top'
  const available = dropdownPlacement.value === 'bottom' ? spaceBelow : spaceAbove
  dropdownMaxHeight.value = Math.max(0, Math.min(preferredMaxHeight, available))
}

function onFieldTransitionEnd(event: TransitionEvent) {
  if (event.propertyName === 'width') finishExpansion()
}

function finishExpansion() {
  if (dropdownTimer) {
    clearTimeout(dropdownTimer)
    dropdownTimer = undefined
  }
  if (!isEditing.value) return
  updateDropdownPlacement()
  dropdownReady.value = true
}

function focusInputSoon() {
  void nextTick(() => inputRef.value?.focus({ preventScroll: true }))
}

async function startEditing() {
  if (isEditing.value) return
  if (!isSaving.value && !pendingTags.value) {
    serverTags.value = [...props.group.tags]
    tags.value = [...props.group.tags]
    revision.value = props.group.revision
  }
  failedSnapshot.value = null
  query.value = ''
  activeIndex.value = 0
  isComposing.value = false
  dropdownAlign.value = 'start'
  dropdownPlacement.value = 'bottom'
  dropdownMaxHeight.value = 244
  dropdownReady.value = false
  if (dropdownTimer) {
    clearTimeout(dropdownTimer)
    dropdownTimer = undefined
  }
  isEditing.value = true
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  window.addEventListener('resize', updateDropdownPlacement)
  window.addEventListener('scroll', updateDropdownPlacement, true)
  await nextTick()
  updateDropdownPlacement()
  inputRef.value?.focus({ preventScroll: true })
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    finishExpansion()
  } else {
    dropdownTimer = setTimeout(finishExpansion, 260)
  }
}

function closeEditor(restoreFocus = false) {
  if (!isEditing.value) return
  isEditing.value = false
  dropdownReady.value = false
  if (dropdownTimer) {
    clearTimeout(dropdownTimer)
    dropdownTimer = undefined
  }
  query.value = ''
  activeIndex.value = 0
  isComposing.value = false
  removeGlobalListeners()
  if (restoreFocus) {
    void nextTick(() => addButtonRef.value?.focus())
  }
}

function onDocumentPointerDown(event: PointerEvent) {
  if (!isEditing.value) return
  const target = event.target
  if (!(target instanceof Node)) return
  if (root.value?.contains(target)) return
  if (target instanceof Element && target.closest('.tag-toast')) return
  closeEditor(false)
}

function onFocusOut(event: FocusEvent) {
  if (!isEditing.value) return
  const next = event.relatedTarget
  if (next instanceof Node && root.value?.contains(next)) return
  closeEditor(false)
}

function onDropdownMouseDown(event: MouseEvent) {
  const container = event.currentTarget
  if (!(container instanceof HTMLElement)) return
  const rect = container.getBoundingClientRect()
  if (event.clientX >= rect.left + container.clientWidth) return
  event.preventDefault()
}

function onCompositionStart() {
  isComposing.value = true
}

function onCompositionEnd() {
  isComposing.value = false
}

function moveActive(delta: number) {
  const count = optionCount.value
  if (!count) return
  const current = visibleActiveIndex.value
  activeIndex.value = (current + delta + count) % count
  void nextTick(() => {
    const option = root.value?.querySelector<HTMLElement>(`[data-tag-option="${visibleActiveIndex.value}"]`)
    option?.scrollIntoView({ block: 'nearest' })
  })
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing || isComposing.value || event.keyCode === 229) return
  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault()
      moveActive(1)
      break
    case 'ArrowUp':
      event.preventDefault()
      moveActive(-1)
      break
    case 'Enter':
      event.preventDefault()
      if (!event.repeat) submitActive()
      break
    case 'Escape':
      event.preventDefault()
      event.stopPropagation()
      closeEditor(true)
      break
    case 'Backspace':
      if (!query.value) {
        event.preventDefault()
        removeLastTag()
      }
      break
    default:
      break
  }
}

function submitActive() {
  if (visibleActiveIndex.value < 0) return
  if (canCreateCustom.value && visibleActiveIndex.value === 0) {
    createCustom()
    return
  }
  const name = filteredTags.value[visibleActiveIndex.value - createOffset.value]
  if (name) toggleTag(name)
}

function toggleTag(name: string) {
  const key = name.toLocaleLowerCase()
  if (selectedKeys.value.has(key)) {
    applyMutation(tags.value.filter(value => value.toLocaleLowerCase() !== key))
  } else if (limitReached.value) {
    showToast('error', `最多可选择 ${MAX_TAGS} 个标签`)
    return
  } else {
    applyMutation([...tags.value, name])
  }
  if (isEditing.value) {
    query.value = ''
    focusInputSoon()
  }
}

function createCustom() {
  if (!canCreateCustom.value) return
  const name = normalizedQuery.value
  applyMutation([...tags.value, name])
  query.value = ''
  activeIndex.value = 0
  focusInputSoon()
}

function removeTag(name: string) {
  const key = name.toLocaleLowerCase()
  const next = tags.value.filter(value => value.toLocaleLowerCase() !== key)
  if (next.length === tags.value.length) return
  applyMutation(next)
  if (isEditing.value) focusInputSoon()
}

function removeLastTag() {
  if (!tags.value.length) return
  applyMutation(tags.value.slice(0, -1))
  focusInputSoon()
}

function applyMutation(next: readonly string[]) {
  const clean = cleanTagNames(next)
  if (toast.value?.tone === 'error') dismissToast()
  failedSnapshot.value = null
  tags.value = clean
  pendingTags.value = [...clean]
  void flushSaveQueue()
}

async function flushSaveQueue() {
  if (isSaving.value || disposed) return
  const next = pendingTags.value
  pendingTags.value = null
  if (!next || tagsUnchanged(next, serverTags.value)) return
  isSaving.value = true
  const snapshot = [...next]
  const request = new AbortController()
  controller = request
  try {
    const result = await updateLearningCollectionTags(props.group.collectionId, {
      tags: snapshot,
      revision: revision.value,
    }, request.signal)
    if (disposed || request.signal.aborted) return
    serverTags.value = [...result.tags]
    revision.value = result.revision
    if (!pendingTags.value && tagsUnchanged(tags.value, snapshot)) {
      tags.value = [...result.tags]
    }
    showToast('success', syncMessage.value)
    emit('saved', {
      collectionId: result.collectionId,
      tags: [...result.tags],
      revision: result.revision,
    })
  } catch (cause) {
    if (!disposed && !request.signal.aborted && !isRequestAborted(cause)) {
      const desired = pendingTags.value ? [...pendingTags.value] : snapshot
      pendingTags.value = null
      failedSnapshot.value = desired
      tags.value = [...serverTags.value]
      showToast('error', `标签保存失败：${adminErrorMessage(cause)}`, true)
    }
  } finally {
    if (controller === request) {
      controller = undefined
      isSaving.value = false
    }
    if (!disposed && pendingTags.value) void flushSaveQueue()
  }
}

function retrySave() {
  if (!failedSnapshot.value) return
  const next = [...failedSnapshot.value]
  dismissToast()
  failedSnapshot.value = null
  tags.value = next
  pendingTags.value = [...next]
  void flushSaveQueue()
}
</script>

<template>
  <div
    ref="root"
    class="tag-editor"
    :class="{ 'is-editing': isEditing }"
    @focusout="onFocusOut"
  >
    <span v-if="!tags.length && !isEditing" class="tag-empty">{{ emptyLabel }}</span>

    <span v-for="name in tags" :key="name.toLocaleLowerCase()" class="tag-pill" :title="name">
      <span class="tag-pill-text">{{ name }}</span>
      <button
        type="button"
        class="tag-pill-remove"
        :aria-label="`移除标签「${name}」`"
        :title="`移除标签「${name}」`"
        @mousedown.prevent
        @click="removeTag(name)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m7 7 10 10M17 7 7 17" />
        </svg>
      </button>
    </span>

    <div class="tag-combobox" :class="{ 'is-editing': isEditing }">
      <div ref="field" class="tag-field" @transitionend="onFieldTransitionEnd">
        <button
          v-show="!isEditing"
          ref="addButtonRef"
          type="button"
          class="tag-add-button"
          :aria-label="`编辑「${group.title}」的标签`"
          title="添加标签"
          @click="startEditing"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>

        <template v-if="isEditing">
          <svg class="tag-search-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 5 5" />
          </svg>
          <input
            ref="inputRef"
            v-model="query"
            class="tag-input"
            type="text"
            role="combobox"
            :aria-label="`为「${group.title}」搜索或新建标签`"
            aria-autocomplete="list"
            :aria-controls="listboxId"
            :aria-expanded="isEditing"
            :aria-activedescendant="activeOptionId"
            :maxlength="MAX_TAG_LENGTH"
            autocomplete="off"
            spellcheck="false"
            placeholder="搜索或新建标签..."
            @compositionstart="onCompositionStart"
            @compositionend="onCompositionEnd"
            @keydown="onKeydown"
          >
        </template>
      </div>

      <Transition name="tag-dropdown">
        <div
          v-if="isEditing && dropdownReady"
          class="tag-dropdown"
          :class="[`is-${dropdownPlacement}`, `is-align-${dropdownAlign}`]"
          :style="{ maxHeight: `${dropdownMaxHeight}px` }"
          @mousedown="onDropdownMouseDown"
        >
          <ul
            v-if="optionCount"
            :id="listboxId"
            class="tag-listbox"
            role="listbox"
            aria-label="标签候选"
            aria-multiselectable="true"
          >
            <li v-if="canCreateCustom" role="presentation">
              <button
                type="button"
                class="tag-option tag-option--create"
                :class="{ 'is-active': visibleActiveIndex === 0 }"
                role="option"
                :id="`${listboxId}-option-0`"
                :aria-selected="false"
                tabindex="-1"
                :data-tag-option="0"
                @mouseenter="activeIndex = 0"
                @click="createCustom"
              >
                <span class="tag-create-badge" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </span>
                <span class="tag-option-label">回车新建标签 "{{ normalizedQuery }}"</span>
              </button>
            </li>
            <li v-for="(name, index) in filteredTags" :key="name.toLocaleLowerCase()" role="presentation">
              <button
                type="button"
                class="tag-option"
                :class="{
                  'is-active': visibleActiveIndex === index + createOffset,
                  'is-selected': isSelected(name),
                }"
                role="option"
                :id="`${listboxId}-option-${index + createOffset}`"
                :aria-selected="isSelected(name)"
                tabindex="-1"
                :data-tag-option="index + createOffset"
                @mouseenter="activeIndex = index + createOffset"
                @click="toggleTag(name)"
              >
                <span class="tag-option-label"><i aria-hidden="true">#</i>{{ name }}</span>
                <svg v-if="isSelected(name)" class="tag-option-check" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m5 12 4 4L19 6" />
                </svg>
              </button>
            </li>
          </ul>
          <p v-else class="tag-dropdown-empty" role="status">{{ emptyMessage }}</p>
        </div>
      </Transition>
    </div>
  </div>

  <Teleport to="body">
    <Transition name="tag-toast">
      <div
        v-if="toast"
        class="tag-toast"
        :class="`is-${toast.tone}`"
        :role="toast.tone === 'error' ? 'alert' : 'status'"
        :aria-live="toast.tone === 'error' ? 'assertive' : 'polite'"
      >
        <i class="tag-toast-dot" aria-hidden="true"></i>
        <span class="tag-toast-text">{{ toast.message }}</span>
        <button
          v-if="toast.canRetry"
          type="button"
          class="tag-toast-action"
          @click="retrySave"
        >重试</button>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.tag-editor {
  --tag-height: 24px;
  --tag-field-width: 216px;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
  max-width: 100%;
}

.tag-empty {
  color: var(--text-faint);
  font-size: 10.5px;
  line-height: 1.35;
}

.tag-pill {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  min-height: var(--tag-height);
  padding: 0 3px 0 8px;
  border: 1px solid color-mix(in srgb, var(--link) 34%, var(--divider));
  border-radius: 999px;
  background: var(--selection);
  color: var(--link);
  font-size: 10.5px;
  font-weight: 650;
  line-height: 1.35;
  transition: border-color 150ms ease, background-color 150ms ease;
}

.tag-pill-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag-pill-remove {
  display: inline-grid;
  flex: none;
  place-items: center;
  width: 16px;
  height: 16px;
  margin-left: 1px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: currentColor;
  opacity: 0;
  cursor: pointer;
  transition: opacity 140ms ease, background-color 140ms ease;
}

.tag-pill-remove svg {
  width: 8px;
  height: 8px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.1;
  stroke-linecap: round;
}

.tag-pill:hover .tag-pill-remove,
.tag-pill:focus-within .tag-pill-remove {
  opacity: .82;
}

.tag-combobox {
  position: relative;
  display: inline-flex;
  align-items: center;
  max-width: 100%;
}

.tag-field {
  display: flex;
  align-items: center;
  gap: 5px;
  width: var(--tag-height);
  height: var(--tag-height);
  overflow: hidden;
  border: 1px dashed color-mix(in srgb, var(--text-muted) 48%, var(--divider));
  border-radius: 999px;
  background: transparent;
  color: var(--text-muted);
  transition:
    width 200ms var(--ease),
    border-color 150ms ease,
    background-color 150ms ease,
    box-shadow 150ms ease,
    color 150ms ease;
}

.tag-combobox.is-editing .tag-field {
  width: var(--tag-field-width);
  max-width: 100%;
  padding: 0 8px 0 9px;
  border-style: solid;
  border-color: var(--link);
  background: var(--input-bg);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--link) 12%, transparent);
  color: var(--text);
}

.tag-add-button {
  display: grid;
  flex: none;
  place-items: center;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.tag-add-button svg {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}

.tag-search-icon {
  width: 12px;
  height: 12px;
  flex: none;
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1.8;
  stroke-linecap: round;
}

.tag-input {
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 11.5px;
  line-height: 1.2;
}

.tag-input::placeholder {
  color: var(--text-faint);
}

.tag-dropdown {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 28;
  width: min(276px, calc(100vw - 24px));
  padding: 5px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  border: 1px solid color-mix(in srgb, var(--divider) 86%, var(--text-muted) 14%);
  border-radius: 12px;
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  box-shadow:
    0 12px 30px light-dark(rgb(29 46 68 / .14), rgb(0 0 0 / .3)),
    inset 0 1px 0 var(--button-highlight);
  backdrop-filter: blur(16px);
}

.tag-dropdown.is-top {
  top: auto;
  bottom: calc(100% + 6px);
}

.tag-dropdown.is-align-end {
  right: 0;
  left: auto;
}

.tag-listbox {
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.tag-option {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 32px;
  padding: 5px 9px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-soft);
  font: inherit;
  font-size: 12px;
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}

.tag-option.is-active {
  background: color-mix(in srgb, var(--selection) 76%, transparent);
}

.tag-option.is-selected {
  color: var(--link);
  font-weight: 650;
}

.tag-option--create {
  color: var(--link);
  font-weight: 650;
}

.tag-option-label {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.tag-option-label i {
  flex: none;
  color: var(--text-faint);
  font-style: normal;
  font-weight: 500;
}

.tag-option-check {
  width: 14px;
  height: 14px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.tag-create-badge {
  display: grid;
  flex: none;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--link) 18%, transparent);
  color: var(--link);
}

.tag-create-badge svg {
  width: 10px;
  height: 10px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
}

.tag-dropdown-empty {
  margin: 0;
  padding: 12px 8px;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.5;
  text-align: center;
}

.tag-dropdown-enter-active,
.tag-dropdown-leave-active {
  transition: opacity 130ms ease, transform 150ms var(--ease);
}

.tag-dropdown-enter-from,
.tag-dropdown-leave-to {
  opacity: 0;
  transform: translateY(-3px);
}

.tag-dropdown.is-top.tag-dropdown-enter-from,
.tag-dropdown.is-top.tag-dropdown-leave-to {
  transform: translateY(3px);
}

.tag-toast {
  position: fixed;
  bottom: max(26px, env(safe-area-inset-bottom));
  left: 50%;
  z-index: 40;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: calc(100vw - 32px);
  padding: 8px 14px;
  border: 1px solid var(--divider);
  border-radius: 999px;
  background: color-mix(in srgb, var(--surface) 92%, transparent);
  color: var(--text);
  box-shadow: var(--shadow-soft);
  backdrop-filter: blur(14px);
  font-size: 12px;
  line-height: 1.45;
  pointer-events: none;
  transform: translateX(-50%);
}

.tag-toast.is-error {
  border-color: color-mix(in srgb, var(--danger) 34%, var(--divider));
  color: var(--danger);
  pointer-events: auto;
}

.tag-toast-dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  background: var(--green);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--green) 14%, transparent);
}

.tag-toast.is-error .tag-toast-dot {
  background: var(--danger);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--danger) 14%, transparent);
}

.tag-toast-text {
  min-width: 0;
  overflow-wrap: anywhere;
}

.tag-toast-action {
  flex: none;
  min-height: 24px;
  padding: 2px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--link);
  font: inherit;
  font-weight: 650;
}

.tag-toast-enter-active,
.tag-toast-leave-active {
  transition: opacity 160ms ease, transform 180ms var(--ease);
}

.tag-toast-enter-from,
.tag-toast-leave-to {
  opacity: 0;
  transform: translate(-50%, 6px);
}

@media (hover: hover) {
  .tag-combobox:not(.is-editing) .tag-field:hover {
    border-style: solid;
    border-color: color-mix(in srgb, var(--link) 52%, var(--divider));
    background: color-mix(in srgb, var(--link) 10%, transparent);
    color: var(--link);
  }

  .tag-pill:hover {
    border-color: color-mix(in srgb, var(--link) 52%, var(--divider));
  }

  .tag-pill-remove:hover {
    background: color-mix(in srgb, var(--link) 18%, transparent);
    opacity: 1;
  }
}

.tag-add-button:focus-visible,
.tag-pill-remove:focus-visible,
.tag-option:focus-visible,
.tag-toast-action:focus-visible {
  outline: 2px solid var(--link);
  outline-offset: 2px;
}

.tag-add-button:focus-visible {
  border-radius: 999px;
}

@media (pointer: coarse) {
  .tag-editor {
    --tag-height: 46px;
  }

  .tag-pill {
    padding: 0 2px 0 11px;
    font-size: 12px;
  }

  .tag-pill-remove {
    width: 32px;
    height: 46px;
    margin-left: 1px;
    border-radius: 999px;
    opacity: .85;
  }

  .tag-pill-remove svg {
    width: 10px;
    height: 10px;
  }

  .tag-combobox.is-editing .tag-field {
    padding: 0 12px;
  }

  .tag-search-icon {
    width: 15px;
    height: 15px;
  }

  .tag-input {
    font-size: 16px;
  }

  .tag-option {
    min-height: 44px;
    padding: 8px 10px;
    font-size: 13px;
  }

  .tag-create-badge {
    width: 24px;
    height: 24px;
  }

  .tag-toast-action {
    min-height: 36px;
    padding-inline: 10px;
  }
}

@media (max-width: 520px) {
  .tag-input {
    font-size: 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .tag-pill,
  .tag-pill-remove,
  .tag-field,
  .tag-option,
  .tag-dropdown-enter-active,
  .tag-dropdown-leave-active,
  .tag-toast-enter-active,
  .tag-toast-leave-active {
    transition: none;
  }

  .tag-dropdown-enter-from,
  .tag-dropdown-leave-to,
  .tag-toast-enter-from,
  .tag-toast-leave-to {
    transform: none;
  }

  .tag-toast {
    transform: translateX(-50%);
  }
}
</style>
