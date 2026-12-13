<script setup lang="ts">
import { ref } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { options, object, str, spaceRequest, useMutation } from './api'
const props = defineProps<{ kind: 'asset' | 'room'; id: string; version?: string; compact?:boolean }>()
const anchor=ref<number|string>('')
const open = ref(false), reason = ref('rights'), detail = ref(''), receipt = ref('')
const reasons = options({ rights:'版权或授权问题',abuse:'骚扰或不当行为',unsafe:'有害内容',other:'其他问题' })
const { busy,feedback,run } = useMutation()
let operation = ''
function start() { operation = crypto.randomUUID(); feedback.value = ''; open.value = true }
function submit() {
  void run(async () => {
    const data = object(await spaceRequest('/reports','POST',{ kind:props.kind,target_id:props.id,version_id:props.version || '', reason:reason.value,detail:detail.value,operation_id:operation,...(props.kind==='asset'?{position_ms:Math.round(Number(anchor.value||0)*1000)}:{event_seq:Number(anchor.value||0)}) }))
    receipt.value = str(data,'id'); open.value = false; detail.value = ''
  },'举报已提交')
}
</script>
<template>
  <AppButton v-if="compact" variant="bare" class="report-trigger" @click="start">
    <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5 15V3.5M5 4h7.6l-1.5 2.8L12.6 10H5"/></svg>
    <span>举报房间</span>
  </AppButton>
  <AppButton v-else variant="plain" @click="start">举报{{ kind === 'room' ? '房间' : '视频' }}</AppButton>
  <RouterLink v-if="receipt" to="/me/reports">查看举报单 {{ receipt.slice(0,8) }}</RouterLink>
  <ConfirmDialog v-model:open="open" title="提交举报" description="说明你看到的问题，处理结果可在个人空间查看。" confirm-label="提交" :busy="busy" :disabled="!detail.trim()" @confirm="submit">
    <div class="ops-panel"><AppSelect :value="reason" :options="reasons" label="举报原因" @select="reason=$event"/>
    <label>{{ kind==='asset'?'视频位置（秒，可选）':'房间事件序号（可选）' }}<input type="number" min="0" :step="kind==='asset'?0.001:1" v-model.number="anchor"/></label><label>问题说明<textarea v-model="detail" maxlength="1000"/></label><p v-if="feedback" role="status">{{ feedback }}</p></div>
  </ConfirmDialog>
</template>
<style scoped>
.report-trigger { display:inline-flex; align-items:center; gap:5px; min-height:28px; padding:3px 8px; border:1px solid transparent; border-radius:8px; color:var(--text-muted); font-size:12px; }
.report-trigger svg { width:15px; height:15px; fill:none; stroke:currentColor; stroke-width:1.45; stroke-linecap:round; stroke-linejoin:round; }
.report-trigger:hover:enabled { border-color:var(--divider); background:var(--surface); color:var(--error); }
.ops-panel { display:grid; gap:13px; }
.ops-panel label { display:grid; gap:6px; color:var(--text); font-size:13px; }
.ops-panel input,.ops-panel textarea { width:100%; padding:10px 11px; border:1px solid var(--divider); border-radius:11px; outline:0; background:var(--input-bg); color:var(--text); font:inherit; }
.ops-panel input:focus,.ops-panel textarea:focus { border-color:var(--link); box-shadow:0 0 0 2px color-mix(in srgb,var(--link) 15%,transparent); }
.ops-panel textarea { min-height:110px; resize:vertical; }
@media(pointer:coarse){.report-trigger{min-height:44px;padding-inline:10px}}
</style>
