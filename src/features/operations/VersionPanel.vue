<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, ref } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import StorageUsage from './StorageUsage.vue'
import { uploadVideo } from '../media/upload'
import type { CatalogItem } from '../media/library'
import { bytes,date,num,rows,str,spaceRequest,useData,useMutation } from './api'
const Player = defineAsyncComponent(()=>import('../media/RoomPlayer.vue'))
const props=defineProps<{ item:CatalogItem; review:boolean }>()
const emit=defineEmits<{ changed:[] }>()
const {data,error,loading,refresh}=useData(()=>'/media/'+props.item.id+'/versions',v=>rows(v).map(x=>({
  version_id:str(x,'version_id'), playback_resource_id:str(x,'playback_resource_id'), number:num(x,'version_no'), stage:str(x,'lifecycle'), status:str(x,'status'), blocked:x.blocked===true,
  expected_size_bytes:num(x,'expected_size_bytes'),file_sha256:str(x,'file_sha256'),duration:num(x,'duration_ms'),created:num(x,'created_at_ms'),note:str(x,'review_note'),
})))
const open = computed(()=>data.value?.find(x=>['pending','candidate','rejected'].includes(x.stage)&&x.status!=='failed'))
const {busy,feedback,run}=useMutation()
const progress=ref(''),preview=ref(''),note=ref(''),action=ref(''),target=ref(''),file=ref<File>()
const previewItem=computed(()=>data.value?.find(x=>x.version_id===preview.value))
const controller=new AbortController()
onBeforeUnmount(()=>controller.abort())
const labels:Record<string,string>={active:'当前版',history:'历史版',candidate:'候选版',pending:'等待新版审核',rejected:'已退回',cancelled:'已取消',activate:'启用新版',submit:'提交新版审核',reject:'退回新版',publish:'发布新版',cancel:'取消候选版',block:'禁播此版本',ready:'可播放',uploading:'待完成上传',processing:'校验中',failed:'处理失败'}
function pick(event:Event){if(event.target instanceof HTMLInputElement) file.value=event.target.files?.[0]}
function upload(){
  const selected=file.value
  if (!selected) return
  void run(async()=>{
    try {await uploadVideo(selected,open.value?.status==='uploading'?open.value:null,controller.signal,p=>{ progress.value=p.step+' '+p.percent+'%' },async()=>{}, {id:props.item.id,expected_revision:props.item.revision,operation_id:crypto.randomUUID()})}
    finally {if(!controller.signal.aborted) refresh()}
    file.value=undefined; emit('changed')
  },'新版已上传')
}
function ask(id:string,kind:string){target.value=id;note.value='';feedback.value='';action.value=kind}
function apply(){void run(async()=>{
  await spaceRequest('/media/'+props.item.id+'/versions/'+target.value+'/'+action.value,'POST',{revision:props.item.revision,note:note.value})
  action.value='';emit('changed')
})}
</script>
<template><section class="ops-panel">
  <h2>片源版本</h2><StorageUsage v-if="!review" :revision="item.revision"/>
  <p v-if="loading" role="status">正在读取版本…</p><p v-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="refresh">重试</AppButton></p>
  <template v-if="!review && item.status==='ready' && !item.playback_blocked && item.publication_status!=='pending' && (!open || open.status==='uploading')">
    <p class="muted">原房间和笔记继续使用原版本。新版启用后，新打开的收藏会播放新版。</p>
    <label>{{ open ? '选择原文件续传' : '替换片源' }}<input type="file" accept=".mp4,video/mp4" :disabled="busy" @change="pick"/></label>
    <AppButton :busy="busy && !action" :disabled="!file" @click="upload">{{ open ? '继续上传' : '上传新版' }}</AppButton>
    <span role="status">{{ progress }}</span>
  </template>
  <ul class="ops-list"><li v-for="v in data" :key="v.version_id"><strong>V{{ v.number }} · {{ labels[v.stage] }} · {{ v.blocked ? '已禁播' : labels[v.status] }}</strong>
    <p class="muted">{{ bytes(v.expected_size_bytes) }} · {{ Math.round(v.duration/1000) }} 秒 · {{ date(v.created) }} <span v-if="v.note"> · {{ v.note }}</span></p>
    <div class="ops-row"><AppButton v-if="!v.blocked && v.status==='ready' && v.stage!=='cancelled'" variant="plain" @click="preview=v.version_id">预览 V{{ v.number }}</AppButton>
      <template v-if="!review && ['candidate','rejected','pending'].includes(v.stage)">
        <AppButton v-if="v.status==='ready' && v.stage!=='pending'" variant="plain" @click="ask(v.version_id,item.publication_status==='published'?'submit':'activate')">{{ item.publication_status==='published'?'提交新版审核':'启用新版' }}</AppButton>
        <AppButton variant="plain" @click="ask(v.version_id,'cancel')">取消候选版</AppButton>
      </template>
      <template v-if="review && v.stage==='pending'"><AppButton @click="ask(v.version_id,'publish')">发布新版</AppButton><AppButton variant="plain" @click="ask(v.version_id,'reject')">退回新版</AppButton></template>
    </div></li></ul>
  <Player v-if="previewItem?.playback_resource_id" :key="previewItem.playback_resource_id" :video="{title:item.title,playback_resource_id:previewItem.playback_resource_id}" :review="review" @close="preview=''"/>
  <p v-if="feedback && !action" role="status">{{ feedback }}</p>
  <ConfirmDialog :open="!!action" :title="labels[action] || '版本操作'" :description="'对《'+item.title+'》的选定版本执行此操作。'" :busy="busy" :disabled="['submit','reject'].includes(action) && !note.trim()" @update:open="action=$event?action:''" @confirm="apply">
    <label>授权来源或处理说明<textarea v-model="note" maxlength="500"/></label><p v-if="feedback" role="status">{{ feedback }}</p>
  </ConfirmDialog>
</section></template>
