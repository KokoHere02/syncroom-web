<script setup lang="ts">
import { ref,computed,watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import { rows,str,num,object,useData,useMutation,options,spaceRequest } from './api'
const { data:terms,error:termError,refresh:refreshTerms }=useData(()=>'/admin/terms',v=>rows(v).map(x=>({id:num(x,'id'),kind:str(x,'kind'),name:str(x,'name'),active:!!num(x,'active'),sort_order:num(x,'sort_order'),revision:num(x,'revision')})))
const {data:assets,error:assetError,refresh:refreshAssets}=useData(()=>'/admin/catalog-assets',v=>rows(v).map(x=>({id:str(x,'id'),title:str(x,'title'),revision:num(x,'revision'),terms:str(x,'term_ids').split(',').filter(Boolean).map(Number)})))
const {data:collections,error:collectionError,refresh:refreshCollections}=useData(()=>'/admin/collections',v=>rows(v).map(x=>({id:str(x,'id'),title:str(x,'title')})))
const {busy,feedback,run}=useMutation()
const blank=()=>({id:0,kind:'category',name:'',active:true,sort_order:0,revision:0})
const replacement=ref('none')
const term=ref(blank()),asset=ref(''),binding=ref<number[]>([])
const selected=computed(()=>assets.value?.find(x=>x.id===asset.value))
watch(selected,s=>{binding.value=s?.terms.slice()||[]})
const assetOptions=computed(()=>assets.value?.map(x=>({value:x.id,label:x.title}))||[])
const collectionId=ref(''),title=ref(''),description=ref(''),items=ref<string[]>([]),toAdd=ref(''),ready=ref(false)
const {data:draft,error:draftError,refresh:refreshDraft}=useData(()=>collectionId.value?'/admin/collections/'+collectionId.value:'',v=>{
 const r=object(v);return {id:str(r,'id'),revision:num(r,'revision'),publicRevision:num(r,'public_revision'),title:str(r,'title'),description:str(r,'description'),items:rows(r.items).map(x=>str(x,'asset_id'))}
})
const {data:published}=useData(()=>draft.value?.publicRevision?'/collections/'+draft.value.id+'?r='+draft.value.publicRevision:'',v=>rows(object(v).items).map(x=>typeof x.title==='string'?x.title:'暂不可用'))
watch([collectionId,draft],()=>{title.value=draft.value?.title||'';description.value=draft.value?.description||'';items.value=draft.value?.items.slice()||[];ready.value=false})
const dirty=computed(()=>title.value!==draft.value?.title||description.value!==draft.value?.description||items.value.join()!==draft.value?.items.join())
function saveTerm(){void run(async()=>{await spaceRequest('/admin/terms','POST',{...term.value,replacement_id:term.value.active || replacement.value==='none'?0:Number(replacement.value)});replacement.value='none';term.value=blank();refreshTerms();refreshAssets()})}
function bind(){void run(async()=>{if(!selected.value)return;await spaceRequest('/admin/catalog-assets/'+selected.value.id+'/terms','PUT',{revision:selected.value.revision,terms:binding.value});refreshAssets()})}
function save(publish=false){void run(async()=>{
 const body=publish?{revision:draft.value?.revision}:{id:collectionId.value,title:title.value,description:description.value,revision:draft.value?.revision||0,items:items.value}
 const r=object(await spaceRequest('/admin/collections'+(publish?'/'+collectionId.value+'/publish':''),'POST',body))
 collectionId.value=str(r,'id');refreshCollections();refreshDraft();ready.value=false
},publish?'合集已发布':'草稿已保存')}
function move(i:number,d:number){const copy=items.value.slice();const entry=copy.splice(i,1)[0];if(entry){copy.splice(i+d,0,entry);items.value=copy}}
function name(id:string){return assets.value?.find(x=>x.id===id)?.title||'已不可用的条目'}
</script>
<template>
  <p v-if="termError||assetError||collectionError||draftError" role="alert">{{ termError||assetError||collectionError||draftError }} <AppButton variant="plain" @click="refreshTerms();refreshAssets();refreshCollections();refreshDraft()">重试</AppButton></p>
  <section class="ops-panel"><h2>分类与标签</h2><div class="ops-row"><AppButton v-for="t in terms" :key="t.id" variant="plain" @click="term={...t};replacement='none'">{{ t.kind==='category'?'分类':'标签' }} · {{ t.name }}{{ t.active?'':'（停用）' }}</AppButton></div>
    <form @submit.prevent="saveTerm"><div class="ops-row"><AppSelect label="词条类型" :value="term.kind" :disabled="!!term.id" :options="options({category:'分类',tag:'标签'})" @select="term.kind=$event"/>
    <label>名称<input v-model="term.name" required maxlength="64"/></label><label>排序<input type="number" v-model.number="term.sort_order"/></label><label><span><input type="checkbox" v-model="term.active"/> 启用</span></label></div><div class="ops-row"><AppSelect v-if="term.id && !term.active" label="迁移已有引用" :value="replacement" :options="[{value:'none',label:'保留原绑定'},...(terms||[]).filter(x=>x.active && x.kind===term.kind && x.id!==term.id).map(x=>({value:String(x.id),label:x.name}))]" @select="replacement=$event"/><AppButton type="submit" :busy="busy">{{ term.id?'保存词条':'创建词条' }}</AppButton><AppButton v-if="term.id" variant="plain" @click="term=blank()">新建词条</AppButton></div></form>
  </section>
  <section class="ops-panel"><h2>作品归类</h2><AppSelect label="选择公开作品" :value="asset" :options="assetOptions" @select="asset=$event"/><template v-if="selected"><div class="ops-row"><label v-for="t in terms?.filter(x=>x.active)" :key="t.id"><span><input type="checkbox" v-model="binding" :value="t.id"/> {{ t.kind==='category'?'分类':'标签' }} · {{ t.name }}</span></label></div><AppButton :busy="busy" @click="bind">保存归类</AppButton></template></section>
  <section class="ops-panel"><h2>合集编排</h2><div class="ops-row"><AppSelect label="选择合集草稿" :value="collectionId" :options="collections?.map(x=>({value:x.id,label:x.title}))||[]" @select="collectionId=$event"/><AppButton variant="plain" @click="collectionId='';title='';description='';items=[]">新建合集</AppButton></div>
  <label>合集标题<input v-model="title" maxlength="120"/></label><label>简介<textarea v-model="description" maxlength="1000"/></label>
  <div class="ops-row"><AppSelect label="选择要添加的作品" :value="toAdd" :options="assetOptions.filter(x=>!items.includes(x.value))" @select="toAdd=$event"/><AppButton variant="plain" :disabled="!toAdd||items.includes(toAdd)" @click="items.push(toAdd);toAdd=''">加入集序</AppButton></div>
  <ol><li v-for="(id,i) in items" :key="id"><div class="ops-row">{{ name(id) }}<AppButton variant="plain" :disabled="i===0" @click="move(i,-1)">上移</AppButton><AppButton variant="plain" :disabled="i===items.length-1" @click="move(i,1)">下移</AppButton><AppButton variant="plain" @click="items.splice(i,1)">移除</AppButton></div></li></ol>
  <p v-if="published">当前公开集序 · {{ published.join(' → ') }}</p>
  <div class="ops-row"><AppButton :busy="busy" :disabled="!title.trim()||!!collectionId&&!draft" @click="save()">保存草稿</AppButton><AppButton variant="plain" :disabled="dirty||!draft||!items.length||busy" @click="ready=true">预览发布</AppButton><AppButton v-if="ready && !dirty" :busy="busy" @click="save(true)">确认发布这 {{ items.length }} 集</AppButton></div></section>
  <p role="status">{{ feedback }}</p>
</template>
