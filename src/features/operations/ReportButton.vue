<script setup lang="ts">
import { ref } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { options, object, str, spaceRequest, useMutation } from './api'
const props = defineProps<{ kind: 'asset' | 'room'; id: string; version?: string }>()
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
  <AppButton variant="plain" @click="start">举报{{ kind === 'room' ? '房间' : '视频' }}</AppButton>
  <RouterLink v-if="receipt" to="/me/reports">查看举报单 {{ receipt.slice(0,8) }}</RouterLink>
  <ConfirmDialog v-model:open="open" title="提交举报" description="说明你看到的问题，处理结果可在个人空间查看。" confirm-label="提交" :busy="busy" :disabled="!detail.trim()" @confirm="submit">
    <div class="ops-panel"><AppSelect :value="reason" :options="reasons" label="举报原因" @select="reason=$event"/>
    <label>{{ kind==='asset'?'视频位置（秒，可选）':'房间事件序号（可选）' }}<input type="number" min="0" :step="kind==='asset'?0.001:1" v-model.number="anchor"/></label><label>问题说明<textarea v-model="detail" maxlength="1000"/></label><p v-if="feedback" role="status">{{ feedback }}</p></div>
  </ConfirmDialog>
</template>
