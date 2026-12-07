<script setup lang="ts">
import { ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { message } from '../media/api'
import { favorite } from './api'
const props = defineProps<{ id:string }>()
const value = ref<boolean>()
const busy = ref(false)
const error = ref('')
const retry = ref(0)
let signal: AbortSignal
watch([()=>props.id,retry],async (_,__,cleanup)=>{
  const ctrl = new AbortController()
  signal = ctrl.signal; cleanup(()=>ctrl.abort())
  error.value = ''; value.value = undefined; busy.value = true
  try { const v = await favorite(props.id,'GET',ctrl.signal); if (!ctrl.signal.aborted) value.value=v }
  catch(e){if(!ctrl.signal.aborted) error.value=message(e)}
  finally {if(!ctrl.signal.aborted) busy.value=false}
},{immediate:true})
async function toggle() {
  if(busy.value) return
  if(value.value === undefined){retry.value++;return}
  const current = signal
  busy.value=true;error.value=''
  try {const v=await favorite(props.id,value.value?'DELETE':'PUT',current); if(!current.aborted) value.value=v}
  catch(e){if(!current.aborted) error.value=message(e)}
  finally{if(!current.aborted) busy.value=false}
}
</script>
<template>
  <AppButton variant="plain" :busy="busy" :aria-pressed="value" @click="toggle">{{ value ? '取消收藏' : value===undefined && error ? '重试读取收藏' : '收藏视频' }}</AppButton>
  <span v-if="error" role="alert">{{ error }}</span>
</template>
