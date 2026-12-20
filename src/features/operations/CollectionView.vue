<script setup lang="ts">
import { computed } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { useData, object, rows, str, num } from './api'
const props = defineProps<{ id?: string; keyword?: string; category?: string; current?: string }>()
const url = computed(() => props.id ? '/collections/' + encodeURIComponent(props.id) : '/collections?q=' + encodeURIComponent(props.keyword || '') + '&category=' + encodeURIComponent(props.category || ''))
const {data,error,loading,refresh} = useData(url, value => {
  if (!props.id) return { title:'',description:'',collections:rows(value).map(x=>({ id:str(x,'id'),title:str(x,'title'),description:str(x,'description') })),items:[] }
  const c=object(value)
  return {title:str(c,'title'),description:str(c,'description'),collections:[],items:rows(c.items).map(x=>({
    number:num(x,'position'), id:x.playback_resource_id ? str(x,'asset_id') : '', title:x.playback_resource_id ? str(x,'title') : '', resource:x.playback_resource_id ? str(x,'playback_resource_id') : '',
  }))}
})
const next = computed(() => {
  const items=data.value?.items || []
  const index=items.findIndex(x=>x.id===props.current)
  return index<0 ? undefined : items.slice(index+1).find(x=>x.id)
})
</script>
<template>
  <section class="ops-panel">
    <p v-if="loading" role="status">正在读取合集…</p><p v-else-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="refresh">重试</AppButton></p>
    <template v-else-if="data">
      <template v-if="current"><RouterLink :to="'/collections/'+id">{{ data.title }}</RouterLink> · <RouterLink v-if="next" :to="{name:'video',params:{id:next.id},query:{collection:id}}">下一集 · {{ next.title }}</RouterLink><span v-else>已到最后一集</span></template>
      <template v-else-if="id"><h1>{{ data.title }}</h1><p>{{ data.description }}</p><ol class="ops-list"><li v-for="item in data.items" :key="item.number">第 {{ item.number }} 集 · <template v-if="item.id"><RouterLink :to="{name:'video',params:{id:item.id},query:{collection:id}}">{{ item.title }}</RouterLink> · <RouterLink :to="{name:'video',params:{id:item.id},query:{collection:id,create:'1'}}">建房共学</RouterLink></template><span v-else>暂不可用</span></li></ol></template>
      <ul v-else-if="data.collections.length" class="ops-list"><li v-for="c in data.collections" :key="c.id"><RouterLink :to="'/collections/'+c.id">{{ c.title }}</RouterLink><p v-if="c.description">{{ c.description }}</p></li></ul>
      <p v-else>暂无符合条件的公开合集。<RouterLink to="/library?scope=all">查看全部片源</RouterLink></p>
    </template>
  </section>
</template>
