<script setup lang="ts">
import { ref, watch } from 'vue'
import { ComboboxRoot, ComboboxInput, ComboboxContent, ComboboxItem, ComboboxAnchor, ComboboxTrigger } from 'reka-ui'
import { catalog, type CatalogItem } from '../media/library'
import { message } from '../media/api'
import AppButton from '../../components/ui/AppButton.vue'
const props = defineProps<{roomId?:string;playerMenu?:boolean}>()
const selected = defineModel<CatalogItem>()
const query = ref('')
const page = ref(1)
const items = ref<CatalogItem[]>([])
const more = ref(false)
const loading = ref(false)
const error = ref('')
const retry = ref(0)
watch(query, () => { page.value = 1 })
watch([query,page,retry,() => props.roomId], async (_,__,cleanup) => {
  const ctrl = new AbortController()
  cleanup(() => ctrl.abort())
  loading.value = true
  items.value = []; error.value = ''; more.value = false
  try {
    const params = new URLSearchParams({scope:'all',q:query.value,page:String(page.value)})
    if (props.roomId) params.set('room_id', props.roomId)
    const result = await catalog(params,ctrl.signal)
    if (!ctrl.signal.aborted) { items.value = result.items.filter(i => i.status === 'ready' && !i.playback_blocked); more.value = result.more }
  } catch (e) { if (!ctrl.signal.aborted) error.value = message(e) }
  finally { if (!ctrl.signal.aborted) loading.value = false }
},{immediate:true})
</script>
<template>
  <ComboboxRoot v-model="selected" by="version_id" ignore-filter open-on-click class="picker">
    <label for="pick-video">选择片源</label>
    <ComboboxAnchor class="anchor"><ComboboxInput id="pick-video" placeholder="搜索可观看的片源" :display-value="() => selected?.title ?? ''" @input="query = ($event.target as HTMLInputElement).value" /><ComboboxTrigger class="bare-control" aria-label="展开片源">▾</ComboboxTrigger></ComboboxAnchor>
    <ComboboxContent class="options" :class="{'review-menu':playerMenu}">
      <p v-if="loading">正在读取片源…</p>
      <p v-else-if="error">{{ error }} <AppButton variant="plain" @click="retry++">重试</AppButton></p>
      <p v-else-if="!items.length">没有匹配的可播放片源</p>
      <ComboboxItem v-for="item in items" :key="item.version_id" :value="item" class="option">{{ item.title }} · {{ item.provider }}</ComboboxItem>
      <div v-if="page > 1 || more"><AppButton variant="plain" :disabled="page === 1" @click="page--">上一页</AppButton><AppButton variant="plain" :disabled="!more" @click="page++">下一页</AppButton></div>
    </ComboboxContent>
  </ComboboxRoot>
</template>
<style scoped>
.picker { position:relative; }
.anchor { position:relative; }
.anchor input { padding-inline-end:40px; }
.anchor button { position:absolute; inset:2px 3px 2px auto; padding:0 8px; min-height:0; }
.options { position:absolute; inset-inline:0; top:100%; z-index:2; margin-top:3px; border:1px solid var(--divider); border-radius:10px; max-height:190px; overflow:auto; background:var(--surface); }
.option,p { padding:8px 12px; overflow-wrap:anywhere; }
.option[data-highlighted] { background:var(--page-bg); color:var(--link); }
</style>
