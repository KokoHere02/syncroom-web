<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

export interface SegmentOption {
  value: string
  label: string
  badge?: string | number
  id?: string
  controls?: string
}

const props = withDefaults(defineProps<{
  modelValue: string
  options: readonly SegmentOption[]
  label: string
  wrap?: boolean
  variant?: 'pill' | 'plain' | 'compact' | 'underline'
  layout?: 'stretch' | 'auto'
  mode?: 'tabs' | 'toggle'
  disabled?: boolean
}>(), {
  variant: 'pill',
  layout: 'stretch',
  mode: 'tabs',
})
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const root = ref<HTMLElement | null>(null)
const buttons = ref<HTMLElement[]>([])
const ready = ref(false)
const thumbStyle = ref<Record<string, string>>({ opacity: '0' })
let observer: ResizeObserver | undefined

function measure() {
  const index = props.options.findIndex(option => option.value === props.modelValue)
  const button = buttons.value[index]
  if (!button) {
    thumbStyle.value = { ...thumbStyle.value, opacity: '0' }
    return
  }
  if (props.variant === 'underline') {
    const height = 2
    thumbStyle.value = {
      width: `${button.offsetWidth}px`,
      height: `${height}px`,
      transform: `translate3d(${button.offsetLeft}px, ${button.offsetTop + button.offsetHeight - height + 1}px, 0)`,
      opacity: '1',
    }
    return
  }
  thumbStyle.value = {
    width: `${button.offsetWidth}px`,
    height: `${button.offsetHeight}px`,
    transform: `translate3d(${button.offsetLeft}px, ${button.offsetTop}px, 0)`,
    opacity: '1',
  }
}

function select(value: string) {
  if (!props.disabled && value !== props.modelValue) emit('update:modelValue', value)
}

function handleKeydown(event: KeyboardEvent, index: number) {
  if (props.disabled) return
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  let targetIndex = index
  if (event.key === 'ArrowLeft') targetIndex = (index - 1 + props.options.length) % props.options.length
  if (event.key === 'ArrowRight') targetIndex = (index + 1) % props.options.length
  if (event.key === 'Home') targetIndex = 0
  if (event.key === 'End') targetIndex = props.options.length - 1
  select(props.options[targetIndex].value)
  void nextTick(() => buttons.value[targetIndex]?.focus())
}

watch(() => props.modelValue, async () => {
  await nextTick()
  measure()
}, { flush: 'post' })
watch(() => props.options, async () => {
  await nextTick()
  measure()
}, { deep: true, flush: 'post' })

onMounted(() => {
  requestAnimationFrame(() => {
    measure()
    ready.value = true
  })
  observer = new ResizeObserver(measure)
  if (root.value) observer.observe(root.value)
  window.addEventListener('resize', measure)
})
onUnmounted(() => {
  observer?.disconnect()
  window.removeEventListener('resize', measure)
})
</script>

<template>
  <div
    ref="root"
    class="sliding-segments"
    :class="{
      'is-wrap': wrap,
      'is-plain': variant === 'plain',
      'is-compact': variant === 'compact',
      'is-underline': variant === 'underline',
      'is-auto': layout === 'auto',
      'is-disabled': disabled,
    }"
    :role="mode === 'toggle' ? 'group' : 'tablist'"
    :aria-label="label"
  >
    <span class="segment-thumb" :class="{ 'is-ready': ready }" :style="thumbStyle" aria-hidden="true"></span>
    <button
      v-for="(option, index) in options"
      :key="option.value"
      ref="buttons"
      type="button"
      :id="option.id"
      :role="mode === 'toggle' ? undefined : 'tab'"
      class="segment-button"
      :class="{ 'is-selected': modelValue === option.value }"
      :disabled="disabled"
      :aria-selected="mode === 'toggle' ? undefined : modelValue === option.value"
      :aria-pressed="mode === 'toggle' ? modelValue === option.value : undefined"
      :aria-controls="option.controls"
      :tabindex="mode === 'toggle' || modelValue === option.value ? 0 : -1"
      @click="select(option.value)"
      @keydown="handleKeydown($event, index)"
    >
      {{ option.label }}
      <span v-if="option.badge !== undefined && option.badge !== ''" class="segment-badge">{{ option.badge }}</span>
    </button>
  </div>
</template>

<style scoped>
.sliding-segments {
  position: relative;
  display: inline-grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  isolation: isolate;
  padding: 3px;
  border: 1px solid color-mix(in srgb, var(--divider) 74%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--selection) 62%, transparent);
}
.sliding-segments.is-disabled {
  opacity: .62;
}
.sliding-segments.is-wrap {
  display: flex;
  flex-wrap: wrap;
  width: fit-content;
  max-width: 100%;
  border-radius: 16px;
}
.sliding-segments.is-wrap .segment-button {
  flex: 1 1 72px;
}
.sliding-segments.is-auto {
  display: inline-flex;
}
.sliding-segments.is-auto.is-wrap {
  display: flex;
}
.sliding-segments.is-auto .segment-button,
.sliding-segments.is-auto.is-wrap .segment-button {
  flex: none;
}
.sliding-segments.is-plain {
  gap: 2px;
  padding: 2px;
  border: 0;
  border-radius: 10px;
  background: transparent;
}
.sliding-segments.is-plain .segment-button {
  min-height: 32px;
  padding: 0 13px;
  border-radius: 8px;
  font-size: 13px;
}
.segment-thumb {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 0;
  border: 1px solid color-mix(in srgb, var(--divider) 72%, transparent);
  border-radius: 999px;
  background: var(--surface);
  box-shadow:
    0 1px 2px light-dark(rgb(15 23 42 / .05), rgb(0 0 0 / .24)),
    0 6px 14px -10px light-dark(rgb(15 23 42 / .32), rgb(0 0 0 / .72));
  opacity: 0;
  pointer-events: none;
}
.segment-thumb.is-ready {
  transition:
    transform 260ms var(--ease),
    width 260ms var(--ease),
    height 260ms var(--ease),
    opacity 160ms ease;
}
.sliding-segments.is-plain .segment-thumb {
  border-color: transparent;
  border-radius: 8px;
  background: var(--segment-active-bg, var(--selection));
  box-shadow: var(--segment-active-shadow, none);
}
.sliding-segments.is-compact {
  padding: 2px;
  border-radius: 9px;
  background: var(--input-bg);
}
.sliding-segments.is-compact .segment-thumb {
  border-color: var(--segment-active-border, var(--divider));
  border-radius: 6px;
  background: var(--segment-active-bg, color-mix(in srgb, var(--text) 8%, var(--surface)));
  box-shadow: var(
    --segment-active-shadow,
    inset 0 1px 0 var(--button-highlight),
    0 3px 8px -6px var(--button-shadow)
  );
}
.sliding-segments.is-compact .segment-button {
  min-height: 28px;
  padding: 0 8px;
  border-radius: 6px;
  font-size: 12px;
}
.sliding-segments.is-underline {
  gap: 2px;
  padding: 0;
  border: 0;
  border-bottom: 1px solid var(--divider);
  border-radius: 0;
  background: transparent;
}
.sliding-segments.is-underline .segment-button {
  min-height: 40px;
  padding: 0 12px 10px;
  border-radius: 8px 8px 0 0;
  font-size: 13px;
  font-weight: 600;
}
.sliding-segments.is-underline .segment-thumb {
  border: 0;
  border-radius: 2px 2px 0 0;
  background: var(--link);
  box-shadow: none;
}
.segment-button {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 30px;
  padding: 0 14px;
  border-radius: 999px;
  color: var(--text-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 550;
  line-height: 1;
  white-space: nowrap;
  transition: color 180ms ease, transform 140ms var(--ease);
}
.segment-button.is-selected { color: var(--segment-active-text, var(--text)); font-weight: 650; }
.segment-button:active { transform: scale(.97); }
.segment-button:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; }
.segment-button:disabled { cursor: default; }
.segment-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 19px;
  margin-left: 7px;
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--segment-badge-bg, var(--surface-2, var(--selection)));
  color: var(--segment-badge-text, var(--text-muted));
  font-size: 10.5px;
  font-weight: 650;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}
.segment-button.is-selected .segment-badge {
  background: var(--segment-badge-selected-bg, var(--selection));
  color: var(--segment-badge-selected-text, var(--link));
}
@media (hover: hover) {
  .segment-button:not(.is-selected):hover { color: var(--text); }
}
@media (pointer: coarse) {
  .segment-button { min-height: 38px; padding-inline: 15px; }
  .sliding-segments.is-plain .segment-button { min-height: 38px; padding-inline: 14px; }
  .sliding-segments.is-compact .segment-button { min-height: 36px; padding-inline: 13px; }
}
@media (prefers-reduced-motion: reduce) {
  .segment-thumb.is-ready,
  .segment-button { transition: none; }
}
</style>
