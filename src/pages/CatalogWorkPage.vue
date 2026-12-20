<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import { useAccountStore } from '../features/auth/account'
import { workDetail, type CatalogWorkDetail } from '../features/discover/api'
import { deliveryLabel, providerLabel, type PlaybackResource } from '../features/media/api'
import CreateRoomDialog from '../features/rooms/CreateRoomDialog.vue'

const RoomPlayer = defineAsyncComponent(() => import('../features/media/RoomPlayer.vue'))

const route = useRoute()
const account = useAccountStore()
const detail = ref<CatalogWorkDetail | null>(null)
const isLoading = ref(false)
const error = ref('')
const retryCount = ref(0)
const playing = ref<{ key: number; title: string; resourceId: string }>()
let playbackKey = 0
const loginLink = computed(() => ({ name: 'login', query: { redirect: route.fullPath } }))
const duration = computed(() => (value: number) => {
  if (!value) return ''
  const minutes = Math.round(value / 60000)
  if (minutes < 60) return minutes + ' 分钟'
  return Math.floor(minutes / 60) + ' 小时 ' + minutes % 60 + ' 分钟'
})

function safeHttps(url?: string) {
  return url && url.startsWith('https://') ? url : ''
}
function playerTitle(resource: PlaybackResource, contextTitle?: string) {
  if (!contextTitle || contextTitle === resource.title) return resource.title
  return contextTitle + ' · ' + resource.title
}
function play(resource: PlaybackResource, contextTitle?: string) {
  if (!account.user) return
  playing.value = { key: ++playbackKey, title: playerTitle(resource, contextTitle), resourceId: resource.id }
}

watch([() => route.params.id, retryCount], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  detail.value = null
  playing.value = undefined
  error.value = ''
  isLoading.value = true
  try {
    const result = await workDetail(String(route.params.id), controller.signal)
    if (!controller.signal.aborted) detail.value = result
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause instanceof Error && cause.message ? cause.message : '连接失败，请检查网络后重试'
  } finally {
    if (!controller.signal.aborted) isLoading.value = false
  }
}, { immediate: true })
</script>
<template>
  <main class="work">
    <p v-if="error" role="alert">{{ error }} <button type="button" @click="retryCount++">重试</button></p>
    <p v-else-if="isLoading" role="status">正在读取作品资料…</p>
    <article v-else-if="detail">
      <section class="hero">
        <img v-if="detail.work.backdrop_url" class="backdrop" :src="detail.work.backdrop_url" alt="" referrerpolicy="no-referrer" />
        <div class="summary">
          <img v-if="detail.work.poster_url" class="poster" :src="detail.work.poster_url" alt="" referrerpolicy="no-referrer" />
          <div>
            <p class="kind">{{ detail.work.type === 'movie' ? '电影' : detail.work.type === 'tv' ? '剧集' : '动漫' }}</p>
            <h1>{{ detail.work.title }}</h1>
            <p v-if="detail.work.original_title && detail.work.original_title !== detail.work.title" class="original">{{ detail.work.original_title }}</p>
            <dl>
              <div><dt>年份</dt><dd>{{ detail.work.release_year || '—' }}</dd></div>
              <div><dt>评分</dt><dd>{{ detail.work.rating ? detail.work.rating.toFixed(1) : '—' }}</dd></div>
              <div><dt>类型</dt><dd>{{ detail.work.genre_names || '—' }}</dd></div>
            </dl>
            <p class="overview">{{ detail.work.overview || '暂无简介。' }}</p>
            <a v-if="detail.work.source_url" class="source" :href="detail.work.source_url" target="_blank" rel="noopener noreferrer">查看外部资料 ↗</a>
          </div>
        </div>
      </section>
      <section v-if="playing" class="player-panel" aria-label="在线播放">
        <RoomPlayer
          :key="playing.key"
          :video="{ title: playing.title, playback_resource_id: playing.resourceId }"
          @close="playing = undefined"
        />
      </section>
      <section v-if="detail.playback_resources.length" class="resources" aria-labelledby="resources-heading">
        <h2 id="resources-heading">可播放片源</h2>
        <ul class="resource-list">
          <li v-for="resource in detail.playback_resources" :key="resource.id" class="resource-item">
            <div class="resource-summary">
              <div class="resource-title-row">
                <strong>{{ resource.title }}</strong>
                <span class="resource-badges">
                  <span class="badge">{{ providerLabel(resource.provider) }}</span>
                  <span v-if="deliveryLabel(resource.delivery)" class="badge badge-format">{{ deliveryLabel(resource.delivery) }}</span>
                  <span v-if="resource.duration_ms" class="badge">{{ duration(resource.duration_ms) }}</span>
                </span>
              </div>
              <p v-if="resource.description" class="resource-description">{{ resource.description }}</p>
              <p v-if="resource.attribution || resource.license_code || safeHttps(resource.source_page_url)" class="resource-credit">
                <span v-if="resource.attribution">署名：{{ resource.attribution }}</span>
                <span v-if="resource.license_code">
                  许可：{{ resource.license_code }}
                  <a v-if="safeHttps(resource.license_url)" :href="safeHttps(resource.license_url)" target="_blank" rel="noopener noreferrer">查看许可 ↗</a>
                </span>
                <a v-if="safeHttps(resource.source_page_url)" :href="safeHttps(resource.source_page_url)" target="_blank" rel="noopener noreferrer">来源页面 ↗</a>
              </p>
            </div>
            <div class="resource-actions">
              <AppButton v-if="account.user" variant="primary" @click="play(resource)">播放</AppButton>
              <RouterLink v-else class="app-button" :to="loginLink">登录后播放</RouterLink>
              <CreateRoomDialog v-if="account.user" :preselected="resource" variant="plain">用此片源建房</CreateRoomDialog>
              <RouterLink v-else class="app-button" data-variant="plain" :to="loginLink">登录后建房</RouterLink>
            </div>
          </li>
        </ul>
      </section>
      <section v-if="detail.episodes.length" class="episodes">
        <h2>剧集</h2>
        <ul>
          <li v-for="episode in detail.episodes" :key="episode.id">
            <div class="episode-row">
              <span class="number">第 {{ episode.episode_number }} 集</span>
              <span class="episode-title">{{ episode.title }}</span>
              <small>{{ [episode.air_date, duration(episode.duration_ms)].filter(Boolean).join(' · ') || '暂无信息' }}</small>
            </div>
            <ul v-if="episode.playback_resources?.length" class="episode-resources" aria-label="剧集播放资源">
              <li v-for="resource in episode.playback_resources" :key="resource.id" class="episode-resource">
                <div class="episode-resource-copy">
                  <span class="episode-resource-title">{{ resource.title }}</span>
                  <span class="episode-resource-meta">
                    <span class="badge">{{ providerLabel(resource.provider) }}</span>
                    <span v-if="deliveryLabel(resource.delivery)" class="badge badge-format">{{ deliveryLabel(resource.delivery) }}</span>
                    <span v-if="resource.attribution">{{ resource.attribution }}</span>
                    <span v-if="resource.license_code">{{ resource.license_code }}<a v-if="safeHttps(resource.license_url)" :href="safeHttps(resource.license_url)" target="_blank" rel="noopener noreferrer"> ↗</a></span>
                    <a v-if="safeHttps(resource.source_page_url)" :href="safeHttps(resource.source_page_url)" target="_blank" rel="noopener noreferrer">来源 ↗</a>
                  </span>
                </div>
                <div class="episode-resource-actions">
                  <AppButton v-if="account.user" variant="plain" @click="play(resource, episode.title)">播放</AppButton>
                  <RouterLink v-else class="text-link" :to="loginLink">登录后播放</RouterLink>
                  <CreateRoomDialog v-if="account.user" :preselected="resource" variant="plain">用此资源建房</CreateRoomDialog>
                </div>
              </li>
            </ul>
          </li>
        </ul>
      </section>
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
.kind, .original, dt, small { color: var(--text-muted); }
.kind { margin: 0; font-size: 13px; }
h1 { margin: 5px 0 0; font-size: 34px; line-height: 1.2; letter-spacing: -.04em; }
.original { margin: 7px 0 18px; font-size: 14px; }
dl { display: flex; gap: 24px; margin: 0 0 18px; }
div { min-width: 0; }
dt { font-size: 12px; }
dd { margin: 3px 0 0; font-size: 14px; }
.overview { max-width: 760px; margin: 0; line-height: 1.75; }
.source { display: inline-block; margin-top: 18px; color: var(--link); }
.player-panel { margin-top: 22px; }
.resources, .episodes, .recommendations { margin-top: 34px; }
h2 { margin: 0 0 14px; font-size: 18px; }
.resource-list { display: grid; gap: 12px; margin: 0; padding: 0; list-style: none; }
.resource-item { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 16px; align-items: center; padding: 16px 18px; border: 1px solid var(--divider); border-radius: 16px; background: var(--surface); }
.resource-summary { display: grid; gap: 7px; min-width: 0; }
.resource-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; }
.resource-title-row strong { font-size: 15px; overflow-wrap: anywhere; }
.resource-badges, .episode-resource-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; color: var(--text-muted); font-size: 12px; }
.badge { padding: 1px 7px; border: 1px solid var(--divider); border-radius: 999px; color: var(--text-muted); font-size: 11px; white-space: nowrap; }
.badge-format { color: var(--link); font-family: ui-monospace, monospace; }
.resource-description { margin: 0; color: var(--text-muted); font-size: 13px; line-height: 1.65; overflow-wrap: anywhere; }
.resource-credit { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 0; color: var(--text-muted); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.resource-credit a, .episode-resource-meta a { color: var(--link); }
.resource-actions, .episode-resource-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.episodes > ul { display: grid; margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--divider); }
.episodes > ul > li { padding: 13px 0; border-bottom: 1px solid var(--divider); }
.episode-row { display: grid; grid-template-columns: 92px 1fr auto; gap: 16px; align-items: center; }
.episode-resources { display: grid; gap: 10px; margin: 12px 0 0; padding: 12px 0 0 108px; list-style: none; border-top: 1px dashed var(--divider); }
.episode-resource { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px; min-width: 0; }
.episode-resource-copy { display: grid; gap: 4px; min-width: 0; }
.episode-resource-title { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.text-link { color: var(--link); font-size: 13px; }
.episode-title { overflow-wrap: anywhere; }
.number, small { font-size: 13px; }
.recommendations ul { display: grid; grid-template-columns: repeat(6,1fr); gap: 16px; margin: 0; padding: 0; list-style: none; }
.recommendations a { display: grid; gap: 8px; color: var(--text); text-decoration: none; font-size: 13px; overflow-wrap: anywhere; }
.mini-cover { display: grid; aspect-ratio: 2/3; overflow: hidden; border-radius: 12px; background: var(--input-bg); color: var(--text-muted); place-items: center; }
.mini-cover img { width: 100%; height: 100%; object-fit: cover; }
button { color: var(--link); border: 0; background: transparent; cursor: pointer; }
@media (max-width:800px) {
  .work { padding: 32px 16px 40px; }
  .summary { grid-template-columns: 1fr; gap: 20px; padding: 22px; }
  .poster { max-width: 210px; }
  dl { gap: 18px; flex-wrap: wrap; }
  .resource-item { grid-template-columns: 1fr; align-items: start; }
  .episode-row { grid-template-columns: 1fr; gap: 4px; }
  .episode-resources { padding-left: 0; }
  .recommendations ul { grid-template-columns: repeat(3,1fr); }
}
</style>
