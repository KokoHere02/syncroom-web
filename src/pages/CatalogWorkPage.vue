<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import { useAccountStore } from '../features/auth/account'
import { workDetail, type CatalogWorkDetail } from '../features/discover/api'
import { message } from '../features/media/api'
import type { CatalogRoomSeed } from '../features/media/catalog'
import { resolveDefaultCatalogRoomSeed } from '../features/media/sources'
import CreateRoomDialog from '../features/rooms/CreateRoomDialog.vue'

const route = useRoute()
const router = useRouter()
const account = useAccountStore()
const detail = ref<CatalogWorkDetail | null>(null)
const isLoading = ref(false)
const error = ref('')
const retryCount = ref(0)
const roomDialog = ref<InstanceType<typeof CreateRoomDialog>>()
const catalogSeed = ref<CatalogRoomSeed>()
const roomPreparing = ref(false)
const roomError = ref('')
let roomSeedController: AbortController | undefined
const workId = computed(() => String(route.params.id))
const watchRoute = computed(() => ({ name: 'work-watch', params: { id: workId.value } }))
const onlineLoginLink = computed(() => ({
  name: 'login',
  query: { redirect: router.resolve({ name: 'work-watch', params: { id: workId.value } }).fullPath },
}))
const roomLoginLink = computed(() => ({ name: 'login', query: { redirect: route.fullPath } }))

async function startWatching(kind: 'online' | 'room') {
  if (!account.user) {
    await router.push(kind === 'online' ? onlineLoginLink.value : roomLoginLink.value)
    return
  }
  if (kind === 'online') {
    await router.push(watchRoute.value)
    return
  }
  if (roomPreparing.value || !detail.value) return
  roomPreparing.value = true
  roomError.value = ''
  roomSeedController?.abort()
  const controller = new AbortController()
  roomSeedController = controller
  try {
    const seed = await resolveDefaultCatalogRoomSeed(workId.value, detail.value.work.title, controller.signal)
    if (controller.signal.aborted) return
    catalogSeed.value = seed
    await nextTick()
    if (!controller.signal.aborted) roomDialog.value?.open()
  } catch (cause) {
    if (!controller.signal.aborted) roomError.value = message(cause)
  } finally {
    if (roomSeedController === controller) roomSeedController = undefined
    if (!controller.signal.aborted) roomPreparing.value = false
  }
}

watch([() => route.params.id, retryCount], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  roomSeedController?.abort()
  roomSeedController = undefined
  roomPreparing.value = false
  roomError.value = ''
  catalogSeed.value = undefined
  detail.value = null
  error.value = ''
  isLoading.value = true
  try {
    const result = await workDetail(String(route.params.id), controller.signal)
    if (!controller.signal.aborted) detail.value = result
  } catch (cause) {
    if (!controller.signal.aborted) {
      error.value = cause instanceof Error && cause.message ? cause.message : '连接失败，请检查网络后重试'
    }
  } finally {
    if (!controller.signal.aborted) isLoading.value = false
  }
}, { immediate: true })
onUnmounted(() => roomSeedController?.abort())
</script>

<template>
  <main class="work">
    <p v-if="error" role="alert">{{ error }} <button class="retry" type="button" @click="retryCount++">重试</button></p>
    <p v-else-if="isLoading" role="status">正在读取作品资料…</p>
    <article v-else-if="detail">
      <section class="hero">
        <img v-if="detail.work.backdrop_url" class="backdrop" :src="detail.work.backdrop_url" alt="" referrerpolicy="no-referrer" />
        <div class="summary">
          <img v-if="detail.work.poster_url" class="poster" :src="detail.work.poster_url" alt="" referrerpolicy="no-referrer" />
          <div>
            <p class="kind">{{ detail.work.type === 'movie' ? '电影' : detail.work.type === 'tv' ? '剧集' : '动漫' }}</p>
            <h1>{{ detail.work.title }}</h1>
            <p v-if="detail.work.original_title && detail.work.original_title !== detail.work.title" class="original">
              {{ detail.work.original_title }}
            </p>
            <dl>
              <div><dt>年份</dt><dd>{{ detail.work.release_year || '—' }}</dd></div>
              <div><dt>评分</dt><dd>{{ detail.work.rating ? detail.work.rating.toFixed(1) : '—' }}</dd></div>
              <div><dt>类型</dt><dd>{{ detail.work.genre_names || '—' }}</dd></div>
            </dl>
            <p class="overview">{{ detail.work.overview || '暂无简介。' }}</p>
            <div class="watch-entry">
              <div class="watch-actions" role="group" aria-label="观看入口">
                <template v-if="account.user">
                  <AppButton variant="primary" @click="startWatching('online')">在线观看</AppButton>
                  <AppButton variant="plain" :busy="roomPreparing" @click="startWatching('room')">建房观看</AppButton>
                </template>
                <template v-else>
                  <RouterLink class="app-button" data-variant="primary" :to="onlineLoginLink">登录后在线观看</RouterLink>
                  <RouterLink class="app-button" data-variant="plain" :to="roomLoginLink">登录后建房观看</RouterLink>
                </template>
              </div>
              <p v-if="roomError" class="watch-error" role="alert">{{ roomError }}</p>
              <p class="watch-hint">
                在线观看会进入独立播放页选择数据源、线路和剧集；建房观看会直接打开建房弹框，片源可在进入房间后切换。
              </p>
            </div>
          </div>
        </div>
      </section>

      <CreateRoomDialog v-if="account.user" ref="roomDialog" :catalog="catalogSeed" :show-trigger="false" variant="plain" />

      <section v-if="detail.recommendations.length" class="recommendations">
        <h2>相似推荐</h2>
        <ul>
          <li v-for="work in detail.recommendations" :key="work.id">
            <router-link :to="{ name: 'catalog-work', params: { id: work.id } }">
              <span class="mini-cover">
                <img v-if="work.poster_url" :src="work.poster_url" alt="" loading="lazy" referrerpolicy="no-referrer" />
                <span v-else aria-hidden="true">★</span>
              </span>
              <span>{{ work.title }}</span>
            </router-link>
          </li>
        </ul>
      </section>
    </article>
  </main>
</template>

<style scoped>
.work { max-width: 1180px; margin: auto; padding: 40px 24px 64px; }
.hero { position: relative; display: grid; overflow: hidden; border: 1px solid var(--divider); border-radius: 22px; background: var(--surface); }
.backdrop { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: .24; }
.summary { position: relative; display: grid; grid-template-columns: 240px 1fr; gap: 28px; padding: 32px; }
.poster { width: 100%; border-radius: 16px; box-shadow: 0 18px 42px #0a0d1359; }
.kind, .original, dt { color: var(--text-muted); }
.kind { margin: 0; font-size: 13px; }
h1 { margin: 5px 0 0; font-size: 34px; line-height: 1.2; letter-spacing: -.04em; }
.original { margin: 7px 0 18px; font-size: 14px; }
dl { display: flex; gap: 24px; margin: 0 0 18px; }
div { min-width: 0; }
dt { font-size: 12px; }
dd { margin: 3px 0 0; font-size: 14px; }
.overview { max-width: 760px; margin: 0; line-height: 1.75; }
.watch-entry { display: grid; gap: 9px; margin-top: 20px; }
.watch-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.watch-actions :deep(.app-button) { white-space: nowrap; }
.watch-hint { margin: 0; color: var(--text-muted); font-size: 13px; line-height: 1.65; }
.watch-error { margin: 0; color: var(--danger); font-size: 13px; line-height: 1.6; }
.recommendations { margin-top: 34px; }
h2 { margin: 0 0 14px; font-size: 18px; }
.recommendations ul { display: grid; grid-template-columns: repeat(6,1fr); gap: 16px; margin: 0; padding: 0; list-style: none; }
.recommendations a { display: grid; gap: 8px; color: var(--text); text-decoration: none; font-size: 13px; overflow-wrap: anywhere; }
.mini-cover { display: grid; aspect-ratio: 2/3; overflow: hidden; border-radius: 12px; background: var(--input-bg); color: var(--text-muted); place-items: center; }
.mini-cover img { width: 100%; height: 100%; object-fit: cover; }
.retry { color: var(--link); }
@media (max-width: 800px) {
  .work { padding: 32px 16px 40px; }
  .summary { grid-template-columns: 1fr; gap: 20px; padding: 22px; }
  .poster { max-width: 210px; }
  dl { gap: 18px; flex-wrap: wrap; }
  .recommendations ul { grid-template-columns: repeat(3,1fr); }
}
</style>
