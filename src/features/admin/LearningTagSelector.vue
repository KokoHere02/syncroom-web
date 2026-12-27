<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'

const props = withDefaults(defineProps<{
  modelValue: readonly string[]
  options: readonly string[]
  disabled?: boolean
}>(), { disabled: false })
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>()

const customOpen = ref(false)
const customQuery = ref('')
const customInput = ref<HTMLInputElement | null>(null)
const normalizedQuery = computed(() => customQuery.value.trim().replace(/\s+/g, ' '))
const normalizedKey = computed(() => normalizedQuery.value.toLocaleLowerCase())
const selectedKeys = computed(() => new Set(props.modelValue.map(value => value.toLocaleLowerCase())))
const limitReached = computed(() => props.modelValue.length >= 20)

const visibleTags = computed(() => {
  const seen = new Set<string>()
  const tags: { name: string; key: string; selected: boolean }[] = []
  const push = (name: string, selected: boolean) => {
    const key = name.toLocaleLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    tags.push({ name, key, selected })
  }
  for (const name of props.modelValue) push(name, true)
  for (const name of props.options) push(name, false)
  return tags
})

const canSubmitCustom = computed(() =>
  !props.disabled &&
  !limitReached.value &&
  normalizedQuery.value.length > 0 &&
  [...normalizedQuery.value].length <= 64 &&
  !selectedKeys.value.has(normalizedKey.value),
)

function update(next: readonly string[]) {
  if (!props.disabled) emit('update:modelValue', [...next])
}

function add(name: string) {
  const clean = name.trim().replace(/\s+/g, ' ')
  const key = clean.toLocaleLowerCase()
  if (!clean || [...clean].length > 64 || limitReached.value || selectedKeys.value.has(key)) return
  update([...props.modelValue, clean])
}

function remove(name: string) {
  const key = name.toLocaleLowerCase()
  update(props.modelValue.filter(value => value.toLocaleLowerCase() !== key))
}

function toggle(name: string) {
  if (props.disabled) return
  if (selectedKeys.value.has(name.toLocaleLowerCase())) remove(name)
  else add(name)
}

function openCustom() {
  if (props.disabled || limitReached.value) return
  customOpen.value = true
  void nextTick(() => customInput.value?.focus())
}

function closeCustom() {
  customOpen.value = false
  customQuery.value = ''
}

function submitCustom() {
  if (!canSubmitCustom.value) return
  add(normalizedQuery.value)
  closeCustom()
}
</script>

<template>
  <div class="learning-tag-selector" role="group" aria-label="选择导入标签">
    <button
      v-for="tag in visibleTags"
      :key="tag.key"
      type="button"
      class="tag-pill"
      :class="{ 'is-selected': tag.selected }"
      :aria-pressed="tag.selected"
      :disabled="disabled || (!tag.selected && limitReached)"
      @click="toggle(tag.name)"
    >{{ tag.name }}</button>

    <form v-if="customOpen" class="tag-custom-form" @submit.prevent="submitCustom">
      <label>
        <span class="sr-only">自定义标签名称</span>
        <input
          ref="customInput"
          v-model="customQuery"
          type="text"
          maxlength="64"
          autocomplete="off"
          placeholder="输入新标签"
          :disabled="disabled"
          @keydown.esc.prevent="closeCustom"
        >
      </label>
      <button type="submit" class="tag-custom-action" :disabled="!canSubmitCustom">添加</button>
      <button type="button" class="tag-custom-cancel" @click="closeCustom">取消</button>
    </form>
    <button
      v-else
      type="button"
      class="tag-custom-trigger"
      :disabled="disabled || limitReached"
      @click="openCustom"
    >+ 自定义标签</button>
  </div>
</template>

<style scoped>
.learning-tag-selector {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.tag-pill,
.tag-custom-trigger,
.tag-custom-action,
.tag-custom-cancel {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 28px;
  padding: 3px 12px;
  border: 1px solid var(--divider);
  border-radius: 999px;
  background: color-mix(in srgb, var(--surface-2) 68%, transparent);
  color: var(--text-muted);
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.3;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color .15s ease, background .15s ease, color .15s ease;
}

.tag-pill.is-selected {
  border-color: color-mix(in srgb, var(--link) 75%, transparent);
  background: color-mix(in srgb, var(--link) 16%, transparent);
  color: var(--link);
  font-weight: 680;
}

.tag-custom-trigger {
  border-style: dashed;
  background: transparent;
  color: var(--text-muted);
}

.tag-pill:focus-visible,
.tag-custom-trigger:focus-visible,
.tag-custom-action:focus-visible,
.tag-custom-cancel:focus-visible {
  outline: 2px solid var(--link);
  outline-offset: 2px;
}

.tag-pill:disabled,
.tag-custom-trigger:disabled,
.tag-custom-action:disabled {
  cursor: default;
  opacity: .5;
}

.tag-custom-form {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.tag-custom-form label {
  min-width: 0;
}

.tag-custom-form input {
  width: 118px;
  min-height: 28px;
  padding: 2px 10px;
  border: 1px solid var(--link);
  border-radius: 999px;
  outline: none;
  background: var(--input-bg);
  color: var(--text);
  font: inherit;
  font-size: 12px;
}

.tag-custom-form input:focus {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--link) 13%, transparent);
}

.tag-custom-action,
.tag-custom-cancel {
  padding-inline: 9px;
}

.tag-custom-action {
  border-color: color-mix(in srgb, var(--link) 62%, transparent);
  background: color-mix(in srgb, var(--link) 15%, transparent);
  color: var(--link);
}

.tag-custom-cancel {
  border-color: transparent;
  background: transparent;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (hover: hover) {
  .tag-pill:not(:disabled):hover,
  .tag-custom-trigger:not(:disabled):hover,
  .tag-custom-action:not(:disabled):hover {
    border-color: color-mix(in srgb, var(--link) 55%, var(--divider));
    color: var(--link);
  }

  .tag-custom-cancel:hover {
    color: var(--text);
  }
}

@media (pointer: coarse) {
  .tag-pill,
  .tag-custom-trigger,
  .tag-custom-action,
  .tag-custom-cancel {
    min-height: 36px;
    padding-inline: 13px;
  }
}

@media (max-width: 520px) {
  .tag-custom-form input {
    min-height: 36px;
    font-size: 16px;
  }
}
</style>
