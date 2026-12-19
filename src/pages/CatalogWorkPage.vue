<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { workDetail, type CatalogWorkDetail } from '../features/discover/api'

const route = useRoute()
const detail = ref<CatalogWorkDetail | null>(null)
const isLoading = ref(false)
const error = ref('')
const retryCount = ref(0)
const duration = computed(() => (value: number) => {
  if (!value) return ''
  const minutes = Math.round(value / 60000)
  if (minutes < 60) return minutes + ' 分钟'
  return Math.floor(minutes / 60) + ' 小时 ' + minutes % 60 + ' 分钟'
})

watch([() => route.params.id, retryCount], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  detail.value = null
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
      <section v-if="detail.episodes.length" class="episodes">
        <h2>剧集</h2>
        <ul>
          <li v-for="episode in detail.episodes" :key="episode.id">
            <span class="number">第 {{ episode.episode_number }} 集</span>
            <span class="episode-title">{{ episode.title }}</span>
            <small>{{ [episode.air_date, duration(episode.duration_ms)].filter(Boolean).join(' · ') || '暂无信息' }}</small>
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
.episodes, .recommendations { margin-top: 34px; }
h2 { margin: 0 0 14px; font-size: 18px; }
.episodes ul { display: grid; margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--divider); }
.episodes li { display: grid; grid-template-columns: 92px 1fr auto; gap: 16px; align-items: center; padding: 13px 0; border-bottom: 1px solid var(--divider); }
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
  .episodes li { grid-template-columns: 1fr; gap: 4px; }
  .recommendations ul { grid-template-columns: repeat(3,1fr); }
}
</style>
