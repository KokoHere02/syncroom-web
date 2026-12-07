<script setup lang="ts">
import { useData, bytes, object, num } from './api'
import AppButton from '../../components/ui/AppButton.vue'
const props = defineProps<{ revision?: number }>()
const { data,error,refresh } = useData(() => '/me/storage-usage?r=' + (props.revision || 0), value => {
  const r = object(value)
  return { used:num(r,'used_bytes'), reserved:num(r,'reserved_bytes'), quota:num(r,'storage_bytes'), file:num(r,'file_bytes') }
})
</script>
<template>
  <p v-if="data" class="muted">存储已用 {{ bytes(data.used) }} · 上传预留 {{ bytes(data.reserved) }} · {{ data.quota ? '剩余 ' + bytes(Math.max(0,data.quota-data.used-data.reserved)) : '未设置个人上限' }} · 单文件上限 {{ bytes(data.file) }}</p>
  <p v-else-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="refresh">重试</AppButton></p>
</template>
