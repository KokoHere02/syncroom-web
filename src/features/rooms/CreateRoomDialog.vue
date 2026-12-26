<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, useId, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, DialogTrigger } from 'reka-ui'
import AppButton from '../../components/ui/AppButton.vue'
import { useData, object, num } from '../operations/api'
import MediaPicker from './MediaPicker.vue'
import { useAccountStore } from '../auth/account'
import { message, type AvailablePlaybackResource, type PlaybackResource } from '../media/api'
import { isCatalogSelection, type CatalogRoomSeed, type CatalogSelection } from '../media/catalog'
import PeerFilePicker from './PeerFilePicker.vue'
import { type PeerSelection, stagePeerFile } from './peerFile'
import { roomWriter } from './api'
import './rooms.css'
const props = withDefaults(defineProps<{
  preselected?: PlaybackResource
  catalog?: CatalogRoomSeed
  variant?: 'primary' | 'plain'
  showTrigger?: boolean
}>(), { variant: 'primary', showTrigger: true })
const account = useAccountStore()
const route = useRoute()
const router = useRouter()
const selected = ref<AvailablePlaybackResource>()
const catalogSelection = ref<CatalogSelection>()
const sourceId = useId()
const mode = ref<'catalog' | 'library' | 'peer'>(props.catalog ? 'catalog' : 'library')
const picked = shallowRef<PeerSelection>()
const name = ref('')
const nameInput = ref<HTMLInputElement>()
const dialogBounds = ref<HTMLElement>()
const open = ref(false)
const capacity = ref(10)
const {data:maximum,error:limitError,refresh:refreshLimit}=useData(()=>open.value?'/me/room-limits':'',v=>num(object(v),'room_capacity'))
watch(maximum,limit=>{ if(limit && capacity.value>limit)capacity.value=limit })
const busy = ref(false)
const error = ref('')
let secondaryTrigger: HTMLElement | undefined
const ctrl = new AbortController()
onUnmounted(() => ctrl.abort())
const post = roomWriter(120000)
const hasSource = computed(() => mode.value === 'catalog'
  ? !!catalogSelection.value
  : mode.value === 'library' ? !!selected.value : !!picked.value)
const suggestedName = computed(() => {
  if (mode.value === 'catalog') return (props.catalog?.workTitle ?? '').slice(0, 100)
  const title = mode.value === 'library'
    ? selected.value?.title
    : picked.value?.metadata.title.replace(/\.mp4$/i, '')
  return title ? title.slice(0, 100) : ''
})
watch(mode, () => {
  picked.value = undefined
  error.value = ''
  if (mode.value === 'catalog' && !catalogSelection.value) catalogSelection.value = props.catalog?.selection
})
watch(suggestedName, (value, previous) => {
  if (!name.value || name.value === previous) name.value = value
})
watch(() => route.query.create, value => {
  if (value === '1' && account.user) change(true)
}, { immediate: true })

function show(event: MouseEvent) {
  secondaryTrigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined
  change(true)
}
function openDialog() {
  secondaryTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
  change(true)
}
defineExpose({ show, open: openDialog })

function focusName(event: Event) {
  if (!hasSource.value || !nameInput.value) return
  event.preventDefault()
  nameInput.value.focus()
  nameInput.value.select()
}

function restoreFocus(event: Event) {
  if (!secondaryTrigger) return
  event.preventDefault()
  secondaryTrigger.focus()
  secondaryTrigger = undefined
}

function change(value: boolean) {
  if (busy.value || open.value === value) return
  if (value && !account.user) {
    const target = router.resolve({ path: route.path, query: { ...route.query, create: '1' } }).fullPath
    void router.push({ name: 'login', query: { redirect: target } })
    return
  }
  picked.value = undefined
  if (value) {
    capacity.value = 10
    mode.value = props.catalog ? 'catalog' : 'library'
    selected.value = props.preselected
    catalogSelection.value = props.catalog?.selection
    name.value = suggestedName.value
    error.value = ''
  }
  open.value = value
  if (!value && route.query.create) void router.replace({ path: route.path, query: { ...route.query, create: undefined } })
}
async function create() {
  if (busy.value || !hasSource.value || !name.value.trim()) return
  busy.value = true
  error.value = ''
  try {
    let source: object
    if (mode.value === 'peer') source = { peer_source: picked.value?.metadata }
    else if (mode.value === 'catalog') {
      if (!props.catalog || !isCatalogSelection(catalogSelection.value)) {
        throw new Error('请选择可播放的数据源、线路和剧集')
      }
      if (catalogSelection.value.provider !== 'cms' || catalogSelection.value.collection_id !== props.catalog.workId) {
        throw new Error('所选剧集不属于当前作品')
      }
      source = { catalog_selection: catalogSelection.value }
    } else {
      if (!selected.value) throw new Error('请选择片源')
      source = { playback_resource_id: selected.value.id, asset_revision: selected.value.asset_revision ?? 0 }
    }
    const ack = await post('/rooms',{name:name.value.trim(),description:'',capacity:capacity.value,join_policy:'invite_only',...source},ctrl.signal)
    if (mode.value === 'peer' && picked.value) stagePeerFile(ack.room_id, picked.value.file)
    if (!ctrl.signal.aborted) await router.push({path:'/rooms/'+ack.room_id,query:typeof route.query.collection==='string' && selected.value?.id===props.preselected?.id ? {collection:route.query.collection}:{} })
  } catch(e) { if (!ctrl.signal.aborted) error.value = message(e) }
  finally { busy.value = false }
}
</script>
<template>
  <DialogRoot :open="open" @update:open="change">
    <DialogTrigger v-if="showTrigger" as-child><AppButton :variant="variant"><slot>建房共看</slot></AppButton></DialogTrigger>
    <DialogPortal>
      <DialogOverlay class="room-overlay create-overlay" />
      <DialogContent as-child @open-auto-focus="focusName" @close-auto-focus="restoreFocus">
        <div ref="dialogBounds" class="room-dialog create-dialog">
          <header class="dialog-heading">
            <div>
              <DialogTitle>建房共看</DialogTitle>
              <DialogDescription>选择片源模式并命名房间，邀请成员同步观看与画面批注。</DialogDescription>
            </div>
            <DialogClose as-child>
              <AppButton class="close-dialog" variant="plain" aria-label="关闭建房窗口" :disabled="busy">×</AppButton>
            </DialogClose>
          </header>
          <form @submit.prevent="create">
            <fieldset class="form-content" :disabled="busy">
              <fieldset class="source-options">
                <legend>片源接入方式</legend>
                <label class="source-option">
                  <input
                    v-model="mode"
                    type="radio"
                    name="source"
                    :value="catalog ? 'catalog' : 'library'"
                    :aria-labelledby="sourceId + '-primary'"
                  />
                  <span :id="sourceId + '-primary'">{{ catalog ? '从作品目录选片' : '从片库选片' }}</span>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></svg>
                  <small>{{ catalog ? '使用当前作品匹配的片源，可在房间内切换。' : '选择当前可播放的片源。' }}</small>
                </label>
                <label class="source-option">
                  <input v-model="mode" type="radio" name="source" value="peer" :aria-labelledby="sourceId + '-peer'" />
                  <span :id="sourceId + '-peer'">本地视频 · P2P 直连</span>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m13 2-9 12h7l-1 8 10-12h-7z"/></svg>
                  <small>无需上传服务器，从本机直接传输。</small>
                </label>
              </fieldset>
              <MediaPicker v-if="mode === 'library'" v-model="selected" show-details :disabled="busy" :menu-boundary="dialogBounds" />
              <PeerFilePicker v-else-if="mode === 'peer'" v-model="picked" :disabled="busy" />
              <label class="room-name">
                房间名称
                <input ref="nameInput" v-model="name" required maxlength="100" autocomplete="off" placeholder="输入房间名称" />
              </label>
              <label class="room-name">房间人数上限<input v-model.number="capacity" type="number" min="1" :max="maximum || undefined" required/></label>
              <p v-if="limitError" role="alert">{{ limitError }} <AppButton variant="plain" @click="refreshLimit">重试读取上限</AppButton></p>
              <div class="permissions">
                <div>
                  <strong>成员播放与批注权限</strong>
                  <p>建房后，房主可分别授权成员控制播放或添加批注。</p>
                </div>
                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>
              </div>
              <p v-if="error" class="form-error" role="alert">{{ error }} <RouterLink to="/me/rooms">我的房间</RouterLink></p>
            </fieldset>
            <footer class="dialog-actions">
              <DialogClose as-child><AppButton variant="plain" :disabled="busy">取消</AppButton></DialogClose>
              <AppButton type="submit" :busy="busy" :disabled="!hasSource || !name.trim()">
                创建并进入房间
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6"/></svg>
              </AppButton>
            </footer>
          </form>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
<style scoped>
.create-overlay { backdrop-filter: blur(5px); }
.create-dialog {
  --dialog-inline: clamp(16px, 4vw, 24px);
  width: min(480px, calc(100% - 24px));
  max-height: calc(100dvh - 24px);
  padding: 0;
  border-radius: 22px;
  box-shadow: inset 0 1px 0 var(--button-highlight), 0 18px 52px var(--button-shadow);
}
.dialog-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 20px var(--dialog-inline) 15px;
  border-bottom: 1px solid var(--divider);
}
.dialog-heading h2 { margin: 0; font-size: 20px; line-height: 1.4; }
.dialog-heading p, .permissions p { margin: 2px 0 0; font-size: 13px; }
.close-dialog { flex: none; width: 32px; min-height: 32px; padding: 0; font-size: 20px; line-height: 1; }
.form-content, .source-options { min-inline-size: 0; margin: 0; padding: 0; border: 0; }
.form-content { display: grid; gap: 16px; padding: 18px var(--dialog-inline) 20px; }
.source-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.source-options legend, .room-name { color: var(--text-muted); font-size: 13px; }
.source-options legend { padding: 0 0 6px; }
.source-option {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-content: center;
  align-items: start;
  gap: 4px 8px;
  min-height: 81px;
  padding: 12px;
  border: 1px solid var(--divider);
  border-radius: 14px;
  background: color-mix(in srgb, var(--surface) 65%, var(--page-bg));
  font-size: 14px;
  font-weight: 650;
  line-height: 1.35;
  cursor: pointer;
}
.source-option input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.source-option:has(:checked) {
  background: var(--selection);
  border-color: var(--link);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--link) 20%, transparent);
}
.source-option:has(:focus-visible) { outline: 2px solid var(--link); outline-offset: 2px; }
.source-option:has(:disabled) { cursor: default; }
.source-option small { grid-column: 1 / -1; color: var(--text-muted); font-size: 12px; font-weight: 400; }
.create-dialog svg, .source-option svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.source-option svg { color: var(--link); }
.room-name { display: grid; gap: 6px; }
.room-name input, .form-content :deep(input[type="file"]) {
  width: 100%;
  min-width: 0;
  padding: 9px 13px;
  border: 1px solid var(--divider);
  border-radius: 13px;
  background: var(--input-bg);
  color: var(--text);
  font-size: 14px;
}
.room-name input:focus { border-color: var(--link); outline: 2px solid color-mix(in srgb, var(--link) 35%, transparent); outline-offset: 1px; }
.permissions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 13px;
  border: 1px solid var(--divider);
  border-radius: 13px;
  background: color-mix(in srgb, var(--surface) 65%, var(--page-bg));
  font-size: 14px;
}
.permissions svg { flex: none; color: var(--text-muted); }
.form-error { margin: 0; overflow-wrap: anywhere; }
.dialog-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
  padding: 14px var(--dialog-inline) 18px;
  border-top: 1px solid var(--divider);
}
.dialog-actions button { min-height: 42px; }
@media (max-width: 360px) {
  .source-options { grid-template-columns: minmax(0, 1fr); }
  .source-option { min-height: 64px; }
}
@media (pointer: coarse) {
  .close-dialog { width: 44px; min-height: 44px; }
  .dialog-actions button, .room-name input { min-height: 44px; }
}
</style>
