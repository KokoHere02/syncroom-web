<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import CreateRoomDialog from '../features/rooms/CreateRoomDialog.vue'
import { useAccountStore } from '../features/auth/account'
import { message, publicationLabels } from '../features/media/api'
import { actionLabels, detail, duration, management, type CatalogItem, type Management } from '../features/media/library'
import PublicationPanel from '../features/media/PublicationPanel.vue'
const RoomPlayer = defineAsyncComponent(() => import('../features/media/RoomPlayer.vue'))
const route = useRoute()
const router = useRouter()
const account = useAccountStore()
const review = computed(() => route.query.review === '1' && !!account.user && account.user.role !== 'user')
const manage = computed(() => route.name === 'manage-video')
const item = ref<CatalogItem>()
const info = ref<Management>()
const error = ref('')
const notice = ref('')
const retry = ref(0)
const playing = ref(false)
watch([() => route.fullPath, () => account.user?.id, retry], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  error.value = ''; item.value = undefined; info.value = undefined; playing.value = false
  try {
    const id = String(route.params.id)
    const video = await detail(id, review.value, controller.signal)
    const data = manage.value || review.value ? await management(id, review.value, controller.signal) : undefined
    if (data && data.revision !== video.revision) throw new Error('投稿刚刚发生变化，请刷新详情')
    if (!controller.signal.aborted) { item.value = video; info.value = data }
  } catch (cause) { if (!controller.signal.aborted) error.value = message(cause) }
}, { immediate: true })
function changed(action: string) {
  if (action === 'delete') { void router.replace('/me/videos'); return }
  notice.value = actionLabels[action] + '成功'
  retry.value++
}
</script>
<template>
  <main>
    <RouterLink :to="review ? '/admin/media' : manage ? '/me/videos' : '/library?scope=all'">‹ {{ review ? '内容审核' : manage ? '我的视频' : '片库' }}</RouterLink>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="retry++">刷新详情</AppButton></p>
    <p v-else-if="!item" role="status">正在读取视频…</p>
    <template v-else>
      <div class="detail">
        <div class="poster"><img v-if="item.has_cover" :src="'/api/v1/media/' + item.id + '/cover' + (review ? '?review=1' : '')" alt="" /><span v-else aria-hidden="true">▶</span></div>
        <section><h1>{{ item.title }}</h1><p>提供者 · {{ item.provider }}</p><p>{{ item.publication_status === 'published' ? '公开' : '私有' }} · {{ duration(item.duration_ms) }}<template v-if="item.category"> · <RouterLink :to="{ name: review ? 'review' : 'library', query: { scope: review ? item.publication_status : 'all', category: item.category } }">{{ item.category }}</RouterLink></template><template v-if="info"> · {{ publicationLabels[item.publication_status] }}</template></p>
          <p v-if="item.tags" class="tags">{{ item.tags }}</p><p v-if="item.description" class="description">{{ item.description }}</p>
          <p v-if="item.playback_blocked && !(review && item.publication_status === 'pending')">视频已暂停播放</p>
          <template v-else-if="item.status === 'ready'">
            <RouterLink class="app-button" v-if="!account.user" :to="{ name: 'login', query: { redirect: route.fullPath } }">登录后播放</RouterLink>
            <AppButton v-else-if="!playing" :variant="review ? 'primary' : 'plain'" @click="playing = true">{{ review ? '审核预览' : '播放视频' }}</AppButton>
            <CreateRoomDialog v-if="!review" :preselected="item" />
          </template>
        </section>
      </div>
      <RoomPlayer v-if="playing" :video="item" :review="review" @close="playing = false" />
      <PublicationPanel v-if="info" :item="item" :management="info" :review="review" @changed="changed" />
    </template>
  </main>
</template>
<style scoped>
main { max-width: 1200px; margin: auto; padding: 26px clamp(16px,3vw,40px) 64px; }
main > a { font-size: 14px; }
.detail { margin-top: 20px; display: grid; grid-template-columns: minmax(180px, 2fr) minmax(0,3fr); gap: clamp(18px,3vw,40px); align-items: start; }
.poster { display: grid; place-items: center; aspect-ratio: 16/9; overflow: hidden; border: 1px solid var(--divider); border-radius: 15px; background: var(--surface); color: var(--text-muted); }
.poster img { width: 100%; height: 100%; object-fit: cover; }
h1 { font-size: clamp(22px,3vw,32px); margin: 0; overflow-wrap: anywhere; }
p { color: var(--text-muted); margin: 8px 0 12px; overflow-wrap: anywhere; }
.tags { color: var(--link); word-spacing: 4px; } .description { white-space: pre-wrap; color: var(--text); }
@media (max-width:600px) { .detail { grid-template-columns: minmax(0,1fr); } }
</style>
