<script setup lang="ts">
import { computed,ref,watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { object,num,spaceRequest,useMutation,useData } from './api'
const {data,error,refresh}=useData(()=>'/admin/rules',v=>{const r=object(v);return {revision:num(r,'revision'),room_capacity:num(r,'room_capacity'),owner_rooms:num(r,'owner_rooms'),invite_hours:num(r,'invite_hours'),file_bytes:num(r,'file_bytes'),storage_bytes:num(r,'storage_bytes')}})
const draft=ref({revision:0,room_capacity:0,owner_rooms:3,invite_hours:720,file_bytes:0,storage_bytes:0})
watch(data,r=>{if(r)draft.value={...r}})
const impact=ref(''),approved=ref(''),show=ref(false)
const payload=computed(()=>JSON.stringify(draft.value))
const fields=[{key:'room_capacity',name:'房间人数上限（0 表示未设置）',min:0},{key:'owner_rooms',name:'每位房主进行中房间上限',min:1},{key:'invite_hours',name:'邀请最长有效小时数',min:1},{key:'file_bytes',name:'单文件上限（字节）',min:1},{key:'storage_bytes',name:'个人存储上限（字节，0 表示未设置）',min:0}] as const
const {busy,feedback,run}=useMutation()
function preview(){void run(async()=>{const snapshot=payload.value;const r=object(await spaceRequest('/admin/rules/preview','POST',draft.value));if(snapshot!==payload.value)return;approved.value=snapshot;impact.value='超出新人数配置的房间 '+num(r,'rooms_over_capacity')+' 个，超出房间数的房主 '+num(r,'owners_over_rooms')+' 位，存储超额账号 '+num(r,'owners_over_storage')+' 个，超出单文件限制的视频 '+num(r,'files_over_limit')+' 个。';show.value=true},'')}
function save(){if(approved.value!==payload.value)return;void run(async()=>{await spaceRequest('/admin/rules','PATCH',draft.value);show.value=false;refresh()},'新规则已生效')}
</script>
<template><section class="ops-panel"><h2>规则与配额</h2><p class="muted">下调上限后，已有成员、已签发邀请和已预留上传继续使用原有额度。</p>
<p v-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="refresh">重试</AppButton></p>
<form v-if="data" @submit.prevent="preview"><label v-for="f in fields" :key="f.key">{{ f.name }}<input type="number" step="1" required :min="f.min" v-model.number="draft[f.key]"/></label><AppButton type="submit" :busy="busy">预览影响</AppButton></form>
<p v-if="feedback" role="status">{{ feedback }}</p><ConfirmDialog v-model:open="show" title="应用新规则" :description="impact" :busy="busy" :disabled="approved!==payload" confirm-label="确认生效" @confirm="save"><p v-if="feedback">{{ feedback }}</p></ConfirmDialog></section></template>
