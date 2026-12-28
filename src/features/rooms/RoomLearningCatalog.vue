<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import {
  fetchLearningCollection,
  type LearningCatalogItem,
} from '../learning/api'
import { learningEpisodeOptionLabel } from '../learning/display'
import { message } from '../media/api'
import type { Ack, Snapshot } from './api'

const bvidPattern = /^BV[0-9A-Za-z]{10}$/

const props = defineProps<{
  room: Snapshot
  live: boolean
  owner: boolean
  send: (kind: string, data: object) => Promise<Ack>
}>()

const selection = computed(() => (
  props.room.playback_selection?.provider === 'learning'
    ? props.room.playback_selection
    : undefined
))
const collectionId = computed(() => selection.value?.collection_id ?? '')
const isCollection = computed(() => bvidPattern.test(collectionId.value))
const collection = ref<LearningCatalogItem | null>(null)
const isLoading = ref(false)
const error = ref('')
const retryCount = ref(0)
const targetKey = ref('')
const busy = ref(false)
const notice = ref('')
const sendError = ref('')

const currentKey = computed(() => selection.value?.item_key ?? '')
const currentEpisode = computed(() => (
  collection.value?.episodes.find(episode => episode.itemKey === currentKey.value)
))
const currentLabel = computed(() => {
  if (currentEpisode.value) return learningEpisodeOptionLabel(currentEpisode.value)
  return selection.value?.item_title || currentKey.value || '当前分集'
})
const options = computed(() => (collection.value?.episodes ?? []).map(episode => ({
  value: episode.itemKey,
  label: learningEpisodeOptionLabel(episode),
})))
const changed = computed(() => (
  Boolean(targetKey.value) && targetKey.value !== currentKey.value
))

watch([collectionId, retryCount], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  collection.value = null
  error.value = ''
  notice.value = ''
  sendError.value = ''
  targetKey.value = ''
  if (!isCollection.value) {
    isLoading.value = false
    return
  }
  const requestedId = collectionId.value
  isLoading.value = true
  try {
    const result = await fetchLearningCollection(requestedId, controller.signal)
    if (!controller.signal.aborted && requestedId === collectionId.value) {
      collection.value = result
    }
  } catch (cause) {
    if (!controller.signal.aborted && requestedId === collectionId.value) {
      error.value = message(cause)
    }
  } finally {
    if (!controller.signal.aborted && requestedId === collectionId.value) {
      isLoading.value = false
    }
  }
}, { immediate: true })

watch(currentKey, () => {
  targetKey.value = ''
  sendError.value = ''
})

function onSelect(value: string) {
  if (!props.owner || busy.value || !props.live) return
  notice.value = ''
  sendError.value = ''
  targetKey.value = value === currentKey.value ? '' : value
}

async function applySwitch() {
  const nextKey = targetKey.value
  const active = selection.value
  if (
    !props.owner
    || !props.live
    || busy.value
    || isLoading.value
    || !active
    || !nextKey
    || nextKey === active.item_key
  ) return
  const epoch = props.room.media_epoch
  if (!epoch) {
    sendError.value = '请等待房间同步后重试'
    return
  }
  const nextEpisode = collection.value?.episodes.find(episode => episode.itemKey === nextKey)
  if (!nextEpisode) return
  busy.value = true
  notice.value = ''
  sendError.value = ''
  try {
    await props.send('room.media.select', {
      media_epoch: epoch,
      catalog_selection: {
        provider: 'learning',
        collection_id: active.collection_id,
        item_key: nextKey,
        line_key: active.line_key,
      },
    })
    notice.value = '已切换到 ' + learningEpisodeOptionLabel(nextEpisode) + '，房间共同进度已从头开始'
    targetKey.value = ''
  } catch (cause) {
    sendError.value = message(cause)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="room-learning-catalog" aria-labelledby="room-learning-title">
    <header class="catalog-head">
      <div>
        <p class="eyebrow">学习合集</p>
        <h2 id="room-learning-title">
          {{ collection?.title || selection?.collection_title || '当前课程' }}
        </h2>
      </div>
      <small v-if="isCollection">仅房主可切换 · 所有成员同步</small>
    </header>

    <p v-if="!isCollection" class="catalog-note">
      当前分集：{{ selection?.item_title || currentLabel }}。该课程来自单集学习资源，暂不支持在房间内切换分集。
    </p>

    <template v-else>
      <p v-if="isLoading" class="catalog-state" role="status">正在读取合集分集…</p>

      <div v-else-if="error" class="catalog-error-box" role="alert">
        <span>{{ error }}</span>
        <AppButton variant="plain" @click="retryCount++">重新加载</AppButton>
      </div>

      <template v-else-if="collection">
        <div v-if="owner && options.length > 1" class="catalog-controls">
          <div class="catalog-field">
            <span class="field-label">分集</span>
            <AppSelect
              :value="targetKey || currentKey"
              :options="options"
              label="选择学习分集"
              :disabled="!live || busy"
              compact
              @select="onSelect"
            />
          </div>
          <AppButton
            variant="primary"
            class="switch-button"
            :busy="busy"
            :disabled="!live || busy || !changed"
            @click="applySwitch"
          >
            切换
          </AppButton>
        </div>

        <p v-else class="current-episode" role="status">
          当前分集：<strong>{{ currentLabel }}</strong>
          <span v-if="!owner" class="owner-note"> · 由房主切换分集</span>
        </p>

        <div v-if="owner" class="catalog-foot">
          <p v-if="!live" class="is-warn">房间连接已断开，请等待重新连接。</p>
          <p v-else-if="sendError" class="is-error" role="alert">{{ sendError }}</p>
          <p v-else-if="notice" class="is-ok" role="status">{{ notice }}</p>
          <p v-else-if="options.length <= 1" class="catalog-hint">该合集目前只有 1 个已审核分集。</p>
          <p v-else class="catalog-hint">切换分集后，房间共同进度会从头同步；所有成员将自动跟随。</p>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.room-learning-catalog {
  min-width: 0;
  margin-top: 12px;
  padding: 14px 2px 4px;
  border-top: 1px solid var(--divider);
}

.catalog-head {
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

.catalog-head h2 {
  margin: 3px 0 0;
  color: var(--text);
  font-size: clamp(16px, 1.4vw, 19px);
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.catalog-head small {
  flex: none;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.6;
}

.catalog-note,
.catalog-state,
.current-episode,
.catalog-hint,
.catalog-error-box {
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.current-episode strong {
  color: var(--text);
  font-weight: 650;
}

.owner-note {
  color: var(--text-muted);
}

.catalog-controls {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 10px;
}

.catalog-field {
  display: grid;
  gap: 5px;
  min-width: 0;
}

.field-label {
  color: var(--text-muted);
  font-size: 11.5px;
  font-weight: 650;
}

.switch-button {
  min-height: 34px;
  padding: 5px 14px;
  border-radius: 8px;
  font-size: 12.5px;
  font-weight: 650;
}

.catalog-foot {
  display: grid;
  gap: 3px;
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px solid var(--divider);
}

.catalog-foot .is-ok {
  color: var(--green);
}

.catalog-foot .is-error {
  color: var(--danger);
}

.catalog-foot .is-warn {
  color: var(--warn);
}

.catalog-error-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 9px 11px;
  border: 1px solid color-mix(in srgb, var(--danger) 34%, var(--divider));
  border-radius: 10px;
  background: var(--danger-bg);
  color: var(--danger);
}

.catalog-error-box :deep(.app-button) {
  min-height: 30px;
  padding: 3px 9px;
  font-size: 12px;
}

@media (max-width: 700px) {
  .catalog-head {
    flex-wrap: wrap;
    gap: 4px;
  }

  .catalog-head small {
    flex-basis: 100%;
  }
}

@media (max-width: 420px) {
  .catalog-controls {
    align-items: stretch;
    flex-direction: column;
  }

  .catalog-field :deep(.select-control) {
    width: 100%;
  }

  .switch-button {
    width: 100%;
  }
}

@media (pointer: coarse) {
  .switch-button {
    min-height: 44px;
  }
}
</style>
