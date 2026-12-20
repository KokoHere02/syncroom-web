<script setup lang="ts">
import { computed,ref,watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { useData,rows,object,str,num,useMutation } from './api'
const props=defineProps<{ collection:string; asset?:string; resource:string; epoch:number; change:(resource:string,revision:number,epoch:number)=>Promise<void> }>()
const {data,error,refresh}=useData(()=>'/collections/'+encodeURIComponent(props.collection)+'?epoch='+props.epoch,v=>rows(object(v).items).filter(x=>x.playback_resource_id).map(x=>({asset:str(x,'asset_id'),resource:str(x,'playback_resource_id'),title:str(x,'title'),revision:num(x,'asset_revision')})))
const next=computed(()=>{const i=data.value?.findIndex(x=>props.asset ? x.asset===props.asset : x.resource===props.resource)??-1;return i<0?undefined:data.value?.[i+1]})
const show=ref(false),{busy,feedback,run}=useMutation()
watch(()=>props.epoch,()=>{show.value=false})
function confirm(){const n=next.value;if(!n)return;void run(async()=>{await props.change(n.resource,n.revision,props.epoch);show.value=false},'房间已换片')}
</script><template><div class="ops-row"><RouterLink :to="'/collections/'+collection">查看合集</RouterLink><AppButton v-if="next" variant="plain" @click="show=true">切换下一集 · {{ next.title }}</AppButton><span v-if="error">{{ error }} <AppButton variant="plain" @click="refresh">重试</AppButton></span><ConfirmDialog v-model:open="show" title="切换房间片源" :description="'所有成员将切换到《'+(next?.title||'')+'》。'" :busy="busy" @confirm="confirm"><p v-if="feedback">{{ feedback }}</p></ConfirmDialog></div></template>
