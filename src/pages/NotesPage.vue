<script setup lang="ts">
import { ref, watch } from 'vue'
import { draftContexts } from '../features/notes/drafts'
import AppButton from '../components/ui/AppButton.vue'
import { useAccountStore } from '../features/auth/account'
import NoteList from '../features/notes/NoteList.vue'
import NoteEditor from '../features/notes/NoteEditor.vue'
const editor=ref<InstanceType<typeof NoteEditor>>()
async function flushNote(id:string){return editor.value?.recordId===id?editor.value.flushEdit():true}
const account = useAccountStore()
const revision = ref(0)
const context = ref('personal')
const recovered = ref<{context:string;label:string}[]>([])
watch([() => account.user?.id,revision],async ([actor],_,cleanup) => {
  let current=true
  cleanup(() => { current=false })
  if(typeof actor!=='string')return
  const entries=await draftContexts(actor).catch(()=>[])
  if(current)recovered.value=entries.filter(d=>d.context!=='personal')
},{immediate:true})
</script>
<template><main class="space"><h1>我的笔记</h1>
  <NoteList v-if="account.user" :key="account.user.id" :actor="account.user.id" :flush-note="flushNote" :revision="revision"/>
  <details open><summary>写私人笔记</summary>
    <div v-if="recovered.length"><p>本机待保存的草稿</p>
      <AppButton v-for="d in recovered" :key="d.context" variant="plain" @click="context=d.context">继续编辑 · {{ d.label }}</AppButton>
    </div>
    <NoteEditor ref="editor" v-if="account.user" :key="account.user.id+context" :actor="account.user.id" :context="context" @saved="revision++" @deleted="revision++"/>
  </details>
</main></template>
<style scoped>.space { max-width:900px; margin:auto; padding:20px clamp(12px,4vw,48px); } details { margin:20px 0; } summary { cursor:pointer; }</style>
