<script setup lang="ts">
import AppButton from '../../components/ui/AppButton.vue'

withDefaults(defineProps<{
  hasMore: boolean
  busy: boolean
  loadedCount: number
  error?: string
  noun?: string
}>(), {
  error: '',
  noun: '条记录',
})

const emit = defineEmits<{ 'load-more': [] }>()
</script>

<template>
  <div
    v-if="hasMore || error || loadedCount > 0"
    class="admin-pagination"
    aria-live="polite"
  >
    <p v-if="error" class="admin-pagination__error" role="alert">{{ error }}</p>
    <p v-else class="admin-pagination__status">
      {{ busy ? '正在加载更多…' : hasMore ? `已显示 ${loadedCount} ${noun}` : `已加载全部 ${loadedCount} ${noun}` }}
    </p>
    <AppButton
      v-if="hasMore || error"
      variant="plain"
      :busy="busy"
      @click="emit('load-more')"
    >
      {{ error ? '重试加载' : '加载更多' }}
    </AppButton>
  </div>
</template>
