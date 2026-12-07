<script setup lang="ts">
import { ref,watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { useAccountStore } from '../auth/account'
import { useData,rows,object,str,num,date,options,spaceRequest,useMutation } from './api'
const props=defineProps<{ staff?:boolean }>()
const account=useAccountStore(),status=ref('all'),kind=ref('all'),cursors=ref(['']),fromDate=ref(''),toDate=ref('')
watch([status,kind,fromDate,toDate],()=>{cursors.value=['']},{flush:'sync'})
const states:Record<string,string>={open:'待领取',processing:'处理中',ending:'结束房间待回执',closed:'已处理',dismissed:'已驳回'}
const reasons:Record<string,string>={rights:'版权或授权',unsafe:'有害内容',abuse:'骚扰或不当行为',other:'其他'}
const actions:Record<string,string>={claim:'领取',resolve:'结案',dismiss:'驳回',block:'禁播该版本',takedown:'下架作品',end:'强制结束房间',transfer:'转交',duplicate:'关联重复举报'}
const {data,error,loading,refresh}=useData(()=>(props.staff?'/admin':'/me')+'/reports?status='+(status.value==='all'?'':status.value)+'&kind='+(kind.value==='all'?'':kind.value)+'&cursor='+(cursors.value.at(-1)||'')+(fromDate.value?'&from_ms='+Date.parse(fromDate.value+'T00:00:00+08:00'):'')+(toDate.value?'&to_ms='+(Date.parse(toDate.value+'T00:00:00+08:00')+86400000):''),v=>rows(v).map(x=>({
 id:str(x,'id'),kind:str(x,'kind'),title:str(x,'title'),reason:str(x,'reason'),state:str(x,'status'),outcome:str(x,'outcome'),at:num(x,'created_at_ms'),rev:num(x,'revision'),
 position:props.staff?num(x,'position_ms'):0,seq:props.staff?num(x,'event_seq'):0,
 assignee:props.staff?str(x,'assignee'):'',detail:props.staff?str(x,'detail'):'',version:props.staff?str(x,'version_id'):'',
})))
const target=ref(''),revision=ref(0),action=ref(''),outcome=ref(''),note=ref(''),transfer=ref('')
const detailId=ref('')
const {data:history,error:historyError}=useData(()=>detailId.value?(props.staff?'/admin':'/me')+'/reports/'+detailId.value:'',v=>rows(object(v).history).map(x=>({id:num(x,'id'),action:str(x,'action').split('.')[1]||'',at:num(x,'at_ms'),note:typeof x.note==='string'?x.note:''})))
const {busy,feedback,run}=useMutation()
function choose(id:string,rev:number,what:string){target.value=id;revision.value=rev;action.value=what;note.value='';outcome.value='';transfer.value='';feedback.value=''}
function nextPage(){const last=data.value?.at(-1);if(last)cursors.value.push(last.at+'.'+last.id)}
function submit(){void run(async()=>{
 await spaceRequest('/admin/reports/'+target.value+'/actions','POST',{revision:revision.value,action:action.value,note:note.value,outcome:outcome.value,target:transfer.value})
 action.value='';detailId.value='';refresh()
},'工单已更新')}
</script>
<template><section class="ops-panel">
  <div class="ops-row"><AppSelect label="工单状态" :options="options({all:'全部状态',...states})" :value="status" @select="status=$event"/><AppSelect label="举报对象" :options="options({all:'全部对象',asset:'视频',room:'房间'})" :value="kind" @select="kind=$event"/><label v-if="staff">起始日期<input type="date" v-model="fromDate"/></label><label v-if="staff">结束日期<input type="date" v-model="toDate"/></label><AppButton variant="plain" @click="refresh">刷新</AppButton></div>
  <p v-if="loading" role="status">正在读取工单…</p><p v-else-if="error" role="alert">{{ error }}</p><p v-else-if="!data?.length">此页暂无举报。</p>
  <ul class="ops-list"><li v-for="r in data" :key="r.id"><strong>{{ r.title }} · {{ states[r.state] }}</strong><p class="muted">{{ date(r.at) }} · {{ reasons[r.reason] }} · 受理编号 {{ r.id }}</p>
    <AppButton variant="plain" @click="detailId=detailId===r.id?'':r.id">处理记录</AppButton><template v-if="detailId===r.id"><p v-if="historyError" role="alert">{{ historyError }}</p><ol v-else><li>{{ date(r.at) }} · 已提交</li><li v-for="h in history" :key="h.id">{{ date(h.at) }} · {{ actions[h.action] || '房间已结束' }} {{ h.note }}</li></ol></template><p v-if="staff">{{ r.detail }} <span v-if="r.position"> · {{ r.position/1000 }} 秒</span><span v-if="r.seq"> · 房间事件 {{ r.seq }}</span></p><p v-if="r.version" class="muted">举报版本 {{ r.version }}</p><p v-if="r.outcome">处理结果 · {{ r.outcome }}</p>
    <AppButton v-if="staff && r.state==='open'" variant="plain" @click="choose(r.id,r.rev,'claim')">领取</AppButton>
    <div v-if="staff && r.assignee===account.user?.id && ['processing','ending'].includes(r.state)" class="ops-row"><template v-for="(label,key) in actions" :key="key">
    <AppButton v-if="key!=='claim' && (r.state!=='ending'||key==='end') && (!['block','takedown'].includes(key)||r.kind==='asset') && (key!=='end'||r.kind==='room'&&account.user?.role==='admin')" variant="plain" @click="choose(r.id,r.rev,key)">{{ label }}</AppButton></template></div>
  </li></ul>
  <div class="ops-row"><AppButton v-if="cursors.length>1" variant="plain" @click="cursors.pop()">上一页</AppButton><AppButton v-if="data?.length===50" variant="plain" @click="nextPage">下一页</AppButton></div>
  <p v-if="feedback && !action" role="status">{{ feedback }}</p>
  <ConfirmDialog :open="!!action" :title="actions[action] || '处理举报'" :description="'受理编号 '+target" :busy="busy" :disabled="action==='transfer' ? !transfer.trim() : action!=='claim' && (!outcome.trim() || ['block','takedown','end'].includes(action) && !note.trim())" @update:open="action=$event?action:''" @confirm="submit">
    <div class="ops-panel"><label v-if="action==='transfer' || action==='duplicate'">{{ action==='duplicate'?'主工单编号':'接收人员账号 ID' }}<input v-model="transfer"/></label>
    <label v-if="!['claim','transfer'].includes(action)">给举报人的处理结果<textarea v-model="outcome" maxlength="500"/></label><label v-if="action!=='claim'">内部处理说明<textarea v-model="note" maxlength="500"/></label><p role="status">{{ feedback }}</p></div>
  </ConfirmDialog>
</section></template>
