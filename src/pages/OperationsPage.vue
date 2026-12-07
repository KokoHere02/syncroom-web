<script setup lang="ts">
import { computed } from 'vue'
import { useRoute,useRouter } from 'vue-router'
import { useAccountStore } from '../features/auth/account'
import AppButton from '../components/ui/AppButton.vue'
import StatisticsPanel from '../features/operations/StatisticsPanel.vue'
import ReportsPanel from '../features/operations/ReportsPanel.vue'
import RulesPanel from '../features/operations/RulesPanel.vue'
import CatalogEditor from '../features/operations/CatalogEditor.vue'
import { rows,str,num,useData } from '../features/operations/api'
const account=useAccountStore(),route=useRoute(),router=useRouter()
const tabs=computed(()=>[{id:'statistics',name:'总览'},{id:'catalog',name:'分类与合集'},{id:'reviews',name:'新版审核'},{id:'reports',name:'举报队列'},...(account.user?.role==='admin'?[{id:'rules',name:'规则与配额'}]:[])])
const tab=computed(()=>tabs.value.find(t=>t.id===route.query.tab)?.id||'statistics')
const {data,error,loading,refresh}=useData(()=>tab.value==='reviews'?'/admin/version-reviews':'',v=>rows(v).map(x=>({id:str(x,'id'),title:str(x,'title'),version:str(x,'version_id'),number:num(x,'version_no'),note:str(x,'review_note')})))
</script>
<template><main class="ops-page"><h1>运营后台</h1><RouterLink to="/admin/media">作品投稿审核</RouterLink>
<nav class="ops-nav" aria-label="运营功能"><AppButton v-for="t in tabs" :key="t.id" variant="plain" :aria-pressed="t.id===tab" @click="router.push({query:{tab:t.id}})">{{ t.name }}</AppButton></nav>
<StatisticsPanel v-if="tab==='statistics'"/><CatalogEditor v-else-if="tab==='catalog'"/><ReportsPanel v-else-if="tab==='reports'" staff/><RulesPanel v-else-if="tab==='rules'"/>
<section v-else class="ops-panel"><h2>待审核的替换版本</h2><p v-if="loading">正在读取…</p><p v-else-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="refresh">重试</AppButton></p><p v-else-if="!data?.length">暂无待审核的新版。</p><ul class="ops-list"><li v-for="v in data" :key="v.version"><RouterLink :to="{name:'video',params:{id:v.id},query:{review:'1'}}">{{ v.title }} · V{{ v.number }}</RouterLink><p>{{ v.note }}</p></li></ul></section></main></template>
