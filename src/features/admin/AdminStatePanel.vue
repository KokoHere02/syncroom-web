<script setup lang="ts">
import { computed } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'

const props = withDefaults(defineProps<{
  state: 'loading' | 'empty' | 'error'
  title?: string
  description?: string
  retryLabel?: string
  retryable?: boolean
  compact?: boolean
}>(), {
  title: '',
  description: '',
  retryLabel: '重试',
  retryable: true,
  compact: false,
})

const emit = defineEmits<{ retry: [] }>()

const defaultTitle = computed(() => {
  if (props.state === 'loading') return '正在读取后台数据…'
  if (props.state === 'error') return '暂时无法读取数据'
  return '暂无符合条件的记录'
})

const defaultDescription = computed(() => {
  if (props.state === 'loading') return '请稍候，正在获取最新状态。'
  if (props.state === 'error') return '请检查网络连接，或稍后重试。'
  return '调整筛选条件后再试试。'
})
</script>

<template>
  <section
    class="admin-state-card"
    :class="[
      'admin-state-card--' + state,
      { 'admin-state-card--compact': compact },
    ]"
    :role="state === 'error' ? 'alert' : state === 'loading' ? 'status' : undefined"
  >
    <span v-if="state === 'loading'" class="admin-spinner" aria-hidden="true" />
    <span v-else-if="state === 'error'" class="admin-state-card__icon is-error" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d="M12 3 2.8 20h18.4L12 3Z" />
        <path d="M12 9v5m0 3h.01" />
      </svg>
    </span>
    <span v-else class="admin-state-card__icon" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d="M4 7.5h16v11H4z" />
        <path d="M4 7.5 7 4h10l3 3.5M9 12h6" />
      </svg>
    </span>
    <div class="admin-state-card__copy">
      <strong>{{ title || defaultTitle }}</strong>
      <p>{{ description || defaultDescription }}</p>
      <slot />
    </div>
    <AppButton
      v-if="state === 'error' && retryable"
      variant="plain"
      @click="emit('retry')"
    >
      {{ retryLabel }}
    </AppButton>
  </section>
</template>
