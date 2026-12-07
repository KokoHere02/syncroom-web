<script setup lang="ts">
import { ref } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { rows,object,num,useData,bytes,date } from './api'
const start=ref(''),end=ref(''),range=ref(''),validation=ref('')
const {data,error,loading,refresh}=useData(()=>'/admin/statistics'+range.value,v=>{
 const r=object(v);return {current:object(r.current),queue:object(r.queue),days:rows(r.days),from:num(r,'from_ms'),to:num(r,'to_ms'),at:num(r,'generated_at_ms')}
})
const metrics:Record<string,string>={users_count:'有效账号',rooms_count:'进行中房间',videos_count:'持久作品',used_bytes:'专属视频已用',reserved_bytes:'上传预留'}
const queues:Record<string,string>={published_count:'已发布作品',ready_versions:'就绪版本',pending_reports:'未结举报',pending_cleanup:'待清理任务',shared_bytes:'共享预置文件'}
const flows:Record<string,string>={registered:'注册',rooms_created:'建房',rooms_ended:'结束房间',rooms_active:'活跃房间',versions:'新增版本',failed:'失败任务',reported:'收到举报',closed:'结案'}
function apply(){validation.value='';if(!start.value&&!end.value){range.value='';refresh();return}
 const from=Date.parse(start.value+'T00:00:00+08:00'),to=Date.parse(end.value+'T00:00:00+08:00')+86400000
 if(!Number.isFinite(from+to)||to<=from||to-from>31*86400000){validation.value='请选择 1 至 31 天的完整日期范围';return};range.value='?from_ms='+from+'&to_ms='+to}
</script>
<template><section class="ops-panel"><h2>平台统计</h2><form class="ops-row" @submit.prevent="apply"><label>起始日期<input type="date" v-model="start"/></label><label>结束日期<input type="date" v-model="end"/></label><AppButton type="submit" variant="plain">查询</AppButton></form><p role="status">{{ validation }}</p>
<p v-if="loading">正在汇总…</p><p v-else-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="refresh">重试</AppButton></p>
<template v-if="data"><h3>截至 {{ date(data.at) }} 的存量</h3><dl class="ops-metrics"><div v-for="(label,key) in metrics" :key="key"><dt>{{ label }}</dt><dd>{{ key.endsWith('bytes')?bytes(num(data.current,key)):num(data.current,key) }}</dd></div><div v-for="(label,key) in queues" :key="key"><dt>{{ label }}</dt><dd>{{ key.endsWith('bytes')?bytes(num(data.queue,key)):num(data.queue,key) }}</dd></div></dl>
<h3>分日变化</h3><p class="muted">{{ date(data.from) }} 至 {{ date(data.to-1) }} · 上海时间。存储包含专属历史版本，共享预置文件单独计量，P2P 文件不占平台存储。</p>
<div class="ops-scroll" tabindex="0" aria-label="按日统计"><table><thead><tr><th>日期</th><th v-for="(label,k) in flows" :key="k">{{ label }}</th><th>已用快照</th></tr></thead><tbody><tr v-for="d in data.days" :key="num(d,'day_start_ms')"><th>{{ date(num(d,'day_start_ms')).split(' ')[0] }}</th><td v-for="(_,k) in flows" :key="k">{{ num(d,k) }}</td><td>{{ d.snapshot ? bytes(num(object(d.snapshot),'used_bytes')) : '暂无快照' }}</td></tr></tbody></table></div></template></section></template>
