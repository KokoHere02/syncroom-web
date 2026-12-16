<script setup lang="ts">
import { computed } from 'vue'
import { useData, bytes, object, num } from './api'
import AppButton from '../../components/ui/AppButton.vue'
const props = defineProps<{ revision?: number; detailed?: boolean }>()
const { data,error,refresh } = useData(() => '/me/storage-usage?r=' + (props.revision || 0), value => {
  const r = object(value)
  return { used:num(r,'used_bytes'), reserved:num(r,'reserved_bytes'), quota:num(r,'storage_bytes'), file:num(r,'file_bytes') }
})
const usagePercent = computed(() => {
  const current = data.value
  if (!current?.quota) return 0
  return Math.min(100, Math.max(0, (current.used + current.reserved) / current.quota * 100))
})
</script>
<template>
  <section v-if="data && detailed" class="storage-card" aria-label="个人片源存储空间">
    <header>
      <span>个人片源存储空间</span>
      <strong>{{ bytes(data.used) }} <i>/</i> {{ data.quota ? bytes(data.quota) : '未设置上限' }}</strong>
    </header>
    <div class="storage-track" role="progressbar" aria-label="存储使用进度" :aria-valuenow="Math.round(usagePercent)" aria-valuemin="0" aria-valuemax="100">
      <i :style="{ width: usagePercent + '%' }"></i>
    </div>
    <p>
      上传预留 {{ bytes(data.reserved) }}
      <span aria-hidden="true">·</span>
      {{ data.quota ? '剩余 ' + bytes(Math.max(0,data.quota-data.used-data.reserved)) : '未设置个人上限' }}
      <span aria-hidden="true">·</span>
      单文件上限 {{ bytes(data.file) }}
    </p>
  </section>
  <p v-else-if="data" class="muted">存储已用 {{ bytes(data.used) }} · 上传预留 {{ bytes(data.reserved) }} · {{ data.quota ? '剩余 ' + bytes(Math.max(0,data.quota-data.used-data.reserved)) : '未设置个人上限' }} · 单文件上限 {{ bytes(data.file) }}</p>
  <p v-else-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="refresh">重试</AppButton></p>
</template>
<style scoped>
.storage-card {
  display: grid;
  gap: 9px;
  min-width: 0;
  padding: 14px 16px 13px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 14px;
  background: var(--ws-card, var(--surface));
  box-shadow: var(--ws-shadow, none);
}
.storage-card header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  color: var(--text-muted);
  font-size: 12px;
}
.storage-card strong {
  flex: none;
  color: var(--text);
  font-size: 12px;
  font-weight: 620;
  font-variant-numeric: tabular-nums;
}
.storage-card strong i { padding-inline: 3px; color: var(--text-muted); font-style: normal; font-weight: 400; }
.storage-track {
  height: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: color-mix(in srgb, var(--selection) 84%, var(--divider));
}
.storage-track i {
  display: block;
  height: 100%;
  min-width: 2px;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--button-mid), var(--button-top));
  transition: width 320ms var(--ease);
}
.storage-card p {
  margin: 0;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.storage-card p span { padding-inline: 4px; opacity: .65; }
@media (max-width: 520px) {
  .storage-card header { align-items: flex-start; flex-direction: column; gap: 3px; }
}
</style>
