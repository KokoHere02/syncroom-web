<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { ComboboxAnchor, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxItemIndicator, ComboboxRoot, ComboboxTrigger } from 'reka-ui'
import { availablePlaybackResources, deliveryLabel, message, playbackCoverUrl, providerLabel, type AvailablePlaybackResource } from '../media/api'
import AppButton from '../../components/ui/AppButton.vue'
import { timecode } from '../notes/api'
const props = defineProps<{ roomId?: string; playerMenu?: boolean; showDetails?: boolean; disabled?: boolean; menuBoundary?: HTMLElement }>()
const inputId = useId()
const selected = defineModel<AvailablePlaybackResource>()
const query = ref('')
const paging = ref({ index: 0, cursors: [''] })
const cursor = computed(() => paging.value.cursors[paging.value.index] ?? '')
const page = computed(() => paging.value.index + 1)
const items = ref<AvailablePlaybackResource[]>([])
const next = ref('')
const loading = ref(false)
const error = ref('')
const retry = ref(0)
function displayValue() {
  const item = selected.value
  if (!item) return ''
  return props.showDetails ? item.title + '（' + timecode(item.duration_ms) + '）' : item.title
}
function hideUnavailableCover(event: Event) {
  if (event.currentTarget instanceof HTMLImageElement) event.currentTarget.hidden = true
}
function cover(item: AvailablePlaybackResource) {
  return playbackCoverUrl(item)
}
function resetPaging() {
  paging.value = { index: 0, cursors: [''] }
}
watch(query, resetPaging)
watch(() => props.roomId, resetPaging)
watch(selected, () => { query.value = '' })
watch([query, cursor, retry, () => props.roomId], (_, __, cleanup) => {
  const ctrl = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  loading.value = true
  items.value = []; error.value = ''; next.value = ''
  timer = setTimeout(async () => {
    try {
      const result = await availablePlaybackResources({ room_id: props.roomId, q: query.value, cursor: cursor.value }, ctrl.signal)
      if (!ctrl.signal.aborted) {
        items.value = result.items.filter(item => item.kind !== 'peer')
        next.value = result.next_cursor
      }
    } catch (e) { if (!ctrl.signal.aborted) error.value = message(e) }
    finally { if (!ctrl.signal.aborted) loading.value = false }
  }, query.value ? 180 : 0)
  cleanup(() => { clearTimeout(timer); ctrl.abort() })
},{immediate:true})
function previousPage() {
  if (paging.value.index === 0) return
  paging.value = { ...paging.value, index: paging.value.index - 1 }
}
function nextPage() {
  if (!next.value) return
  const cursors = paging.value.cursors.slice(0, paging.value.index + 1)
  cursors.push(next.value)
  paging.value = { index: paging.value.index + 1, cursors }
}
</script>
<template>
  <ComboboxRoot v-model="selected" by="id" ignore-filter open-on-click :disabled="disabled">
    <label class="picker-label" :for="inputId">选择片源</label>
    <ComboboxAnchor as-child>
      <div class="picker-field">
        <svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4.5 4.5"/></svg>
        <ComboboxInput :id="inputId" class="picker-input" placeholder="搜索可观看的片源" :display-value="displayValue" @input="query = ($event.target as HTMLInputElement).value" />
        <ComboboxTrigger class="picker-trigger" aria-label="展开片源">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>
        </ComboboxTrigger>
      </div>
    </ComboboxAnchor>
    <ComboboxContent
      class="media-picker-options"
      :class="{ 'review-menu': playerMenu }"
      position="popper"
      align="start"
      :side-offset="6"
      :collision-boundary="menuBoundary"
      :collision-padding="8"
      hide-when-detached
    >
      <p v-if="loading" class="picker-status" role="status">正在读取片源…</p>
      <div v-else-if="error" class="picker-status picker-error" role="alert">
        <span>{{ error }}</span>
        <AppButton variant="bare" class="text-control" @click="retry++">重试</AppButton>
      </div>
      <p v-else-if="!items.length" class="picker-status" role="status">没有匹配的可播放片源</p>
      <ComboboxItem v-for="item in items" :key="item.id" :value="item" as-child>
        <div class="picker-option">
          <span class="option-preview" aria-hidden="true">
            <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/></svg>
            <img v-if="cover(item)" :src="cover(item)" alt="" loading="lazy" referrerpolicy="no-referrer" @error="hideUnavailableCover" />
          </span>
          <span class="option-copy">
            <span class="option-title">{{ item.title }}</span>
            <span class="option-meta">
              <span class="option-provider">{{ providerLabel(item.provider) }}</span>
              <span v-if="deliveryLabel(item.delivery)" class="option-format">{{ deliveryLabel(item.delivery) }}</span>
            </span>
          </span>
          <span class="option-time">{{ timecode(item.duration_ms) }}</span>
          <span class="option-selection" aria-hidden="true">
            <ComboboxItemIndicator>
              <svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg>
            </ComboboxItemIndicator>
          </span>
        </div>
      </ComboboxItem>
      <div v-if="page > 1 || next" class="picker-pages">
        <AppButton variant="plain" :disabled="page === 1" @click="previousPage">上一页</AppButton>
        <span>第 {{ page }} 页</span>
        <AppButton variant="plain" :disabled="!next" @click="nextPage">下一页</AppButton>
      </div>
    </ComboboxContent>
  </ComboboxRoot>
</template>
<style scoped>
.picker-label {
  display: block;
  margin-bottom: 6px;
  color: var(--text-muted);
  font-size: 13px;
}
.picker-field {
  position: relative;
  display: flex;
  border: 1px solid var(--divider);
  border-radius: 13px;
  background: var(--input-bg);
}
.picker-field:focus-within {
  border-color: var(--link);
  outline: 2px solid color-mix(in srgb, var(--link) 32%, transparent);
  outline-offset: 1px;
}
.picker-field .picker-input {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 9px 48px 9px 38px;
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: var(--text);
  font-size: 14px;
  text-overflow: ellipsis;
}
.picker-field .picker-input:focus { outline: none; }
.picker-input::placeholder { color: var(--text-muted); }
.picker-field:has(:disabled) { opacity: .68; }
.picker-field svg, .picker-option svg {
  display: block;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.picker-field .search-icon {
  position: absolute;
  top: calc(50% - 8px);
  inset-inline-start: 13px;
  color: var(--text-muted);
  pointer-events: none;
}
.picker-trigger {
  position: absolute;
  inset: 0 0 0 auto;
  display: grid;
  place-items: center;
  width: 44px;
  border-radius: 0 12px 12px 0;
  color: var(--text-muted);
  -webkit-tap-highlight-color: transparent;
}
.picker-trigger:is([data-state="open"], :active:enabled) {
  color: var(--link);
  background: color-mix(in srgb, var(--selection) 68%, transparent);
}
.picker-trigger[data-state="open"] svg { transform: rotate(180deg); }
@media (hover: hover) { .picker-trigger:hover:enabled { color: var(--link); } }
@media (prefers-reduced-motion: no-preference) {
  .picker-trigger svg { transition: transform 180ms var(--ease); }
}
:global(.media-picker-options) {
  z-index: 2;
  width: var(--reka-combobox-trigger-width);
  max-width: var(--reka-combobox-content-available-width);
  max-height: min(228px, var(--reka-combobox-content-available-height, 228px));
  gap: 2px;
  padding: 6px;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--divider) transparent;
  border: 1px solid var(--divider);
  border-radius: 14px;
  background: var(--surface);
  box-shadow: inset 0 1px 0 var(--button-highlight), 0 8px 22px var(--button-shadow);
}
.picker-option, .picker-status, .picker-pages { flex: none; }
.picker-option {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) auto 16px;
  align-items: center;
  gap: 8px;
  min-height: 52px;
  padding: 7px 8px;
  border-radius: 9px;
  cursor: pointer;
}
.picker-option[data-state="checked"] { background: color-mix(in srgb, var(--selection) 70%, transparent); }
.picker-option[data-highlighted] { background: var(--selection); }
.option-preview {
  position: relative;
  display: grid;
  place-items: center;
  width: 48px;
  height: 33px;
  overflow: hidden;
  border-radius: 6px;
  background: color-mix(in srgb, var(--selection) 62%, var(--input-bg));
  color: var(--link);
}
.option-preview img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.option-copy { display: grid; gap: 1px; min-width: 0; }
.option-meta { display: flex; align-items: center; gap: 5px; min-width: 0; }
.option-title, .option-provider { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.option-title { color: var(--text); font-size: 14px; line-height: 1.3; font-weight: 600; }
.option-provider, .option-time { color: var(--text-muted); font-size: 12px; line-height: 1.4; }
.option-format { flex: none; padding: 0 5px; border: 1px solid var(--divider); border-radius: 5px; color: var(--link); font: 10px/1.55 ui-monospace, monospace; }
.option-time { font-family: ui-monospace, monospace; font-variant-numeric: tabular-nums; white-space: nowrap; }
.option-selection { color: var(--link); }
.picker-status {
  margin: 0;
  padding: 12px 10px;
  color: var(--text-muted);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.picker-error { display: flex; justify-content: space-between; align-items: center; gap: 10px; color: var(--error); }
.picker-error button { flex: none; }
.picker-pages {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: center;
  gap: 4px;
  padding: 6px 2px 0;
  border-top: 1px solid var(--divider);
  color: var(--text-muted);
  font-size: 12px;
  text-align: center;
}
.picker-pages button { min-height: 32px; padding-inline: 6px; font-size: 12px; }
@media (pointer: coarse) { .picker-pages button { min-height: 44px; } }
</style>
