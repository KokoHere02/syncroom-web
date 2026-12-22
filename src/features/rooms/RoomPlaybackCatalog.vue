<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import CatalogSelectionPicker from '../media/CatalogSelectionPicker.vue'
import { message } from '../media/api'
import {
  sameCatalogSelection,
  selectionFromPlayback,
  type CatalogSelection,
} from '../media/catalog'
import type { Ack, Snapshot } from './api'

const props = defineProps<{
  room: Snapshot
  live: boolean
  send: (kind: string, data: object) => Promise<Ack>
}>()

const fallbackSelection: CatalogSelection = {
  provider: 'cms',
  collection_id: '',
  item_key: '',
  line_key: '',
}
const catalog = computed(() => {
  const selection = props.room.playback_selection
  return selection?.provider === 'cms' ? selection : undefined
})
const current = computed<CatalogSelection | undefined>(() => (
  catalog.value ? selectionFromPlayback(catalog.value) : undefined
))
const pickerInitial = computed<CatalogSelection>(() => current.value ?? fallbackSelection)
const collectionId = computed(() => catalog.value?.collection_id ?? '')
const target = ref<CatalogSelection>()
const loading = ref(false)
const busy = ref(false)
const notice = ref('')
const error = ref('')

const changed = computed(() => !!target.value && !!current.value
  && !sameCatalogSelection(target.value, current.value))

watch(collectionId, () => {
  target.value = undefined
  notice.value = ''
  error.value = ''
})

function onSelect(selection?: CatalogSelection) {
  if (!selection) {
    if (target.value) {
      target.value = undefined
      error.value = ''
      notice.value = ''
    }
    return
  }
  if (sameCatalogSelection(selection, target.value)) return
  target.value = selection
  error.value = ''
  notice.value = ''
}

async function apply() {
  const next = target.value
  const active = current.value
  if (!props.live || busy.value || loading.value || !next || !active || sameCatalogSelection(next, active)) return
  const epoch = props.room.media_epoch
  if (!epoch) {
    error.value = '请等待房间同步后重试'
    return
  }
  const sameItem = next.item_key === active.item_key
  busy.value = true
  notice.value = ''
  error.value = ''
  try {
    await props.send('room.media.select', { media_epoch: epoch, catalog_selection: next })
    notice.value = sameItem
      ? '已切换线路，播放进度已保留'
      : '已切换剧集，房间共同进度已从头开始'
  } catch (cause) {
    if (props.room.media_epoch === epoch) error.value = message(cause)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section v-if="catalog" class="room-catalog" aria-labelledby="room-catalog-title">
    <header class="room-catalog-head">
      <div>
        <p class="eyebrow">房间选集</p>
        <h2 id="room-catalog-title">选择数据源、线路与剧集</h2>
      </div>
      <small>仅房主可切换 · 所有成员同步</small>
    </header>

    <CatalogSelectionPicker
      :key="catalog.collection_id"
      :work-id="catalog.collection_id"
      :initial="pickerInitial"
      :disabled="busy || !live"
      @select="onSelect"
      @busy="loading = $event"
    />

    <footer class="room-catalog-footer">
      <div class="catalog-copy">
        <p>同集换线保留共同进度；换集后从头同步。</p>
        <p v-if="!live" class="is-warn">房间连接已断开，请等待重新连接。</p>
        <p v-else-if="notice" class="is-ok" role="status">{{ notice }}</p>
        <p v-else-if="error" class="is-error" role="alert">{{ error }}</p>
      </div>
      <AppButton
        variant="primary"
        :busy="busy"
        :disabled="!live || loading || !changed"
        @click="apply"
      >
        切换
      </AppButton>
    </footer>
  </section>
</template>

<style scoped>
.room-catalog {
  min-width: 0;
  margin-top: 12px;
  padding: 14px 2px 4px;
  border-top: 1px solid var(--divider);
}
.room-catalog-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 10px;
}
.eyebrow {
  margin: 0;
  color: var(--link);
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: .04em;
}
.room-catalog-head h2 {
  margin: 3px 0 0;
  color: var(--text);
  font-size: clamp(16px, 1.4vw, 19px);
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.room-catalog-head small {
  flex: none;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.6;
}
.room-catalog-footer {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-top: 12px;
  padding-top: 11px;
  border-top: 1px solid var(--divider);
}
.catalog-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
}
.catalog-copy p {
  margin: 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.catalog-copy .is-ok {
  color: var(--green);
}
.catalog-copy .is-error {
  color: var(--danger);
}
.catalog-copy .is-warn {
  color: var(--warn);
}
@media (max-width: 700px) {
  .room-catalog-head {
    flex-wrap: wrap;
    gap: 4px;
  }
  .room-catalog-head small {
    flex-basis: 100%;
  }
}
@media (max-width: 420px) {
  .room-catalog-footer {
    align-items: stretch;
    flex-direction: column;
  }
  .room-catalog-footer :deep(.app-button) {
    width: 100%;
  }
}
@media (pointer: coarse) {
  .room-catalog-footer :deep(.app-button) {
    min-height: 44px;
  }
}
</style>
