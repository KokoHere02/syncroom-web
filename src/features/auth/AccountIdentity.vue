<script setup lang="ts">
import { ref } from 'vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import AppButton from '../../components/ui/AppButton.vue'

const props = defineProps<{ nickname: string; id: string }>()
const feedback = ref('')
async function copyId() {
  try {
    await navigator.clipboard.writeText(props.id)
    feedback.value = '已复制'
  } catch {
    feedback.value = '可选中上方 ID 手动复制'
  }
}
</script>
<template>
  <PopoverRoot @update:open="feedback = ''">
    <PopoverTrigger as-child>
      <AppButton class="identity" variant="plain" :aria-label="nickname + '的账号信息'">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="8" r="3.4"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/></svg>
        <span>{{ nickname }}</span>
      </AppButton>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent class="identity-panel" align="end" :side-offset="8" :collision-padding="12" aria-label="账号信息">
        <strong>{{ nickname }}</strong>
        <div class="id-label"><span>用户 ID</span><AppButton variant="plain" @click="copyId">复制</AppButton></div>
        <code>{{ id }}</code><small v-if="feedback" role="status">{{ feedback }}</small>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
<style scoped>
.identity { display: inline-flex; align-items: center; gap: 5px; min-height: 36px; border-radius: 8px; }
.identity svg { width: 18px; height: 18px; }
.identity span { max-width: 7em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.identity-panel { z-index: 8; width: min(280px, calc(100vw - 24px)); padding: 16px; border: 1px solid var(--divider); border-radius: 14px; color: var(--text); background: var(--surface); box-shadow: 0 8px 26px #0002; overflow-wrap: anywhere; }
.id-label { display: flex; justify-content: space-between; align-items: center; margin-top: 8px; color: var(--text-muted); font-size: 12px; }
.id-label button { color: var(--link); padding: 4px 6px; }
code { font-size: 12px; user-select: all; }
small { display: block; color: var(--text-muted); }
@media (max-width: 480px) { .identity { justify-content: center; min-width: 30px; } .identity span { display: none; } }
</style>
